-- ============================================================================
-- IMSA V4 — Supabase / PostgreSQL schema (optional cloud-sync layer)
-- ============================================================================
--
-- HOW TO RUN
--   1. Create a Supabase project (PostgreSQL 15+ with `auth.users` and
--      `auth.uid()`, as Supabase provides).
--   2. Supabase dashboard -> SQL Editor -> paste this file -> Run.
--      (Equivalently: `psql "$DATABASE_URL" -f supabase/schema.sql`.)
--   3. Enable an Auth provider (e.g. email magic link).
--   4. Client uses ONLY the anon/publishable key + the user's session.
--      Row Level Security below is the authorization layer.
--
-- SECURITY RULES
--   * NEVER put the service-role key in the client bundle, this repo, or
--     any shipped file: it bypasses RLS and exposes every workspace.
--   * No credentials belong in this file. Project URL + anon key come from
--     environment variables at build/deploy time.
--   * Every table has RLS enabled; `anon` gets no grants at all.
--
-- OFFLINE-FIRST
--   IMSA V4 works fully local-first (per-workspace IndexedDB) without
--   Supabase. This schema is an optional sync target mirroring the local
--   V4 model in src/lib/v4/types.ts; nothing in the app requires it.
--
-- MODEL / DESIGN NOTES
--   * Workspaces are the isolation boundary. `workspaces.owner_id` is the
--     owning auth user; `workspace_members` records membership (role
--     'owner' | 'member'). All other tables carry `workspace_id` and are
--     reachable only by members of that workspace (RLS via
--     public.is_workspace_member, which also honours the workspace owner so
--     bootstrap works before the owner member row exists).
--   * Client-generated text ids (proj-…, rec-…, node-…, edge-…, src-…,
--     job-…) are the primary keys, so local and cloud rows share identity
--     and sync is an upsert, never an id remap.
--   * Composite integrity: each workspace-scoped table has
--     UNIQUE (workspace_id, id) and child tables reference parents with
--     composite foreign keys (workspace_id, parent_id), so a row can never
--     point into another workspace even if RLS were misconfigured.
--   * `source_documents` preserves the original upload verbatim and is
--     unique per (workspace_id, content_hash): duplicate imports are
--     impossible at the database level, and a failed analysis can always
--     resume from the stored source.
--   * `import_jobs.stage` mirrors the client pipeline; every transition is
--     also appended to `processing_history`.
--   * Soft delete via deleted_at on user content; hard DELETE policies
--     exist for permanent erasure (account/data deletion requests).
--   * id / workspace_id / created_at are immutable after insert
--     (trigger-enforced); updated_at is trigger-maintained.
--
-- IDEMPOTENCY / MIGRATION
--   Safe to re-run this exact file on a V4 database: tables/indexes use
--   IF NOT EXISTS, functions CREATE OR REPLACE, triggers/policies are
--   dropped and recreated. It does NOT migrate a V2 database in place
--   (V2 tables were owner-scoped records/relationships/…): run V4 on a
--   fresh project, or write a separate data migration that creates one
--   workspace per V2 owner and copies rows across. A reversible
--   down-migration is included as a comment block at the end of this file.
-- ============================================================================

create extension if not exists pgcrypto with schema public;
create extension if not exists pg_trgm  with schema public;
set search_path = public, extensions;

-- ============================================================================
-- profiles — 1:1 extension of auth.users
-- ============================================================================
create table if not exists public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text check (display_name is null
                           or char_length(btrim(display_name)) between 1 and 80),
  avatar_url   text check (avatar_url is null or avatar_url ~* '^https://'),
  bio          text not null default '' check (char_length(bio) <= 500),
  timezone     text check (timezone is null or char_length(timezone) between 1 and 64),
  preferences  jsonb not null default '{}'::jsonb
               check (jsonb_typeof(preferences) = 'object'),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz
);

-- ============================================================================
-- workspaces + workspace_members — the isolation boundary
-- ============================================================================
create table if not exists public.workspaces (
  id         text primary key check (char_length(btrim(id)) between 1 and 200),
  owner_id   uuid not null references auth.users (id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 200),
  is_private boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint workspaces_owner_id_key unique (owner_id, id)
);

