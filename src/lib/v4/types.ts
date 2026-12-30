/**
 * IMSA V4 core types.
 *
 * A V4 workspace wraps the existing V2 {@link ImsaState} (records/links are
 * unchanged, so every V2/V3 view keeps working) and adds project metadata,
 * preserved source documents, import jobs, a typed graph layer, AI usage
 * events and an analysis cache — all scoped to exactly one workspace.
 * Nothing in here is shared between workspaces: ids are derived from the
 * workspace id (see graph.ts) and persistence keys are per-workspace
 * (see workspaces.ts).
 */
import { emptyState, validateState, type ImsaState } from '../v2';
import type { ProjectAnalysis } from './analysis';

export interface Workspace {
  id: string;
  name: string;
  createdAt: string;
  /** Private workspaces (e.g. the migrated legacy "MUSA" workspace) are
   *  never offered for sharing/sync by the UI. */
  private?: boolean;
}

export interface WorkspaceRegistry {
  workspaces: Workspace[];
  activeId: string;
}

/** Metadata for one imported project. `id` IS the central project record id
 *  in `state.records` (type 'project'), so graph/UI code needs no mapping. */
export interface ProjectMeta {
  id: string;
  workspaceId: string;
  name: string;
  sourceDocId: string;
  contentHash: string;
  createdAt: string;
  updatedAt: string;
  /** 1 for the first import, +1 per accepted revised version. */
  version: number;
  /** Records the user edited by hand; re-imports must not overwrite these. */
  manuallyEditedRecordIds: string[];
}

/** The original uploaded document, preserved verbatim. Never deleted by a
 *  failed/cancelled import — it is what makes resume possible. */
export interface SourceDoc {
  id: string;
  workspaceId: string;
  projectId?: string;
  fileName: string;
  text: string;
  contentHash: string;
  size: number;
  createdAt: string;
  version: number;
}

export type ImportStage =
  | 'uploaded' | 'validated' | 'extracted' | 'analysing' | 'structured'
  | 'validated-data' | 'memories-saved' | 'relationships-saved'
  | 'universe-updated' | 'completed' | 'failed' | 'pending' | 'cancelled';

export const IMPORT_STAGES: ImportStage[] = [
  'uploaded', 'validated', 'extracted', 'analysing', 'structured',
  'validated-data', 'memories-saved', 'relationships-saved',
  'universe-updated', 'completed', 'failed', 'pending', 'cancelled',
];

export interface ImportJob {
  id: string;
  workspaceId: string;
  fileName: string;
  contentHash: string;
  stage: ImportStage;
  history: { stage: ImportStage; at: string; note?: string }[];
  error?: string;
  attempts: number;
  mode: 'gemini' | 'offline';
  projectId?: string;
  sourceDocId: string;
  createdAt: string;
  updatedAt: string;
  duplicateOfJobId?: string;
}

export interface GraphNode {
  id: string;
  workspaceId: string;
  projectId: string;
  recordId: string;
  category: string;
  label: string;
  x?: number;
  y?: number;
  z?: number;
}

export interface GraphEdge {
  id: string;
  workspaceId: string;
  projectId?: string;
  fromNodeId: string;
  toNodeId: string;
  label: string;
  category: string;
  confidence: number;
  evidence?: string;
  sourceDocId?: string;
  crossProject?: boolean;
  dismissed?: boolean;
}

export interface UsageEvent {
  id: string;
  at: string;
  kind: 'analyse' | 'ask';
  model?: string;
  promptTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  ok: boolean;
  code?: string;
}

export interface AnalysisCacheEntry {
  contentHash: string;
  analysis: ProjectAnalysis;
  at: string;
  model?: string;
}

