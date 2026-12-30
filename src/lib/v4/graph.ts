/**
 * V4 graph construction: turns a {@link ProjectAnalysis} into records, links,
 * nodes and edges with STABLE ids, so re-importing the same document (or a
 * revised version) updates the same memories instead of duplicating them.
 *
 * Category -> RecordType mapping (the exact extracted category is always
 * preserved in `record.category`; `type` only picks the V2 shape/colour):
 *   technology/language/hardware/software/component/framework/library/
 *     tool/platform/database/architecture -> technology
 *   objective/goal/vision/problem/challenge/risk -> thought
 *   milestone/experiment/test/prototype/result   -> experiment
 *   decision -> decision        research/reference -> research
 *   document/requirement/specification           -> document
 *   discovery/finding/lesson/outcome             -> discovery
 *   question/unknown -> question   idea/feature/solution -> idea
 *   project -> project           anything else   -> thought
 */
import { blankRecord, type KnowledgeRecord, type RecordType } from '../v2';
import type { Link } from '../../types';
import type { ExtractedRecord, ProjectAnalysis } from './analysis';
import type { GraphEdge, GraphNode, V4WorkspaceData } from './types';

/* ------------------------------------------------------------------ */
/* Stable ids                                                          */
/* ------------------------------------------------------------------ */

/** Two independent FNV-1a 32-bit passes -> 16 hex chars. Deterministic
 *  across sessions/devices; collision risk is negligible at IMSA scale and
 *  ids are only ever compared within one workspace. */
export function stableHash(input: string): string {
  const pass = (seed: number): string => {
    let h = seed >>> 0;
    for (let i = 0; i < input.length; i += 1) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  };
  return pass(0x811c9dc5) + pass(0x01000193 ^ 0x811c9dc5);
}

export const normalizeKey = (s: string): string =>
  s.trim().toLowerCase().replace(/\s+/g, ' ');

const joinKey = (...parts: string[]): string => parts.map(normalizeKey).join('\u001f');

export function projectIdFor(workspaceId: string, projectName: string): string {
  return `proj-${stableHash(joinKey(workspaceId, 'project', projectName))}`;
}
export function recordIdFor(
  workspaceId: string, projectId: string, title: string, category: string,
): string {
  return `rec-${stableHash(joinKey(workspaceId, projectId, title, category))}`;
}
export function nodeIdFor(
  workspaceId: string, projectId: string, title: string, category: string,
): string {
  return `node-${stableHash(joinKey(workspaceId, projectId, title, category))}`;
}
export function edgeIdFor(fromNodeId: string, toNodeId: string, label: string): string {
  return `edge-${stableHash(joinKey(fromNodeId, toNodeId, label))}`;
}
/** Dismissal identity: survives edge-id changes, keyed by meaning. */
export function edgeKeyFor(
  e: Pick<GraphEdge, 'fromNodeId' | 'toNodeId' | 'label' | 'category'>,
): string {
  return joinKey(e.fromNodeId, e.toNodeId, e.label, e.category);
}
export const linkIdForEdge = (edgeId: string): string => `link-${stableHash(edgeId)}`;

const TYPE_BY_CATEGORY: Record<string, RecordType> = {
  technology: 'technology', language: 'technology', hardware: 'technology',
  software: 'technology', component: 'technology', framework: 'technology',
  library: 'technology', tool: 'technology', platform: 'technology',
  database: 'technology', architecture: 'technology',
  objective: 'thought', goal: 'thought', vision: 'thought',
  problem: 'thought', challenge: 'thought', risk: 'thought',
  milestone: 'experiment', experiment: 'experiment', test: 'experiment',
  prototype: 'experiment', result: 'experiment',
  decision: 'decision', research: 'research', reference: 'research',
  document: 'document', requirement: 'document', specification: 'document',
  discovery: 'discovery', finding: 'discovery', lesson: 'discovery',
  outcome: 'discovery', question: 'question', unknown: 'question',
  idea: 'idea', feature: 'idea', solution: 'idea', concept: 'idea',
  project: 'project', constraint: 'thought', dependency: 'thought',
  person: 'thought', entity: 'thought', unclassified: 'thought',
};
export function recordTypeForCategory(category: string): RecordType {
  return TYPE_BY_CATEGORY[normalizeKey(category)] ?? 'thought';
}