create table if not exists public.workspace_members (
  workspace_id text not null references public.workspaces (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  role         text not null default 'member' check (role in ('owner', 'member')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

-- Membership test used by every RLS policy below. SECURITY DEFINER so the
-- lookup itself is not subject to RLS on workspace_members/workspaces
-- (which would recurse); it only ever answers about auth.uid().
create or replace function public.is_workspace_member(p_workspace_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.workspace_members m
     where m.workspace_id = p_workspace_id and m.user_id = auth.uid()
  ) or exists (
    select 1 from public.workspaces w
     where w.id = p_workspace_id and w.owner_id = auth.uid()
  );
$$;
revoke all on function public.is_workspace_member(text) from public, anon;
grant execute on function public.is_workspace_member(text) to authenticated;

create or replace function public.is_workspace_owner(p_workspace_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.workspaces w
     where w.id = p_workspace_id and w.owner_id = auth.uid()
  );
$$;
revoke all on function public.is_workspace_owner(text) from public, anon;
grant execute on function public.is_workspace_owner(text) to authenticated;

-- ============================================================================
-- projects — one row per imported project; id IS the central memory id
-- (source_document_id FK is added after source_documents exists)
-- ============================================================================
create table if not exists public.projects (
  id                          text primary key
                              check (char_length(btrim(id)) between 1 and 200),
  workspace_id                text not null
                              references public.workspaces (id) on delete cascade,
  name                        text not null
                              check (char_length(btrim(name)) between 1 and 300),
  source_document_id          text,
  content_hash                text not null default ''
                              check (char_length(content_hash) <= 200),
  version                     integer not null default 1 check (version >= 1),
  manually_edited_record_ids  text[] not null default '{}',
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now(),
  deleted_at                  timestamptz,
  constraint projects_workspace_id_key unique (workspace_id, id)
);

-- ============================================================================
-- source_documents — original uploads, preserved verbatim for resume
-- ============================================================================
create table if not exists public.source_documents (
  id           text primary key check (char_length(btrim(id)) between 1 and 200),
  workspace_id text not null references public.workspaces (id) on delete cascade,
  project_id   text,
  file_name    text not null check (char_length(btrim(file_name)) between 1 and 500),
  body_text    text not null check (char_length(body_text) <= 2000000),
  content_hash text not null check (char_length(btrim(content_hash)) between 1 and 200),
  size_bytes   bigint not null default 0 check (size_bytes between 0 and 2097152),
  version      integer not null default 1 check (version >= 1),
  -- Cached structured analysis for this exact content (dedupe/resume aid).
  analysis     jsonb check (analysis is null or jsonb_typeof(analysis) = 'object'),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  constraint source_documents_workspace_id_key unique (workspace_id, id),
  constraint source_documents_project_fk
    foreign key (workspace_id, project_id)
    references public.projects (workspace_id, id) on delete set null (project_id)
);

-- Duplicate content can never enter a workspace twice.
create unique index if not exists source_documents_workspace_hash_uidx
  on public.source_documents (workspace_id, content_hash)
  where deleted_at is null;

-- Now close the projects <-> source_documents loop.
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'projects_source_document_fk') then
    alter table public.projects
      add constraint projects_source_document_fk
      foreign key (workspace_id, source_document_id)
      references public.source_documents (workspace_id, id)
      on delete set null (source_document_id);
  end if;
end;
$$;

-- ============================================================================
-- memories — extracted/manual knowledge records (V2 KnowledgeRecord mirror;
-- full record kept in `payload`, hot fields promoted to columns)
-- ============================================================================
create table if not exists public.memories (
  id              text primary key check (char_length(btrim(id)) between 1 and 300),
  workspace_id    text not null references public.workspaces (id) on delete cascade,
  project_id      text,
  record_type     text not null default 'thought'
                  check (record_type in (
                    'idea', 'project', 'technology', 'experiment', 'decision',
                    'research', 'document', 'thought', 'discovery', 'question')),
  category        text not null default '' check (char_length(category) <= 120),
  status          text not null default 'captured'
                  check (status in (
                    'captured', 'exploring', 'validated', 'building',
                    'testing', 'completed', 'paused', 'abandoned')),
  title           text not null check (char_length(btrim(title)) between 1 and 300),
  body            text not null default '' check (char_length(body) <= 60000),
  tags            text[] not null default '{}'
                  check (array_length(tags, 1) is null or array_length(tags, 1) <= 24),
  source_refs     text[] not null default '{}',
  manually_edited boolean not null default false,
  payload         jsonb not null default '{}'::jsonb
                  check (jsonb_typeof(payload) = 'object'),
  search_tsv      tsvector generated always as (
                    to_tsvector('simple',
                      coalesce(title, '') || ' ' || coalesce(body, ''))
                  ) stored,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  constraint memories_workspace_id_key unique (workspace_id, id),
  constraint memories_project_fk
    foreign key (workspace_id, project_id)
    references public.projects (workspace_id, id) on delete set null (project_id)
);

-- ============================================================================
-- nodes + edges — the typed graph layer over memories
-- ============================================================================
create table if not exists public.nodes (
  id           text primary key check (char_length(btrim(id)) between 1 and 300),
  workspace_id text not null references public.workspaces (id) on delete cascade,
  project_id   text not null,
  record_id    text not null,
  category     text not null default 'concept' check (char_length(category) <= 120),
  label        text not null default '' check (char_length(label) <= 300),
  position_x   double precision,
  position_y   double precision,
  position_z   double precision,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  constraint nodes_workspace_id_key unique (workspace_id, id),
  constraint nodes_project_fk
    foreign key (workspace_id, project_id)
    references public.projects (workspace_id, id) on delete cascade,
  constraint nodes_record_fk
    foreign key (workspace_id, record_id)
    references public.memories (workspace_id, id) on delete cascade
);

create table if not exists public.edges (
  id                 text primary key check (char_length(btrim(id)) between 1 and 300),
  workspace_id       text not null references public.workspaces (id) on delete cascade,
  project_id         text,
  from_node_id       text not null,
  to_node_id         text not null,
  label              text not null default '' check (char_length(label) <= 300),
  category           text not null default 'related' check (char_length(category) <= 120),
  confidence         numeric(4, 3) not null default 0.5
                     check (confidence between 0 and 1),
  evidence           text check (evidence is null or char_length(evidence) <= 2000),
  source_document_id text,
  cross_project      boolean not null default false,
  dismissed          boolean not null default false,
  -- Dismissal identity (from|to|label|category), stable across re-imports.
  edge_key           text check (edge_key is null or char_length(edge_key) <= 1000),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  deleted_at         timestamptz,
  constraint edges_workspace_id_key unique (workspace_id, id),
  constraint edges_no_self check (from_node_id <> to_node_id),
  constraint edges_project_fk
    foreign key (workspace_id, project_id)
    references public.projects (workspace_id, id) on delete set null (project_id),
  constraint edges_from_node_fk
    foreign key (workspace_id, from_node_id)
    references public.nodes (workspace_id, id) on delete cascade,
  constraint edges_to_node_fk
    foreign key (workspace_id, to_node_id)
    references public.nodes (workspace_id, id) on delete cascade,
  constraint edges_source_document_fk
    foreign key (workspace_id, source_document_id)
    references public.source_documents (workspace_id, id)
    on delete set null (source_document_id)
);

create unique index if not exists edges_workspace_key_uidx
  on public.edges (workspace_id, edge_key)
  where deleted_at is null and edge_key is not null;

-- ============================================================================
-- import_jobs + processing_history — persisted pipeline state
-- ============================================================================
create table if not exists public.import_jobs (
  id                  text primary key check (char_length(btrim(id)) between 1 and 300),
  workspace_id        text not null references public.workspaces (id) on delete cascade,
  file_name           text not null check (char_length(btrim(file_name)) between 1 and 500),
  content_hash        text not null check (char_length(btrim(content_hash)) between 1 and 200),
  stage               text not null default 'uploaded'
                      check (stage in (
                        'uploaded', 'validated', 'extracted', 'analysing',
                        'structured', 'validated-data', 'memories-saved',
                        'relationships-saved', 'universe-updated', 'completed',
                        'failed', 'pending', 'cancelled')),
  mode                text not null default 'gemini'
                      check (mode in ('gemini', 'offline')),
  attempts            integer not null default 0 check (attempts >= 0),
  error               text check (error is null or char_length(error) <= 2000),
  project_id          text,
  source_document_id  text not null,
  duplicate_of_job_id text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  deleted_at          timestamptz,
  constraint import_jobs_workspace_id_key unique (workspace_id, id),
  constraint import_jobs_project_fk
    foreign key (workspace_id, project_id)
    references public.projects (workspace_id, id) on delete set null (project_id),
  constraint import_jobs_source_document_fk
    foreign key (workspace_id, source_document_id)
    references public.source_documents (workspace_id, id) on delete cascade,
  constraint import_jobs_duplicate_of_fk
    foreign key (workspace_id, duplicate_of_job_id)
    references public.import_jobs (workspace_id, id)
    on delete set null (duplicate_of_job_id)
);

create table if not exists public.processing_history (
  id           bigint generated always as identity primary key,
  workspace_id text not null references public.workspaces (id) on delete cascade,
  job_id       text not null,
  stage        text not null check (stage in (
                 'uploaded', 'validated', 'extracted', 'analysing',
                 'structured', 'validated-data', 'memories-saved',
                 'relationships-saved', 'universe-updated', 'completed',
                 'failed', 'pending', 'cancelled')),
  note         text check (note is null or char_length(note) <= 1000),
  at           timestamptz not null default now(),
  constraint processing_history_job_fk
    foreign key (workspace_id, job_id)
    references public.import_jobs (workspace_id, id) on delete cascade
);

-- ============================================================================
-- ai_usage — per-workspace AI request/token accounting
-- ============================================================================
create table if not exists public.ai_usage (
  id            text primary key check (char_length(btrim(id)) between 1 and 200),
  workspace_id  text not null references public.workspaces (id) on delete cascade,
  user_id       uuid not null references auth.users (id) on delete cascade,
  kind          text not null check (kind in ('analyse', 'ask')),
  model         text check (model is null or char_length(model) <= 200),
  prompt_tokens integer check (prompt_tokens is null or prompt_tokens >= 0),
  output_tokens integer check (output_tokens is null or output_tokens >= 0),
  total_tokens  integer check (total_tokens is null or total_tokens >= 0),
  ok            boolean not null,
  code          text check (code is null or char_length(code) <= 100),
  at            timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint ai_usage_workspace_id_key unique (workspace_id, id)
);

-- ============================================================================
-- Indexes — workspace-first, live-rows-only where soft delete applies
-- ============================================================================
create index if not exists workspaces_owner_idx
  on public.workspaces (owner_id) where deleted_at is null;
create index if not exists workspace_members_user_idx
  on public.workspace_members (user_id);
create index if not exists projects_workspace_updated_idx
  on public.projects (workspace_id, updated_at desc) where deleted_at is null;
create index if not exists source_documents_workspace_project_idx
  on public.source_documents (workspace_id, project_id) where deleted_at is null;
create index if not exists memories_workspace_project_idx
  on public.memories (workspace_id, project_id) where deleted_at is null;
create index if not exists memories_workspace_type_idx
  on public.memories (workspace_id, record_type) where deleted_at is null;
create index if not exists memories_workspace_updated_idx
  on public.memories (workspace_id, updated_at desc) where deleted_at is null;
create index if not exists memories_tags_idx
  on public.memories using gin (tags) where deleted_at is null;
create index if not exists memories_search_tsv_idx
  on public.memories using gin (search_tsv) where deleted_at is null;
create index if not exists memories_title_trgm_idx
  on public.memories using gin (title gin_trgm_ops) where deleted_at is null;
create index if not exists nodes_workspace_project_idx
  on public.nodes (workspace_id, project_id) where deleted_at is null;
create index if not exists nodes_workspace_record_idx
  on public.nodes (workspace_id, record_id) where deleted_at is null;
create index if not exists edges_workspace_from_idx
  on public.edges (workspace_id, from_node_id) where deleted_at is null;
create index if not exists edges_workspace_to_idx
  on public.edges (workspace_id, to_node_id) where deleted_at is null;
create index if not exists edges_workspace_project_idx
  on public.edges (workspace_id, project_id) where deleted_at is null;
create index if not exists import_jobs_workspace_stage_idx
  on public.import_jobs (workspace_id, stage, updated_at desc) where deleted_at is null;
create index if not exists import_jobs_workspace_hash_idx
  on public.import_jobs (workspace_id, content_hash) where deleted_at is null;
create index if not exists processing_history_job_idx
  on public.processing_history (workspace_id, job_id, at);
create index if not exists ai_usage_workspace_at_idx
  on public.ai_usage (workspace_id, at desc);
create index if not exists ai_usage_user_at_idx
  on public.ai_usage (user_id, at desc);

-- ============================================================================
-- Triggers — updated_at + immutable identity
-- ============================================================================
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.guard_immutable_identity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id then
    raise exception 'id is immutable' using errcode = '23514';
  end if;
  if tg_table_name <> 'profiles' then
    if new.workspace_id is distinct from old.workspace_id then
      raise exception 'workspace_id is immutable' using errcode = '23514';
    end if;
  end if;
  if new.created_at is distinct from old.created_at then
    raise exception 'created_at is immutable' using errcode = '23514';
  end if;
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'workspaces', 'workspace_members', 'projects',
    'source_documents', 'memories', 'nodes', 'edges', 'import_jobs',
    'ai_usage']
  loop
    execute format('drop trigger if exists %I on public.%I',
                   t || '_a_touch_updated_at', t);
    execute format(
      'create trigger %I before update on public.%I '
      'for each row execute function public.touch_updated_at()',
      t || '_a_touch_updated_at', t);
  end loop;
  -- Identity guard only where id/workspace_id/created_at exist
  -- (workspaces has owner_id instead of workspace_id; handled separately).
  foreach t in array array[
    'profiles', 'projects', 'source_documents', 'memories', 'nodes',
    'edges', 'import_jobs', 'ai_usage']
  loop
    execute format('drop trigger if exists %I on public.%I',
                   t || '_b_guard_identity', t);
    execute format(
      'create trigger %I before update on public.%I '
      'for each row execute function public.guard_immutable_identity()',
      t || '_b_guard_identity', t);
  end loop;
end;
$$;

create or replace function public.guard_workspace_identity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id then
    raise exception 'id is immutable' using errcode = '23514';
  end if;
  if new.owner_id is distinct from old.owner_id then
    raise exception 'owner_id is immutable' using errcode = '23514';
  end if;
  if new.created_at is distinct from old.created_at then
    raise exception 'created_at is immutable' using errcode = '23514';
  end if;
  return new;
end;
$$;
drop trigger if exists workspaces_b_guard_identity on public.workspaces;
create trigger workspaces_b_guard_identity
  before update on public.workspaces
  for each row execute function public.guard_workspace_identity();

-- ============================================================================
-- Row Level Security — enabled on EVERY table.
--   profiles:          own row only.
--   workspaces:        members/owner read; owner writes/deletes.
--   workspace_members: members read; owner manages; a member may leave.
--   everything else:   workspace members only, all operations.
-- Grants: anon/public get nothing; authenticated gets DML that RLS narrows.
-- (service_role bypasses RLS by design — never expose that key.)
-- ============================================================================
do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'workspaces', 'workspace_members', 'projects',
    'source_documents', 'memories', 'nodes', 'edges', 'import_jobs',
    'processing_history', 'ai_usage']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon', t);
    execute format(
      'grant select, insert, update, delete on table public.%I to authenticated',
      t);
  end loop;
