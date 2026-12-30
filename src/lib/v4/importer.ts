/**
 * V4 document importer: one .txt project document -> structured memories,
 * relationships and universe nodes, through a persisted stage pipeline.
 *
 * Guarantees:
 *  - The uploaded source is preserved in the returned data from the first
 *    stage on, whatever happens later (AI failure, cancellation, crash
 *    between stages): re-running runImport with the same text resumes.
 *  - Duplicate content (same SHA-256) of an ACTIVE project never triggers
 *    a second analysis silently: the caller chooses update vs separate.
 *    Content whose project was DELETED imports fresh — a completed job or
 *    preserved source from a deleted project never blocks re-import.
 *  - Analyses are cached by content hash + engine before any AI call, so
 *    an offline-cached analysis is never silently served in Gemini Mode
 *    (or vice versa): mode selects the engine, always.
 *  - A revised version only re-analyses added/changed sections; unchanged
 *    memories are preserved and manually edited ones are never overwritten
 *    (they are reported as conflicts).
 *  - Idempotent: stable ids everywhere, so re-running adds no duplicates.
 */
import {
  detectProjectName, localExtract, validateAnalysis,
  type ProjectAnalysis,
} from './analysis';
import {
  applyGraph, buildProjectGraph, edgeKeyFor, findCrossProjectEdges,
  normalizeKey, projectIdFor, stableHash,
} from './graph';
import { recordUsage, OFFLINE_MODEL } from './usage';
import type {
  ImportJob, ImportStage, ProjectMeta, SourceDoc, V4WorkspaceData,
} from './types';

export const MAX_TXT_BYTES = 2 * 1024 * 1024;

/* ------------------------------------------------------------------ */
/* Hashing                                                             */
/* ------------------------------------------------------------------ */

/** Synchronous FNV-1a (64-bit, two seeds) hex hash. Fallback for
 *  environments without WebCrypto, and the section-diff fingerprint. */
export function hashContentSync(text: string): string {
  const fnv64 = (seed: bigint): string => {
    let h = seed;
    const prime = 0x100000001b3n;
    const mask = 0xffffffffffffffffn;
    for (let i = 0; i < text.length; i += 1) {
      h ^= BigInt(text.charCodeAt(i));
      h = (h * prime) & mask;
    }
    return h.toString(16).padStart(16, '0');
  };
  return fnv64(0xcbf29ce484222325n) + fnv64(0x84222325cbf29ce4n);
}