export interface V4WorkspaceData {
  workspace: Workspace;
  state: ImsaState;
  projects: ProjectMeta[];
  sources: SourceDoc[];
  jobs: ImportJob[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  usage: UsageEvent[];
  cache: AnalysisCacheEntry[];
  /** Edge keys (see graph.edgeKeyFor) the user dismissed; never re-suggested. */
  dismissedEdgeKeys: string[];
}

export function emptyWorkspaceData(workspace: Workspace): V4WorkspaceData {
  return {
    workspace: { ...workspace },
    state: emptyState(),
    projects: [], sources: [], jobs: [], nodes: [], edges: [],
    usage: [], cache: [], dismissedEdgeKeys: [],
  };
}

/* ------------------------------------------------------------------ */
/* Defensive validation of persisted / imported workspace data.        */
/* ------------------------------------------------------------------ */

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 20000): string =>
  (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown, fallback = 0): number =>
  (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const strArr = (v: unknown, max = 5000): string[] =>
  Array.isArray(v)
    ? [...new Set(v.map((x) => str(x, 500).trim()).filter(Boolean))].slice(0, max)
    : [];
const nowIso = () => new Date().toISOString();
const isoOr = (v: unknown): string => str(v, 40) || nowIso();

export function validateWorkspace(v: unknown): Workspace | null {
  if (!isObj(v)) return null;
  const id = str(v.id, 200).trim();
  const name = str(v.name, 200).trim();
  if (!id || !name) return null;
  return { id, name, createdAt: isoOr(v.createdAt), private: v.private === true || undefined };
}

export function validateRegistry(v: unknown): WorkspaceRegistry | null {
  if (!isObj(v) || !Array.isArray(v.workspaces)) return null;
  const seen = new Set<string>();
  const workspaces: Workspace[] = [];
  for (const raw of v.workspaces.slice(0, 100)) {
    const ws = validateWorkspace(raw);
    if (ws && !seen.has(ws.id)) { seen.add(ws.id); workspaces.push(ws); }
  }
  if (!workspaces.length) return null;
  const activeId = str(v.activeId, 200);
  return { workspaces, activeId: seen.has(activeId) ? activeId : workspaces[0].id };
}

function validateAnalysisShape(v: unknown): ProjectAnalysis | null {
  if (!isObj(v)) return null;
  if (typeof v.projectName !== 'string' || !Array.isArray(v.records)
    || !Array.isArray(v.relationships)) return null;
  return v as unknown as ProjectAnalysis;
}

/**
 * Validate untrusted persisted data. Returns null (rather than a partially
 * invented workspace) when the workspace identity or the inner V2 state is
 * unusable, so callers never overwrite good data with a guess. Individual
 * malformed entries in the V4 arrays are dropped; every array is capped and
 * every entry must belong to this workspace (foreign-workspace rows are
 * dropped, which is also the tamper guard for hand-edited storage).
 */
export function validateWorkspaceData(raw: unknown): V4WorkspaceData | null {
  if (!isObj(raw)) return null;
  const workspace = validateWorkspace(raw.workspace);
  if (!workspace) return null;
  const wsId = workspace.id;
  const own = (o: Record<string, unknown>) => str(o.workspaceId, 200) === wsId;

  let state: ImsaState;
  if (raw.state === undefined || raw.state === null) {
    state = emptyState();
  } else {
    try { state = validateState(raw.state); } catch { return null; }
  }

  const list = <T,>(v: unknown, cap: number, fn: (o: Record<string, unknown>) => T | null): T[] => {
    if (!Array.isArray(v)) return [];
    const out: T[] = [];
    const seen = new Set<string>();
    for (const item of v.slice(0, cap * 2)) {
      if (!isObj(item)) continue;
      const parsed = fn(item);
      if (!parsed) continue;
      const id = (parsed as { id?: string }).id;
      if (id) { if (seen.has(id)) continue; seen.add(id); }
      out.push(parsed);
      if (out.length >= cap) break;
    }
    return out;
  };

  return {
    workspace,
    state,
    projects: list(raw.projects, 500, (o) => own(o) && str(o.id, 200) ? {
      id: str(o.id, 200), workspaceId: wsId, name: str(o.name, 300) || 'Untitled project',
      sourceDocId: str(o.sourceDocId, 200), contentHash: str(o.contentHash, 200),
      createdAt: isoOr(o.createdAt), updatedAt: isoOr(o.updatedAt),
      version: Math.max(1, Math.round(num(o.version, 1))),
      manuallyEditedRecordIds: strArr(o.manuallyEditedRecordIds, 5000),
    } : null),
    sources: list(raw.sources, 1000, (o) => own(o) && str(o.id, 200) && typeof o.text === 'string' ? {
      id: str(o.id, 200), workspaceId: wsId,
      projectId: str(o.projectId, 200) || undefined,
      fileName: str(o.fileName, 500) || 'document.txt',
      text: str(o.text, 4_000_000), contentHash: str(o.contentHash, 200),
      size: Math.max(0, num(o.size)), createdAt: isoOr(o.createdAt),
      version: Math.max(1, Math.round(num(o.version, 1))),
    } : null),
    jobs: list(raw.jobs, 1000, (o) => own(o) && str(o.id, 200) ? {
      id: str(o.id, 200), workspaceId: wsId,
      fileName: str(o.fileName, 500) || 'document.txt',
      contentHash: str(o.contentHash, 200),
      stage: IMPORT_STAGES.includes(o.stage as ImportStage) ? (o.stage as ImportStage) : 'failed',
      history: Array.isArray(o.history)
        ? o.history.filter(isObj).slice(-200).map((h) => ({
          stage: IMPORT_STAGES.includes(h.stage as ImportStage) ? (h.stage as ImportStage) : 'failed',
          at: isoOr(h.at), note: str(h.note, 1000) || undefined,
        }))
        : [],
      error: str(o.error, 2000) || undefined,
      attempts: Math.max(0, Math.round(num(o.attempts))),
      mode: o.mode === 'offline' ? 'offline' : 'gemini',
      projectId: str(o.projectId, 200) || undefined,
      sourceDocId: str(o.sourceDocId, 200),
      createdAt: isoOr(o.createdAt), updatedAt: isoOr(o.updatedAt),
      duplicateOfJobId: str(o.duplicateOfJobId, 200) || undefined,
    } : null),
    nodes: list(raw.nodes, 10000, (o) => own(o) && str(o.id, 300) && str(o.recordId, 300) ? {
      id: str(o.id, 300), workspaceId: wsId, projectId: str(o.projectId, 300),
      recordId: str(o.recordId, 300), category: str(o.category, 120) || 'concept',
      label: str(o.label, 300),
      x: typeof o.x === 'number' && Number.isFinite(o.x) ? o.x : undefined,
      y: typeof o.y === 'number' && Number.isFinite(o.y) ? o.y : undefined,
      z: typeof o.z === 'number' && Number.isFinite(o.z) ? o.z : undefined,
    } : null),
    edges: list(raw.edges, 20000, (o) => own(o) && str(o.id, 300)
      && str(o.fromNodeId, 300) && str(o.toNodeId, 300)
      && str(o.fromNodeId, 300) !== str(o.toNodeId, 300) ? {
        id: str(o.id, 300), workspaceId: wsId,
        projectId: str(o.projectId, 300) || undefined,
        fromNodeId: str(o.fromNodeId, 300), toNodeId: str(o.toNodeId, 300),
        label: str(o.label, 300), category: str(o.category, 120) || 'related',
        confidence: Math.min(1, Math.max(0, num(o.confidence, 0.5))),
        evidence: str(o.evidence, 2000) || undefined,
        sourceDocId: str(o.sourceDocId, 300) || undefined,
        crossProject: o.crossProject === true || undefined,
        dismissed: o.dismissed === true || undefined,
      } : null),
    usage: list(raw.usage, 5000, (o) => str(o.id, 200) ? {
      id: str(o.id, 200), at: isoOr(o.at),
      kind: o.kind === 'ask' ? 'ask' : 'analyse',
      model: str(o.model, 200) || undefined,
      promptTokens: typeof o.promptTokens === 'number' ? Math.max(0, o.promptTokens) : undefined,
      outputTokens: typeof o.outputTokens === 'number' ? Math.max(0, o.outputTokens) : undefined,
      totalTokens: typeof o.totalTokens === 'number' ? Math.max(0, o.totalTokens) : undefined,
      ok: o.ok === true, code: str(o.code, 100) || undefined,
    } : null),
    cache: list(raw.cache, 200, (o) => {
      const analysis = validateAnalysisShape(o.analysis);
      return str(o.contentHash, 200) && analysis ? {
        // Cache entries have no id; contentHash+engine is the dedupe key
        // (offline and Gemini analyses of one document coexist).
        id: `${str(o.contentHash, 200)}\u001f${str(o.model, 200)}`,
        contentHash: str(o.contentHash, 200), analysis,
        at: isoOr(o.at), model: str(o.model, 200) || undefined,
      } as AnalysisCacheEntry & { id: string } : null;
    }).map(({ contentHash, analysis, at, model }) => ({ contentHash, analysis, at, model })),
    dismissedEdgeKeys: strArr(raw.dismissedEdgeKeys, 5000),
  };
}