end;
$$;

-- profiles -------------------------------------------------------------------
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated using (auth.uid() = id);
drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check (auth.uid() = id);
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using (auth.uid() = id) with check (auth.uid() = id);
drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_delete_own" on public.profiles
  for delete to authenticated using (auth.uid() = id);

-- workspaces -----------------------------------------------------------------
drop policy if exists "workspaces_select_member" on public.workspaces;
create policy "workspaces_select_member" on public.workspaces
  for select to authenticated
  using (owner_id = auth.uid() or public.is_workspace_member(id));
drop policy if exists "workspaces_insert_own" on public.workspaces;
create policy "workspaces_insert_own" on public.workspaces
  for insert to authenticated with check (owner_id = auth.uid());
drop policy if exists "workspaces_update_owner" on public.workspaces;
create policy "workspaces_update_owner" on public.workspaces
  for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists "workspaces_delete_owner" on public.workspaces;
create policy "workspaces_delete_owner" on public.workspaces
  for delete to authenticated using (owner_id = auth.uid());

-- workspace_members ----------------------------------------------------------
drop policy if exists "workspace_members_select_member" on public.workspace_members;
create policy "workspace_members_select_member" on public.workspace_members
  for select to authenticated
  using (public.is_workspace_member(workspace_id));