const clamp01 = (n: number): number =>
  (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.5);
const cleanTags = (values: string[]): string[] =>
  [...new Set(values.map((v) => v.trim()).filter(Boolean))].slice(0, 16);

export interface BuiltGraph {
  projectId: string;
  records: KnowledgeRecord[];
  links: Link[];
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface BuildOptions {
  mode?: 'gemini' | 'offline';
  now?: string;
}

/**
 * Build (but do not apply) the graph for one analysed project document.
 * Pure: same inputs -> same ids. Central project record id === projectId.
 */
export function buildProjectGraph(
  data: V4WorkspaceData,
  projectId: string,
  analysis: ProjectAnalysis,
  sourceDocId: string,
  opts: BuildOptions = {},
): BuiltGraph {
  const wsId = data.workspace.id;
  const now = opts.now ?? new Date().toISOString();
  const origin = opts.mode === 'offline' ? 'Offline-extracted' : 'AI-extracted';
  const projectName = analysis.projectName?.trim() || 'Untitled project';

  const historyFor = (confidence: number, what: string) => [{
    id: `hist-${stableHash(joinKey(sourceDocId, projectId, what))}`,
    at: now, kind: 'extraction',
    text: `${origin} (confidence ${clamp01(confidence).toFixed(2)})`,
  }];

  const statedStatus = (analysis.status ?? '').trim();
  const central = blankRecord({
    id: projectId, type: 'project', title: projectName,
    body: [analysis.description ?? '', statedStatus ? `Status: ${statedStatus}` : '']
      .filter(Boolean).join('\n\n'),
    originalDescription: analysis.description ?? '',
    objective: analysis.objective ?? '', category: 'project',
    tags: cleanTags((analysis.records ?? []).flatMap((r) => r.concepts ?? [])).slice(0, 16),
    status: 'exploring', sourceRefs: [sourceDocId],
    history: historyFor(1, 'project'), createdAt: now, updatedAt: now,
  });

  const records: KnowledgeRecord[] = [central];
  const nodes: GraphNode[] = [{
    id: nodeIdFor(wsId, projectId, projectName, 'project'),
    workspaceId: wsId, projectId, recordId: projectId,
    category: 'project', label: projectName,
  }];
  const byTitle = new Map<string, { record: KnowledgeRecord; node: GraphNode }>();
  byTitle.set(normalizeKey(projectName), { record: central, node: nodes[0] });
  const seenRecordIds = new Set([projectId]);

  for (const extracted of (analysis.records ?? []) as ExtractedRecord[]) {
    const title = extracted.title?.trim();
    if (!title) continue;
    const category = (extracted.category?.trim() || 'concept');
    const id = recordIdFor(wsId, projectId, title, category);
    if (seenRecordIds.has(id)) continue;
    // A "project" record naming the project itself is the central record.
    if (normalizeKey(category) === 'project' && normalizeKey(title) === normalizeKey(projectName)) continue;
    seenRecordIds.add(id);
    const record = blankRecord({
      id, type: recordTypeForCategory(category), title,
      body: extracted.content ?? '', originalDescription: extracted.content ?? '',
      category, tags: cleanTags([...(extracted.entities ?? []), ...(extracted.concepts ?? [])]),
      status: 'captured', sourceRefs: [sourceDocId],
      startDate: extracted.date && /^\d{4}-\d{2}-\d{2}/.test(extracted.date)
        ? extracted.date.slice(0, 10) : '',
      history: historyFor(extracted.confidence, `${title}|${category}`),
      createdAt: now, updatedAt: now,
    });
    const node: GraphNode = {
      id: nodeIdFor(wsId, projectId, title, category),
      workspaceId: wsId, projectId, recordId: id, category, label: title,
    };
    records.push(record);
    nodes.push(node);
    if (!byTitle.has(normalizeKey(title))) byTitle.set(normalizeKey(title), { record, node });
  }

  const edges: GraphEdge[] = [];
  const seenEdgeIds = new Set<string>();
  const addEdge = (edge: GraphEdge) => {
    if (edge.fromNodeId === edge.toNodeId || seenEdgeIds.has(edge.id)) return;
    seenEdgeIds.add(edge.id);
    edges.push(edge);
  };

  for (const rel of analysis.relationships ?? []) {
    const from = byTitle.get(normalizeKey(rel.fromTitle ?? ''));
    const to = byTitle.get(normalizeKey(rel.toTitle ?? ''));
    if (!from || !to) continue;
    const label = rel.label?.trim() || 'related to';
    addEdge({
      id: edgeIdFor(from.node.id, to.node.id, label),
      workspaceId: wsId, projectId,
      fromNodeId: from.node.id, toNodeId: to.node.id, label,
      category: rel.category?.trim() || 'related',
      confidence: clamp01(rel.confidence),
      evidence: rel.evidence?.trim() || undefined, sourceDocId,
    });
  }

  // Every extracted memory hangs off the project unless a relationship
  // already connects the pair (in either direction).
  const centralNodeId = nodes[0].id;
  for (const node of nodes.slice(1)) {
    const covered = edges.some((e) =>
      (e.fromNodeId === centralNodeId && e.toNodeId === node.id)
      || (e.fromNodeId === node.id && e.toNodeId === centralNodeId));
    if (covered) continue;
    addEdge({
      id: edgeIdFor(centralNodeId, node.id, 'contains'),
      workspaceId: wsId, projectId,
      fromNodeId: centralNodeId, toNodeId: node.id, label: 'contains',
      category: 'contains', confidence: 0.95,
      evidence: `Extracted from source document ${sourceDocId}`, sourceDocId,
    });
  }

  const recordIdByNode = new Map(nodes.map((n) => [n.id, n.recordId]));
  const links: Link[] = [];
  const seenPairs = new Set<string>();
  for (const edge of edges) {
    const sourceId = recordIdByNode.get(edge.fromNodeId);
    const targetId = recordIdByNode.get(edge.toNodeId);
    if (!sourceId || !targetId || sourceId === targetId) continue;
    const pair = [sourceId, targetId].sort().join('|');
    if (seenPairs.has(pair)) continue; // validateState keeps one link per pair
    seenPairs.add(pair);
    links.push({
      id: linkIdForEdge(edge.id), sourceId, targetId,
      label: edge.label, createdAt: now,
    });
  }

  return { projectId, records, links, nodes, edges };
}

/* ------------------------------------------------------------------ */
/* Applying a built graph                                              */
/* ------------------------------------------------------------------ */

export interface ApplyResult {
  data: V4WorkspaceData;
  /** Record ids NOT overwritten because the user edited them by hand. */
  conflicts: string[];
  addedRecordIds: string[];
  updatedRecordIds: string[];
}

const sameContent = (a: KnowledgeRecord, b: KnowledgeRecord): boolean =>
  a.title === b.title && a.body === b.body && a.category === b.category
  && a.type === b.type && a.tags.join('\u001f') === b.tags.join('\u001f');

/**
 * Merge a built graph into workspace data, deduping by stable id.
 * Manually edited records are preserved verbatim and reported as conflicts.
 * Existing createdAt/status/progress/history/versions are never clobbered.
 */
export function applyGraph(data: V4WorkspaceData, built: BuiltGraph): ApplyResult {
  const wsId = data.workspace.id;
  for (const node of built.nodes) {
    if (node.workspaceId !== wsId) throw new Error('Graph belongs to a different workspace.');
  }
  const manuallyEdited = new Set(
    data.projects.flatMap((p) => p.manuallyEditedRecordIds),
  );
  const conflicts: string[] = [];
  const addedRecordIds: string[] = [];
  const updatedRecordIds: string[] = [];

  const records = [...data.state.records];
  const indexById = new Map(records.map((r, i) => [r.id, i]));
  for (const incoming of built.records) {
    const idx = indexById.get(incoming.id);
    if (idx === undefined) {
      indexById.set(incoming.id, records.length);
      records.push(incoming);
      addedRecordIds.push(incoming.id);
      continue;
    }
    const existing = records[idx];
    if (manuallyEdited.has(incoming.id) && !sameContent(existing, incoming)) {
      conflicts.push(incoming.id);
      continue;
    }
    if (sameContent(existing, incoming)
      && incoming.sourceRefs.every((s) => existing.sourceRefs.includes(s))) continue;
    const historyIds = new Set(existing.history.map((h) => h.id));
    records[idx] = {
      ...existing,
      title: incoming.title, body: incoming.body, category: incoming.category,
      type: incoming.type, tags: incoming.tags,
      objective: incoming.objective || existing.objective,
      startDate: existing.startDate || incoming.startDate,
      // Original description is provenance: only fill it when empty.
      originalDescription: existing.originalDescription || incoming.originalDescription,
      sourceRefs: [...new Set([...existing.sourceRefs, ...incoming.sourceRefs])],
      history: [...existing.history, ...incoming.history.filter((h) => !historyIds.has(h.id))],
      updatedAt: incoming.updatedAt,
    };
    updatedRecordIds.push(incoming.id);
  }

  const links = [...data.state.links];
  const linkIds = new Set(links.map((l) => l.id));
  const linkPairs = new Set(links.map((l) => [l.sourceId, l.targetId].sort().join('|')));
  for (const link of built.links) {
    const pair = [link.sourceId, link.targetId].sort().join('|');
    if (linkIds.has(link.id) || linkPairs.has(pair)) continue;
    linkIds.add(link.id); linkPairs.add(pair); links.push(link);
  }

  const nodes = [...data.nodes];
  const nodeIndex = new Map(nodes.map((n, i) => [n.id, i]));
  for (const node of built.nodes) {
    const idx = nodeIndex.get(node.id);
    if (idx === undefined) { nodeIndex.set(node.id, nodes.length); nodes.push(node); }
    else nodes[idx] = { ...node, x: nodes[idx].x, y: nodes[idx].y, z: nodes[idx].z };
  }

  const dismissed = new Set(data.dismissedEdgeKeys);
  const edges = [...data.edges];
  const edgeIndex = new Map(edges.map((e, i) => [e.id, i]));
  for (const edge of built.edges) {
    if (dismissed.has(edgeKeyFor(edge)) || dismissed.has(edge.id)) continue;
    const idx = edgeIndex.get(edge.id);
    if (idx === undefined) { edgeIndex.set(edge.id, edges.length); edges.push(edge); }
    else if (!edges[idx].dismissed) edges[idx] = { ...edge, dismissed: edges[idx].dismissed };
  }

  return {
    data: { ...data, state: { ...data.state, records, links }, nodes, edges },
    conflicts, addedRecordIds, updatedRecordIds,
  };
}

/** Remove one edge (and its V2 link mirror). Returns new data. */
export function removeEdge(data: V4WorkspaceData, edgeId: string): V4WorkspaceData {
  const linkId = linkIdForEdge(edgeId);
  return {
    ...data,
    edges: data.edges.filter((e) => e.id !== edgeId),
    state: { ...data.state, links: data.state.links.filter((l) => l.id !== linkId) },
  };
}

/**
 * Dismiss an edge by key (or by edge id): it stays in data flagged
 * `dismissed` and its key is remembered so cross-project detection and
 * re-imports never re-suggest it.
 */
export function dismissEdge(data: V4WorkspaceData, edgeKeyOrId: string): V4WorkspaceData {
  const byId = data.edges.find((e) => e.id === edgeKeyOrId);
  const key = byId ? edgeKeyFor(byId) : edgeKeyOrId;
  return {
    ...data,
    dismissedEdgeKeys: [...new Set([...data.dismissedEdgeKeys, key])],
    edges: data.edges.map((e) =>
      edgeKeyFor(e) === key ? { ...e, dismissed: true } : e),
  };
}

/* ------------------------------------------------------------------ */
/* Cross-project edges (local matching, no AI call)                    */
/* ------------------------------------------------------------------ */

const STOP_TAGS = new Set([
  'project', 'projects', 'system', 'data', 'using', 'used', 'app', 'tool',
  'the', 'and', 'for', 'with', 'ai', 'ml', 'iot', 'web', 'new', 'v1', 'v2',
]);
const meaningful = (tag: string): boolean =>
  tag.length >= 3 && !STOP_TAGS.has(tag);

function sharedCategory(a: KnowledgeRecord, b: KnowledgeRecord): string {
  const cats = [normalizeKey(a.category), normalizeKey(b.category)];
  if (cats.includes('component')) return 'shared-component';
  if (cats.some((c) => recordTypeForCategory(c) === 'technology')
    || a.type === 'technology' || b.type === 'technology') return 'shared-technology';
  return 'shared-concept';
}

/**
 * Find cross-project relationships involving ONE project (incremental: call
 * after each import). Local matching only — shared technology/concept/
 * component titles and tags. Confidence: exact title 0.95, tag==title 0.90,
 * 2+ shared tags 0.80, 1 shared tag 0.65, mere title-word overlap <0.6.
 * Only edges at/above 0.6 are returned; dismissed and already-present
 * edges are skipped.
 */
export function findCrossProjectEdges(
  data: V4WorkspaceData, projectId: string,
): GraphEdge[] {
  const wsId = data.workspace.id;
  const recordById = new Map(data.state.records.map((r) => [r.id, r]));
  const nodeByRecordProject = new Map(
    data.nodes.map((n) => [`${n.projectId}\u001f${n.recordId}`, n]),
  );
  const nodeFor = (projId: string, record: KnowledgeRecord): GraphNode =>
    nodeByRecordProject.get(`${projId}\u001f${record.id}`) ?? {
      id: nodeIdFor(wsId, projId, record.title, record.category || 'concept'),
      workspaceId: wsId, projectId: projId, recordId: record.id,
      category: record.category || 'concept', label: record.title,
    };

  const recordsOf = (projId: string): KnowledgeRecord[] => {
    const ids = new Set<string>([projId]);
    for (const n of data.nodes) if (n.projectId === projId) ids.add(n.recordId);
    return [...ids]
      .map((id) => recordById.get(id))
      .filter((r): r is KnowledgeRecord => !!r && !r.deletedAt);
  };

  const mine = recordsOf(projectId);
  if (!mine.length) return [];
  const otherProjectIds = [...new Set([
    ...data.projects.map((p) => p.id),
    ...data.nodes.map((n) => n.projectId),
  ])].filter((id) => id !== projectId);

  const dismissed = new Set(data.dismissedEdgeKeys);
  const existingIds = new Set(data.edges.map((e) => e.id));
  const out: GraphEdge[] = [];
  const seen = new Set<string>();

  for (const otherId of otherProjectIds) {
    for (const a of mine) {
      const aTags = new Set(a.tags.map(normalizeKey).filter(meaningful));
      for (const b of recordsOf(otherId)) {
        if (a.id === b.id) continue;
        const bTags = new Set(b.tags.map(normalizeKey).filter(meaningful));
        const sharedTags = [...aTags].filter((t) => bTags.has(t));
        const titleA = normalizeKey(a.title);
        const titleB = normalizeKey(b.title);

        let confidence = 0;
        let matched = '';
        if (titleA === titleB && meaningful(titleA)) {
          confidence = 0.95; matched = a.title;
        } else if (aTags.has(titleB) || bTags.has(titleA)) {
          confidence = 0.9; matched = aTags.has(titleB) ? b.title : a.title;
        } else if (sharedTags.length >= 2) {
          confidence = 0.8; matched = sharedTags.join(', ');
        } else if (sharedTags.length === 1) {
          confidence = 0.65; matched = sharedTags[0];
        } else {
          // Weak signal only: overlapping title words. Deliberately scored
          // below the 0.6 threshold so it never becomes an edge.
          const wordsA = new Set(titleA.split(/[^a-z0-9]+/).filter(meaningful));
          const wordsB = new Set(titleB.split(/[^a-z0-9]+/).filter(meaningful));
          const overlap = [...wordsA].filter((w) => wordsB.has(w)).length;
          const union = new Set([...wordsA, ...wordsB]).size;
          if (overlap && union) confidence = 0.4 + 0.2 * (overlap / union);
        }
        if (confidence < 0.6) continue;

        const category = sharedCategory(a, b);
        const fromNode = nodeFor(projectId, a);
        const toNode = nodeFor(otherId, b);
        const label = `Shares ${matched}`;
        const edge: GraphEdge = {
          id: edgeIdFor(fromNode.id, toNode.id, label),
          workspaceId: wsId, projectId,
          fromNodeId: fromNode.id, toNodeId: toNode.id, label, category,
          confidence,
          evidence: `“${a.title}” and “${b.title}” share ${matched} (${category.replace('shared-', '')}).`,
          crossProject: true,
        };
        if (seen.has(edge.id) || existingIds.has(edge.id)) continue;
        if (dismissed.has(edgeKeyFor(edge)) || dismissed.has(edge.id)) continue;
        seen.add(edge.id);
        out.push(edge);
      }
    }
  }
  return out.sort((x, y) => y.confidence - x.confidence || x.id.localeCompare(y.id));
}