/** SHA-256 hex via WebCrypto; falls back to {@link hashContentSync}. */
export async function hashContent(text: string): Promise<string> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (subtle) {
      const digest = await subtle.digest('SHA-256', new TextEncoder().encode(text));
      return [...new Uint8Array(digest)]
        .map((b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch { /* fall through to sync hash */ }
  return hashContentSync(text);
}

/* ------------------------------------------------------------------ */
/* File validation + sections                                          */
/* ------------------------------------------------------------------ */

export function validateTxtFile(
  file: { name: string; size: number; type?: string },
  text: string,
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!/\.txt$/i.test(file.name.trim())) errors.push('Only .txt files are supported.');
  if (file.type && file.type !== 'text/plain' && file.type !== 'application/octet-stream') {
    errors.push(`Unexpected file type "${file.type}"; expected plain text.`);
  }
  const byteSize = new TextEncoder().encode(text).length;
  if (file.size > MAX_TXT_BYTES || byteSize > MAX_TXT_BYTES) {
    errors.push('File is larger than 2 MB.');
  }
  if (!text.trim()) errors.push('File is empty.');
  if (text.includes('\u0000')) errors.push('File contains NUL bytes; it does not look like plain text.');
  return { ok: errors.length === 0, errors };
}

export interface Section { heading: string; body: string; hash: string }

const MD_HEADING = /^#{1,6}\s+(.+?)\s*#*\s*$/;
const CAPS_HEADING = /^([A-Z][A-Z0-9 ,&'()/:-]{2,60}):?$/;

/** Split a document into headed sections (Markdown `#`, setext `===`/`---`
 *  underlines, or ALL-CAPS heading lines). Text before the first heading is
 *  a section with heading ''. A document with no headings is one section. */
export function splitSections(text: string): Section[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const raw: { heading: string; lines: string[] }[] = [{ heading: '', lines: [] }];
  const push = (heading: string) => raw.push({ heading: heading.trim(), lines: [] });

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const md = MD_HEADING.exec(line.trim());
    if (md) { push(md[1]); continue; }
    const next = lines[i + 1]?.trim() ?? '';
    if (line.trim() && (/^={3,}$/.test(next) || /^-{3,}$/.test(next))
      && line.trim().length <= 120) {
      push(line.trim());
      i += 1; // consume underline
      continue;
    }
    const caps = CAPS_HEADING.exec(line.trim());
    if (caps && /[A-Z]{3,}/.test(caps[1]) && line.trim() === line.trim().toUpperCase()) {
      push(caps[1].trim());
      continue;
    }
    raw[raw.length - 1].lines.push(line);
  }

  return raw
    .map(({ heading, lines: bodyLines }) => {
      const body = bodyLines.join('\n').trim();
      return { heading, body, hash: hashContentSync(`${normalizeKey(heading)}\n${body}`) };
    })
    .filter((s, i) => i > 0 || s.body.length > 0 || raw.length === 1);
}

export interface SectionDiff {
  added: Section[];
  removed: Section[];
  changed: { heading: string; before: Section; after: Section }[];
  unchanged: Section[];
}

/** Diff by heading identity + content hash. Duplicate headings are matched
 *  in document order. */
export function diffSections(oldText: string, newText: string): SectionDiff {
  const oldSections = splitSections(oldText);
  const newSections = splitSections(newText);
  const oldByHeading = new Map<string, Section[]>();
  for (const s of oldSections) {
    const key = normalizeKey(s.heading);
    oldByHeading.set(key, [...(oldByHeading.get(key) ?? []), s]);
  }
  const diff: SectionDiff = { added: [], removed: [], changed: [], unchanged: [] };
  for (const section of newSections) {
    const queue = oldByHeading.get(normalizeKey(section.heading));
    const before = queue?.shift();
    if (!before) diff.added.push(section);
    else if (before.hash === section.hash) diff.unchanged.push(section);
    else diff.changed.push({ heading: section.heading, before, after: section });
  }
  for (const queue of oldByHeading.values()) diff.removed.push(...queue);
  return diff;
}

const sectionsToText = (sections: Section[]): string =>
  sections.map((s) => (s.heading ? `## ${s.heading}\n${s.body}` : s.body)).join('\n\n');

/* ------------------------------------------------------------------ */
/* Import pipeline                                                     */
/* ------------------------------------------------------------------ */

export interface AnalyseResult {
  analysis: ProjectAnalysis;
  usage?: {
    model?: string; promptTokens?: number;
    outputTokens?: number; totalTokens?: number;
  };
}

export type DuplicatePolicy = 'ask' | 'update' | 'separate';

export interface ImportOptions {
  fileName: string;
  text: string;
  mode: 'gemini' | 'offline';
  /** What to do when identical content already exists as an ACTIVE project.
   *  'ask' (default) returns duplicateChoiceRequired without mutating data;
   *  'update' re-imports as a revised version of that project; 'separate'
   *  creates a fresh, distinct project. Deleted projects never prompt. */
  duplicatePolicy?: DuplicatePolicy;
  /** Re-analyse even when content/cache is unchanged (Reanalyse action). */
  forceReanalyse?: boolean;
  /** Remote analysis (Gemini). Not called in offline mode, for duplicates,
   *  or on a cache hit. Throwing leaves the job 'pending' for resume. */
  analyse: (text: string, fileName: string) => Promise<AnalyseResult>;
  onStage?: (stage: ImportStage, job: ImportJob) => void;
  signal?: AbortSignal;
  /** Import as a revised version of this existing project. */
  existingProjectId?: string;
  now?: () => string;
}

export interface ImportResult {
  data: V4WorkspaceData;
  job: ImportJob;
  projectId?: string;
  duplicate: boolean;
  conflicts: string[];
  /** True when identical content exists as an active project and the
   *  caller must ask the user: update it or import separately. Data is
   *  returned unmutated in that case. */
  duplicateChoiceRequired?: boolean;
  existingProjectId?: string;
  existingProjectName?: string;
}

export interface DuplicateInspection {
  contentHash: string;
  /** Project with identical content that still exists (not deleted). */
  activeProject?: ProjectMeta;
  /** Identical content was imported before but its project is gone. */
  previouslyDeleted: boolean;
}

/** Classify identical content: active duplicate vs previously deleted.
 *  Filename is never an identifier — only the content hash + whether the
 *  project it produced still exists. */
export async function inspectDuplicate(
  data: V4WorkspaceData, text: string,
): Promise<DuplicateInspection> {
  const contentHash = await hashContent(text);
  const activeProject = data.projects.find((pr) => pr.contentHash === contentHash)
    ?? (() => {
      const job = data.jobs.find(
        (j) => j.contentHash === contentHash && j.stage === 'completed' && j.projectId,
      );
      return job ? data.projects.find((pr) => pr.id === job.projectId) : undefined;
    })();
  const previouslyDeleted = !activeProject && (
    data.jobs.some((j) => j.contentHash === contentHash && j.stage === 'completed')
    || data.sources.some((src) => src.contentHash === contentHash
      && (!src.projectId || !data.projects.some((pr) => pr.id === src.projectId)))
  );
  return { contentHash, activeProject, previouslyDeleted };
}

export async function runImport(
  input: V4WorkspaceData, opts: ImportOptions,
): Promise<ImportResult> {
  const wsId = input.workspace.id;
  const now = opts.now ?? (() => new Date().toISOString());
  let data = input;
  const contentHash = await hashContent(opts.text);
  const byteSize = new TextEncoder().encode(opts.text).length;

  /* --- source document (preserved from the very first stage) --- */
  const existingSource = data.sources.find((s) => s.contentHash === contentHash);
  const source: SourceDoc = existingSource ?? {
    id: `src-${stableHash(`${wsId}\u001f${contentHash}`)}`,
    workspaceId: wsId,
    projectId: opts.existingProjectId,
    fileName: opts.fileName, text: opts.text, contentHash,
    size: byteSize, createdAt: now(),
    version: opts.existingProjectId
      ? Math.max(0, ...data.sources
        .filter((s) => s.projectId === opts.existingProjectId)
        .map((s) => s.version)) + 1
      : 1,
  };
  if (!existingSource) data = { ...data, sources: [...data.sources, source] };

  /* --- duplicate management: content hash + project existence.
         Identical ACTIVE project -> ask/update/separate.
         Previously DELETED project -> fresh import, never blocked. --- */
  const inspection = await inspectDuplicate(data, opts.text);
  const completedJob = data.jobs.find(
    (j) => j.contentHash === contentHash && j.stage === 'completed',
  );
  let existingMeta = opts.existingProjectId
    ? data.projects.find((pr) => pr.id === opts.existingProjectId)
    : undefined;
  const activeDuplicate = !existingMeta ? inspection.activeProject : undefined;
  const policy = opts.duplicatePolicy ?? 'ask';
  if (activeDuplicate && !opts.forceReanalyse) {
    if (policy === 'ask') {
      const job = completedJob ?? {
        id: `job-${stableHash(`${wsId}\u001f${contentHash}\u001f${opts.mode}`)}`,
        workspaceId: wsId, fileName: opts.fileName, contentHash,
        stage: 'completed' as const,
        history: [{ stage: 'completed' as const, at: now(), note: 'Duplicate of active project' }],
        attempts: 0, mode: opts.mode, projectId: activeDuplicate.id,
        sourceDocId: source.id, createdAt: now(), updatedAt: now(),
      };
      return {
        data: input, job, projectId: activeDuplicate.id, duplicate: true,
        conflicts: [], duplicateChoiceRequired: true,
        existingProjectId: activeDuplicate.id,
        existingProjectName: activeDuplicate.name,
      };
    }
    if (policy === 'update') existingMeta = activeDuplicate;
    // policy 'separate': fall through and create a fresh distinct project.
  }
  if (existingMeta && existingMeta.contentHash === contentHash && !opts.forceReanalyse) {
    const job = completedJob ?? data.jobs.find((j) => j.contentHash === contentHash);
    const duplicateJob: ImportJob = job ?? {
      id: `job-${stableHash(`${wsId}\u001f${contentHash}\u001f${opts.mode}`)}`,
      workspaceId: wsId, fileName: opts.fileName, contentHash,
      stage: 'completed',
      history: [{ stage: 'completed', at: now(), note: 'Duplicate of existing import' }],
      attempts: 0, mode: opts.mode,
      projectId: existingMeta.id,
      sourceDocId: source.id, createdAt: now(), updatedAt: now(),
    };
    opts.onStage?.('completed', duplicateJob);
    return {
      data, job: duplicateJob, projectId: existingMeta.id,
      duplicate: true, conflicts: [],
    };
  }
  const freshProject = policy === 'separate' && !!activeDuplicate
    || inspection.previouslyDeleted;

  /* --- job: reuse a pending/failed/cancelled job for this content so a
         resume continues the same job instead of piling up new ones --- */
  const priorJob = data.jobs.find((j) => j.contentHash === contentHash
    && j.mode === opts.mode && j.stage !== 'completed');
  let job: ImportJob = priorJob
    ? { ...priorJob, history: [...priorJob.history], error: undefined }
    : {
      id: `job-${stableHash(`${wsId}\u001f${contentHash}\u001f${opts.mode}\u001f${opts.existingProjectId ?? ''}\u001f${data.jobs.length}\u001f${now()}`)}`,
      workspaceId: wsId, fileName: opts.fileName, contentHash,
      stage: 'uploaded', history: [], attempts: 0, mode: opts.mode,
      projectId: opts.existingProjectId, sourceDocId: source.id,
      createdAt: now(), updatedAt: now(),
    };

  const persistJobAndSource = () => {
    const jobs = data.jobs.some((j) => j.id === job.id)
      ? data.jobs.map((j) => (j.id === job.id ? job : j))
      : [...data.jobs, job];
    const sources = data.sources.some((s) => s.id === source.id)
      ? data.sources.map((s) => (s.id === source.id ? { ...s, projectId: s.projectId ?? job.projectId } : s))
      : [...data.sources, { ...source, projectId: job.projectId }];
    data = { ...data, jobs, sources };
  };
  const transition = (stage: ImportStage, note?: string) => {
    job = {
      ...job, stage, updatedAt: now(),
      history: job.history[job.history.length - 1]?.stage === stage && !note
        ? job.history
        : [...job.history, { stage, at: now(), note }],
    };
    persistJobAndSource();
    opts.onStage?.(stage, job);
  };
  const cancelled = (): ImportResult => {
    transition('cancelled', 'Cancelled by user; source document preserved');
    return { data, job, projectId: job.projectId, duplicate: false, conflicts: [] };
  };

  transition('uploaded');
  if (opts.signal?.aborted) return cancelled();

  const validation = validateTxtFile(
    { name: opts.fileName, size: byteSize, type: 'text/plain' }, opts.text,
  );
  if (!validation.ok) {
    job = { ...job, error: validation.errors.join(' ') };
    transition('failed', validation.errors.join(' '));
    return { data, job, projectId: job.projectId, duplicate: false, conflicts: [] };
  }
  transition('validated');
  if (opts.signal?.aborted) return cancelled();

  /* --- work out what actually needs analysing --- */
  let analyseText = opts.text;
  let diff: SectionDiff | undefined;
  if (existingMeta && !opts.forceReanalyse) {
    const oldSource = data.sources.find((s) => s.id === existingMeta.sourceDocId);
    diff = diffSections(oldSource?.text ?? '', opts.text);
    const toAnalyse = [...diff.added, ...diff.changed.map((c) => c.after)];
    transition('extracted',
      `${diff.added.length} added, ${diff.changed.length} changed, `
      + `${diff.unchanged.length} unchanged, ${diff.removed.length} removed section(s)`);
    if (!toAnalyse.length) {
      // Nothing new to learn (unchanged/removed only): accept the new
      // version, preserve every existing memory, skip analysis entirely.
      const meta: ProjectMeta = {
        ...existingMeta, sourceDocId: source.id, contentHash,
        version: existingMeta.version + 1, updatedAt: now(),
      };
      data = {
        ...data,
        projects: data.projects.map((p) => (p.id === meta.id ? meta : p)),
      };
      job = { ...job, projectId: meta.id };
      transition('completed', 'No added/changed sections; existing memories preserved');
      return { data, job, projectId: meta.id, duplicate: false, conflicts: [] };
    }
    analyseText = sectionsToText(toAnalyse);
  } else {
    transition('extracted', `${splitSections(opts.text).length} section(s)`);
  }
  if (opts.signal?.aborted) return cancelled();

  /* --- analysis: cache first, offline extractor, or remote --- */
  const analyseHash = analyseText === opts.text
    ? contentHash : await hashContent(analyseText);
  const cacheForEngine = (model: string | undefined): boolean =>
    opts.mode === 'offline' ? model === OFFLINE_MODEL : model !== OFFLINE_MODEL;
  const cached = opts.forceReanalyse ? undefined
    : data.cache.find((c) => c.contentHash === analyseHash && cacheForEngine(c.model));
  let analysis: ProjectAnalysis;
  let analysisModel: string | undefined;
  job = { ...job, attempts: job.attempts + 1 };
  transition('analysing', cached ? 'Analysis cache hit' : undefined);
  try {
    if (cached) {
      analysis = cached.analysis;
    } else if (opts.mode === 'offline') {
      analysis = localExtract(analyseText, opts.fileName);
      data = recordUsage(data, { kind: 'analyse', model: OFFLINE_MODEL, ok: true });
    } else {
      const result = await opts.analyse(analyseText, opts.fileName);
      analysis = result.analysis;
      analysisModel = result.usage?.model;
      data = recordUsage(data, {
        kind: 'analyse', ok: true, model: result.usage?.model,
        promptTokens: result.usage?.promptTokens,
        outputTokens: result.usage?.outputTokens,
        totalTokens: result.usage?.totalTokens,
      });
    }
  } catch (err) {
    if (opts.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      return cancelled();
    }
    const code = (err as { code?: unknown; status?: unknown })?.code
      ?? (err as { status?: unknown })?.status;
    data = recordUsage(data, {
      kind: 'analyse', ok: false,
      code: code !== undefined ? String(code) : undefined,
    });
    job = {
      ...job,
      error: err instanceof Error ? err.message : 'Analysis failed',
    };
    if (opts.mode === 'offline') {
      // Local extraction failed: surface a real error; retry stays available
      // and the source is preserved. Never silently switch engines.
      transition('failed', 'Offline analysis failed; source preserved for retry');
    } else {
      // Gemini unavailable: pending, not failed — the upload is safe and
      // retry is one re-run. Never silently fall back to offline analysis.
      transition('pending', 'Gemini analysis unavailable; source preserved for retry');
    }
    return { data, job, projectId: job.projectId, duplicate: false, conflicts: [] };
  }
  if (opts.signal?.aborted) return cancelled();

  transition('structured');
  const validated = validateAnalysis(
    analysis,
    existingMeta?.name ?? detectProjectName(opts.text, opts.fileName),
  );
  if (!validated) {
    job = { ...job, error: 'Analysis failed validation (no usable project name).' };
    transition(opts.mode === 'offline' ? 'failed' : 'pending',
      'Analysis failed validation; source preserved for retry');
    return { data, job, projectId: job.projectId, duplicate: false, conflicts: [] };
  }
  analysis = validated;
  if (existingMeta) analysis = { ...analysis, projectName: existingMeta.name };
  transition('validated-data');

  if (!cached) {
    data = {
      ...data,
      cache: [...data.cache.filter((c) => !(c.contentHash === analyseHash && cacheForEngine(c.model))), {
        contentHash: analyseHash, analysis, at: now(),
        model: opts.mode === 'offline' ? OFFLINE_MODEL : (analysisModel ?? 'gemini'),
      }].slice(-200),
    };
  }
  if (opts.signal?.aborted) return cancelled();

  /* --- build + apply graph --- */
  const baseProjectId = projectIdFor(wsId, analysis.projectName);
  const projectId = existingMeta?.id ?? (freshProject
    ? `${baseProjectId}-${stableHash(`${contentHash}\u001f${now()}\u001f${data.jobs.length}`).slice(0, 8)}`
    : baseProjectId);
  job = { ...job, projectId };
  const built = buildProjectGraph(data, projectId, analysis, source.id, {
    mode: opts.mode, now: now(),
  });
  const applied = applyGraph(data, built);
  data = applied.data;
  transition('memories-saved',
    `${applied.addedRecordIds.length} added, ${applied.updatedRecordIds.length} updated`
    + (applied.conflicts.length ? `, ${applied.conflicts.length} manual-edit conflict(s)` : ''));
  transition('relationships-saved', `${built.edges.length} relationship(s)`);
  if (opts.signal?.aborted) return cancelled();

  /* --- cross-project edges (incremental, this project only) --- */
  const crossEdges = findCrossProjectEdges(data, projectId)
    .filter((e) => !data.dismissedEdgeKeys.includes(edgeKeyFor(e)));
  if (crossEdges.length) {
    const known = new Set(data.edges.map((e) => e.id));
    data = {
      ...data,
      edges: [...data.edges, ...crossEdges.filter((e) => !known.has(e.id))],
    };
  }
  transition('universe-updated',
    crossEdges.length ? `${crossEdges.length} cross-project link(s)` : undefined);

  /* --- project metadata --- */
  const meta: ProjectMeta = existingMeta
    ? {
      ...existingMeta, sourceDocId: source.id, contentHash,
      version: existingMeta.version + 1, updatedAt: now(),
    }
    : (() => {
      const prior = data.projects.find((p) => p.id === projectId);
      return prior
        ? { ...prior, sourceDocId: source.id, contentHash, version: prior.version + 1, updatedAt: now() }
        : {
          id: projectId, workspaceId: wsId, name: analysis.projectName,
          sourceDocId: source.id, contentHash,
          createdAt: now(), updatedAt: now(), version: 1,
          manuallyEditedRecordIds: [],
        };
    })();
  data = {
    ...data,
    projects: data.projects.some((p) => p.id === meta.id)
      ? data.projects.map((p) => (p.id === meta.id ? meta : p))
      : [...data.projects, meta],
    sources: data.sources.map((s) =>
      s.id === source.id ? { ...s, projectId } : s),
  };

  transition('completed');
  return { data, job, projectId, duplicate: false, conflicts: applied.conflicts };
}
