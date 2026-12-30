# IMSA — Architecture

IMSA is an interactive 3D knowledge universe: thoughts, projects, discoveries,
ideas and questions live as glowing nodes in deep space, connected by
relationships the user draws and by clusters the app discovers.

## Outcome / non-goals
- Outcome: a complete, runnable web app where every advertised interaction works:
  CRUD + search, manual connections, zoom/pan/select/focus, keyword clustering,
  a deterministic Idea Collision Engine, detail panel, persistence, sample data,
  empty/loading/error states, mobile usability.
- Non-goals: multi-user collaboration, AI/LLM generation (collision engine is
  deterministic templates + rules, per brief), native apps.

## Layers (3D rendering separate from app state)
- `src/types.ts` — domain types (`Thought`, `Link`, `UniverseData`, `Cluster`).
- `src/lib/` — pure, testable domain logic, no React, no Three.js:
  - `keywords.ts` tokenisation, TF cosine similarity, union-find clustering.
  - `collision.ts` loose-pair discovery + deterministic template generation.
  - `layout.ts` deterministic cluster-centred 3D positions.
  - `storage.ts` versioned localStorage repository with validation + recovery.
  - `seed.ts` sample universe.
- `src/three/UniverseScene.ts` — owns renderer/scene/camera/controls/raycasting.
  React talks to it through a small API (`setData`, `setSelection`,
  `setHighlight`, `focusNode`, `focusPoint`, `resetView`, `zoomBy`, `dispose`)
  and receives callbacks (`onSelect`, `onBackgroundClick`). Per-frame values
  never enter React state.
- `src/App.tsx` + `src/components/` — React owns application state and panels;
  derived data (clusters, search results, collisions) is computed during render
  with `useMemo`, never synced through effects.

## Persistence decision
No Supabase credentials were available in this environment, so IMSA uses local
persistence (localStorage, schema-versioned, validated on load, corrupt-data
recovery path). `supabase/schema.sql` ships the Postgres schema with Row Level
Security policies so a Supabase backend can be wired behind the same repository
interface once credentials + auth exist. Service-role keys must never ship in
the client bundle.

## Performance budget (ordinary laptops / mid phones)
- Pixel ratio capped (1.75 desktop, 1.5 small screens), shared geometries and
  materials, ~1,200 background particles in one Points draw call, node labels
  as canvas sprites, one delta-clamped render loop, full GPU disposal on
  unmount, `prefers-reduced-motion` disables idle drift/pulse.
- WebGL failure degrades to a fully usable list view instead of a blank canvas.

## Verification
- Vitest unit tests for similarity/clustering/collision/storage/layout.
- `tsc --noEmit`, ESLint, `vite build`.
- Real-browser pass at desktop + mobile widths: create/edit/delete/search,
  connect, focus, collision save, reload persistence, empty + error states.

## V2 evolution plan (Iron Memory Spatial Agent)
Inspected V1: React 19 + TypeScript + Tailwind 4 + Three.js; `UniverseScene`
owns rendering behind a small API; pure domain logic in `src/lib/`; V1
persistence is validated localStorage (`imsa.universe.v1`); Supabase schema
exists but no credentials, so local-first remains the runtime truth.

Migration: V1 thoughts/links migrate losslessly to unified V2 records
(preserving ids, original body as `originalDescription`, kind, tags,
intensity, dates). V2 state lives in IndexedDB (`imsa-v2`/`kv`) with a
localStorage fallback and corruption quarantine; V1 data is left untouched
as a rollback copy. Export is a versioned portable JSON backup including
records, links, sources, import queue, brainstorm sessions, tasks and
milestones (attachments as data URLs when present).

Sections: Overview, Innovation Vault, Project Archive, Brainstorming
Laboratory, IMSA Intelligence, Execution Tracker, Spatial Universe,
Knowledge Imports, Settings and Backups. Global search + quick capture in
the shell. Spatial section reuses `UniverseScene` with record-type shapes;
relationships render only from stored links. Ingestion and intelligence are
deterministic and local; generated collisions are labelled hypotheses.
Supabase schema is normalized owner-scoped RLS for a future sync repository;
the app never requires network, Supabase or an AI API.


## V3 additions

- Navigation model: `src/lib/nav.ts` — seven destinations, Memories
  sub-views, legacy V2 section mapping (unit-tested).
- AI providers: `src/lib/ai/provider.ts` — `AiProvider` interface,
  grounded retrieval over stored records (`retrieveRecords`), offline
  provider (deterministic, source of truth) and Gemini provider
  (POST `/api/gemini`, citations re-validated against sent record ids).
- Gemini backend: `api/gemini.ts` — Vercel function, typed fetch to the
  official `generativelanguage.googleapis.com/v1beta` generateContent
  REST endpoint, `x-goog-api-key` header from `GEMINI_API_KEY` env,
  25s timeout, 429/timeout/upstream mapping, input caps, citation
  extraction restricted to retrieved ids. No key in `dist/` (grep-verified).
- Design system: Figma file + `DESIGN.md`; one accent, flat panels.

## V4 layer (4.1.0)

- `src/lib/v4/types.ts` — `V4WorkspaceData` wraps the V2 `ImsaState` with
  projects, source docs, import jobs, graph nodes/edges, usage, analysis
  cache; defensive validation, foreign-workspace rows dropped.
- `src/lib/v4/workspaces.ts` — per-workspace IndexedDB/localStorage keys
  (`imsa.v4.workspace.<id>`), registry, legacy migration into private
  workspace "MUSA", fresh profile = empty "My Universe", scoped record access.
- `src/lib/v4/analysis.ts` — shared structured-analysis schema, strict
  validator, concise prompt, deterministic offline extractor.
- `api/analyse.ts` — Vercel function (named `POST` export), server-only key,
  mirrored validator (api/ is outside tsconfig), usage metadata passthrough.
- `src/lib/v4/importer.ts` — one shared pipeline for both modes (offline
  local adapter | Gemini `/api/analyse` adapter), persisted stages,
  content-hash duplicate policy (active → ask/update/separate; deleted →
  fresh), per-engine analysis cache, cancellation, pending/retry, section
  diff for revised versions, force-reanalyse.
- `src/lib/v4/projects.ts` — deletion integrity: project/graph/cache/stale
  refs cleaned in one pure transaction, shared records preserved, history
  kept with cleared project refs so re-import is never blocked.
- `src/lib/mode.ts` — app mode selects analysis + Assistant engine only;
  import is universal in both modes.
- `src/lib/v4/graph.ts` — stable IDs, project cluster construction,
  incremental cross-project edges, dismiss/remove.
- `src/lib/v4/usage.ts` — request/token accounting, throttling, backoff.
- `src/components/V4.tsx` — empty universe, explainer, import consent modal,
  duplicate prompt, Import Centre, Projects management, workspace settings.
- Navigation: Universe, Import Centre, Projects, Search, Memories,
  Assistant, Settings.
  Dashboard is secondary (under Projects); Connections lives in Memories.