drop policy if exists "workspace_members_insert_owner" on public.workspace_members;
create policy "workspace_members_insert_owner" on public.workspace_members
  for insert to authenticated
  with check (public.is_workspace_owner(workspace_id));
drop policy if exists "workspace_members_update_owner" on public.workspace_members;
create policy "workspace_members_update_owner" on public.workspace_members
  for update to authenticated
  using (public.is_workspace_owner(workspace_id))
  with check (public.is_workspace_owner(workspace_id));
drop policy if exists "workspace_members_delete_owner_or_self" on public.workspace_members;
create policy "workspace_members_delete_owner_or_self" on public.workspace_members
  for delete to authenticated
  using (public.is_workspace_owner(workspace_id) or user_id = auth.uid());

-- Workspace-scoped content tables: members only, one policy per operation.
do $$
declare
  t text;
begin
  foreach t in array array[
    'projects', 'source_documents', 'memories', 'nodes', 'edges',
    'import_jobs', 'processing_history']
  loop
    execute format('drop policy if exists %I on public.%I',
                   t || '_select_member', t);
    execute format(
      'create policy %I on public.%I for select to authenticated '
      'using (public.is_workspace_member(workspace_id))',
      t || '_select_member', t);
    execute format('drop policy if exists %I on public.%I',
                   t || '_insert_member', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated '
      'with check (public.is_workspace_member(workspace_id))',
      t || '_insert_member', t);
    execute format('drop policy if exists %I on public.%I',
                   t || '_update_member', t);
    execute format(
      'create policy %I on public.%I for update to authenticated '
      'using (public.is_workspace_member(workspace_id)) '
      'with check (public.is_workspace_member(workspace_id))',
      t || '_update_member', t);
    execute format('drop policy if exists %I on public.%I',
                   t || '_delete_member', t);
    execute format(
      'create policy %I on public.%I for delete to authenticated '
      'using (public.is_workspace_member(workspace_id))',
      t || '_delete_member', t);
  end loop;
