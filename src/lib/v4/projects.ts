/**
 * Project / import-history deletion with integrity.
 *
 * Pure functions returning a NEW workspace data object: the caller commits
 * it in one state transaction, so a failure (thrown error) leaves the
 * existing data untouched — never a false success.
 *
 * deleteProject removes: project metadata, its graph nodes, edges touching
 * those nodes, records owned only by this project, links touching removed
 * records, cached analyses for its source hashes, and dismissed-edge keys
 * referencing removed nodes. Import jobs and preserved sources are kept as
 * history (so re-import from history works) but their stale project
 * references are cleared, so identical content can always be imported
 * fresh afterwards. Records shared with another project are preserved.
 */
import type { V4WorkspaceData } from './types';

export interface DeleteProjectResult {
  data: V4WorkspaceData;
  removedRecordIds: string[];
  preservedSharedRecordIds: string[];
}

export function deleteProject(
  input: V4WorkspaceData, projectId: string,
): DeleteProjectResult {
  const meta = input.projects.find((p) => p.id === projectId);
  if (!meta) throw new Error('Project not found — nothing was deleted.');

  const ownNodes = input.nodes.filter((n) => n.projectId === projectId);
  const ownNodeIds = new Set(ownNodes.map((n) => n.id));
  const ownRecordIds = new Set<string>([projectId, ...ownNodes.map((n) => n.recordId)]);
  // Records that also belong to another project are shared entities: keep.
  const sharedRecordIds = new Set(
    input.nodes
      .filter((n) => n.projectId !== projectId && ownRecordIds.has(n.recordId))
      .map((n) => n.recordId),
  );
  // The central project record is never shared.
  sharedRecordIds.delete(projectId);
  const removedRecordIds = [...ownRecordIds].filter((id) => !sharedRecordIds.has(id));
  const removedSet = new Set(removedRecordIds);

  const sourceHashes = new Set<string>([
    meta.contentHash,
    ...input.sources.filter((s) => s.projectId === projectId).map((s) => s.contentHash),
    ...input.jobs.filter((j) => j.projectId === projectId).map((j) => j.contentHash),
  ]);

  const data: V4WorkspaceData = {
    ...input,
    projects: input.projects.filter((p) => p.id !== projectId),
    nodes: input.nodes.filter((n) => n.projectId !== projectId),
    edges: input.edges.filter(
      (e) => !ownNodeIds.has(e.fromNodeId) && !ownNodeIds.has(e.toNodeId),
    ),
    // History is preserved, stale project references cleared: re-importing
    // the same file afterwards is a fresh import, never a false duplicate.
    jobs: input.jobs.map((j) => (j.projectId === projectId
      ? { ...j, projectId: undefined } : j)),
    sources: input.sources.map((s) => (s.projectId === projectId
      ? { ...s, projectId: undefined } : s)),
    cache: input.cache.filter((c) => !sourceHashes.has(c.contentHash)),
    dismissedEdgeKeys: input.dismissedEdgeKeys.filter(
      (key) => ![...ownNodeIds].some((id) => key.includes(id)),
    ),
    state: {
      ...input.state,
      records: input.state.records.filter((r) => !removedSet.has(r.id)),
      links: input.state.links.filter(
        (l) => !removedSet.has(l.sourceId) && !removedSet.has(l.targetId),
      ),
      tasks: input.state.tasks.filter((t) => !removedSet.has(t.recordId)),
      milestones: input.state.milestones.filter((m) => !removedSet.has(m.recordId)),
    },
  };
  return { data, removedRecordIds, preservedSharedRecordIds: [...sharedRecordIds] };
}

/**
 * Delete one import-history entry. Its preserved source and cached
 * analysis are removed too, unless an active project or another job still
 * references them. Throws (leaving data untouched) when not found.
 */
export function deleteImportJob(
  input: V4WorkspaceData, jobId: string,
): V4WorkspaceData {
  const job = input.jobs.find((j) => j.id === jobId);
  if (!job) throw new Error('Import history entry not found — nothing was deleted.');
  const jobs = input.jobs.filter((j) => j.id !== jobId);
  const sourceStillUsed = jobs.some((j) => j.sourceDocId === job.sourceDocId)
    || input.projects.some((p) => p.sourceDocId === job.sourceDocId);
  const hashStillActive = input.projects.some((p) => p.contentHash === job.contentHash)
    || jobs.some((j) => j.contentHash === job.contentHash && j.stage === 'completed' && j.projectId);
  return {
    ...input,
    jobs,
    sources: sourceStillUsed
      ? input.sources
      : input.sources.filter((s) => s.id !== job.sourceDocId),
    cache: hashStillActive
      ? input.cache
      : input.cache.filter((c) => c.contentHash !== job.contentHash),
  };
}