end;
$$;

-- ai_usage: members read the workspace totals; rows are written as oneself.
drop policy if exists "ai_usage_select_member" on public.ai_usage;
create policy "ai_usage_select_member" on public.ai_usage
  for select to authenticated
  using (public.is_workspace_member(workspace_id));
drop policy if exists "ai_usage_insert_own" on public.ai_usage;
create policy "ai_usage_insert_own" on public.ai_usage
  for insert to authenticated
  with check (user_id = auth.uid()
              and public.is_workspace_member(workspace_id));
drop policy if exists "ai_usage_update_own" on public.ai_usage;
create policy "ai_usage_update_own" on public.ai_usage
  for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "ai_usage_delete_own" on public.ai_usage;
create policy "ai_usage_delete_own" on public.ai_usage
  for delete to authenticated using (user_id = auth.uid());

-- ============================================================================
-- End of IMSA V4 schema.
-- Reminder: anon key + user session in the client only; never service-role.
-- The app remains fully usable offline/local-first without this database.
--
-- ----------------------------------------------------------------------------
-- DOWN-MIGRATION (reversible; run manually only to remove V4 entirely —
-- this destroys all synced V4 data; local-first device data is unaffected):
--
--   drop table if exists public.ai_usage cascade;
--   drop table if exists public.processing_history cascade;
--   drop table if exists public.import_jobs cascade;
--   drop table if exists public.edges cascade;
--   drop table if exists public.nodes cascade;
--   drop table if exists public.memories cascade;
--   alter table public.projects drop constraint if exists projects_source_document_fk;
--   drop table if exists public.source_documents cascade;
--   drop table if exists public.projects cascade;
--   drop table if exists public.workspace_members cascade;
--   drop table if exists public.workspaces cascade;
--   drop table if exists public.profiles cascade;
--   drop function if exists public.is_workspace_member(text);
--   drop function if exists public.is_workspace_owner(text);
--   drop function if exists public.guard_workspace_identity();
--   drop function if exists public.guard_immutable_identity();
--   drop function if exists public.touch_updated_at();
--   -- Extensions pgcrypto/pg_trgm are left installed (shared, harmless).
-- ----------------------------------------------------------------------------
-- ============================================================================
