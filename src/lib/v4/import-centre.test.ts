import { describe, expect, it, vi } from 'vitest';
import type { ProjectAnalysis } from './analysis';
import { inspectDuplicate, runImport } from './importer';
import { deleteImportJob, deleteProject } from './projects';
import { emptyWorkspaceData, type V4WorkspaceData, type Workspace } from './types';

const ws: Workspace = { id: 'ws-ic', name: 'Test', createdAt: '2026-01-01T00:00:00.000Z' };
const fresh = (): V4WorkspaceData => emptyWorkspaceData(ws);
const DOC = '# My Projects\n\n## Alpha\nAlpha uses Python and ESP32 hardware.\n\n## Beta\nBeta is a React dashboard.\n';
const DOC2 = '# Other Project\n\n## Gamma\nGamma uses Python for data pipelines.\n';

const geminiAnalysis = (name = 'My Projects'): ProjectAnalysis => ({
  projectName: name, objective: 'Build things', description: 'From Gemini', status: 'in progress',
  records: [{
    title: 'Python', content: 'Language used', category: 'language',
    confidence: 0.9, entities: ['Python'], concepts: ['python'],
  }],
  relationships: [{
    fromTitle: name, toTitle: 'Python', label: 'uses', category: 'uses',
    confidence: 0.9, evidence: 'Document says Python',
  }],
});

const noAnalyse = async () => { throw new Error('must not be called'); };

describe('universal import: both modes', () => {
  it('imports offline with local analysis, never calling Gemini', async () => {
    const analyse = vi.fn(noAnalyse);
    const r = await runImport(fresh(), { fileName: 'my_projects.txt', text: DOC, mode: 'offline', analyse });
    expect(r.job.stage).toBe('completed');
    expect(r.projectId).toBeTruthy();
    expect(analyse).not.toHaveBeenCalled();
    expect(r.data.projects).toHaveLength(1);
    expect(r.data.nodes.length).toBeGreaterThan(1);
  });

  it('imports in Gemini mode via the Gemini adapter', async () => {
    const analyse = vi.fn(async () => ({ analysis: geminiAnalysis(), usage: { model: 'gemini-test', totalTokens: 10 } }));
    const r = await runImport(fresh(), { fileName: 'my_projects.txt', text: DOC, mode: 'gemini', analyse });
    expect(r.job.stage).toBe('completed');
    expect(r.job.mode).toBe('gemini');
    expect(analyse).toHaveBeenCalledTimes(1);
    expect(r.data.state.records.some((x) => x.title === 'Python')).toBe(true);
  });

  it('Gemini failure preserves file+job as pending, no silent offline switch', async () => {
    const analyse = vi.fn(async () => { throw Object.assign(new Error('Gemini rate limit reached.'), { code: 'rate_limited' }); });
    const r = await runImport(fresh(), { fileName: 'my_projects.txt', text: DOC, mode: 'gemini', analyse });
    expect(r.job.stage).toBe('pending');
    expect(r.job.error).toContain('rate limit');
    expect(r.data.sources).toHaveLength(1);
    expect(r.data.sources[0].text).toBe(DOC);
    expect(r.data.projects).toHaveLength(0); // not silently offline-imported
    // Retry with a working adapter resumes and completes.
    const retry = await runImport(r.data, {
      fileName: 'my_projects.txt', text: DOC, mode: 'gemini',
      analyse: async () => ({ analysis: geminiAnalysis(), usage: { model: 'gemini-test' } }),
    });
    expect(retry.job.stage).toBe('completed');
    expect(retry.data.projects).toHaveLength(1);
  });

  it('offline analysis failure is a useful failed state, source preserved', async () => {
    // Empty/whitespace-only content fails validation with a clear error.
    const r = await runImport(fresh(), { fileName: 'empty.txt', text: '   \n', mode: 'offline', analyse: noAnalyse });
    expect(r.job.stage).toBe('failed');
    expect(r.job.error).toContain('empty');
    expect(r.data.sources).toHaveLength(1);
  });

  it('offline cache is never served as Gemini analysis (separate import calls Gemini)', async () => {
    const first = await runImport(fresh(), { fileName: 'my_projects.txt', text: DOC, mode: 'offline', analyse: noAnalyse });
    const analyse = vi.fn(async () => ({ analysis: geminiAnalysis(), usage: { model: 'gemini-test' } }));
    const second = await runImport(first.data, {
      fileName: 'my_projects.txt', text: DOC, mode: 'gemini', analyse, duplicatePolicy: 'separate',
    });
    expect(analyse).toHaveBeenCalledTimes(1);
    expect(second.data.projects).toHaveLength(2);
  });
});

describe('duplicate management + same-file reimport bug', () => {
  it('identical active import asks: update vs separate, data unmutated', async () => {
    const first = await runImport(fresh(), { fileName: 'my_projects.txt', text: DOC, mode: 'offline', analyse: noAnalyse });
    const again = await runImport(first.data, { fileName: 'my_projects.txt', text: DOC, mode: 'offline', analyse: noAnalyse });
    expect(again.duplicate).toBe(true);
    expect(again.duplicateChoiceRequired).toBe(true);
    expect(again.existingProjectId).toBe(first.projectId);
    expect(again.data).toBe(first.data);
    const separate = await runImport(first.data, {
      fileName: 'my_projects.txt', text: DOC, mode: 'offline', analyse: noAnalyse, duplicatePolicy: 'separate',
    });
    expect(separate.data.projects).toHaveLength(2);
    expect(separate.projectId).not.toBe(first.projectId);
    const update = await runImport(first.data, {
      fileName: 'my_projects.txt', text: DOC, mode: 'offline', analyse: noAnalyse, duplicatePolicy: 'update',
    });
    expect(update.duplicate).toBe(true);
    expect(update.data.projects).toHaveLength(1);
  });

  it('import -> delete -> re-import same file creates a fresh project', async () => {
    const first = await runImport(fresh(), { fileName: 'my_projects.txt', text: DOC, mode: 'offline', analyse: noAnalyse });
    const deleted = deleteProject(first.data, first.projectId!);
    expect(deleted.data.projects).toHaveLength(0);
    expect(deleted.data.nodes).toHaveLength(0);
    expect(deleted.data.edges).toHaveLength(0);
    expect(deleted.data.cache).toHaveLength(0);
    expect((await inspectDuplicate(deleted.data, DOC)).previouslyDeleted).toBe(true);
    const second = await runImport(deleted.data, { fileName: 'my_projects.txt', text: DOC, mode: 'offline', analyse: noAnalyse });
    expect(second.duplicate).toBe(false);
    expect(second.job.stage).toBe('completed');
    expect(second.data.projects).toHaveLength(1);
    expect(second.projectId).not.toBe(first.projectId); // fresh record
    expect(second.data.state.records.some((r) => r.id === second.projectId && !r.deletedAt)).toBe(true);
  });

  it('legacy stale state (v4.0.1 deletion left completed job) still re-imports', async () => {
    const first = await runImport(fresh(), { fileName: 'my_projects.txt', text: DOC, mode: 'offline', analyse: noAnalyse });
    // Simulate the old deletion: meta/nodes gone, job+source+cache remain.
    const stale: V4WorkspaceData = {
      ...first.data, projects: [], nodes: [], edges: [],
      state: { ...first.data.state, records: first.data.state.records.map((r) => ({ ...r, deletedAt: new Date().toISOString() })), links: [] },
    };
    const second = await runImport(stale, { fileName: 'my_projects.txt', text: DOC, mode: 'gemini', analyse: async () => ({ analysis: geminiAnalysis(), usage: { model: 'gemini-test' } }) });
    expect(second.duplicate).toBe(false);
    expect(second.job.stage).toBe('completed');
    expect(second.data.projects).toHaveLength(1);
  });

  it('deleting one project leaves other projects untouched', async () => {
    const a = await runImport(fresh(), { fileName: 'my_projects.txt', text: DOC, mode: 'offline', analyse: noAnalyse });
    const b = await runImport(a.data, { fileName: 'other.txt', text: DOC2, mode: 'offline', analyse: noAnalyse });
    expect(b.data.projects).toHaveLength(2);
    const after = deleteProject(b.data, a.projectId!);
    expect(after.data.projects.map((p) => p.id)).toEqual([b.projectId]);
    expect(after.data.state.records.some((r) => r.id === b.projectId)).toBe(true);
    expect(after.data.nodes.every((n) => n.projectId === b.projectId)).toBe(true);
    expect(() => deleteProject(after.data, a.projectId!)).toThrow(/not found/);
  });

  it('history entry deletion clears source+cache so the file imports fresh', async () => {
    const first = await runImport(fresh(), { fileName: 'my_projects.txt', text: DOC, mode: 'offline', analyse: noAnalyse });
    const job = first.data.jobs[0];
    const after = deleteImportJob(deleteProject(first.data, first.projectId!).data, job.id);
    expect(after.jobs).toHaveLength(0);
    expect(after.sources).toHaveLength(0);
    const second = await runImport(after, { fileName: 'my_projects.txt', text: DOC, mode: 'offline', analyse: noAnalyse });
    expect(second.job.stage).toBe('completed');
    expect(second.data.projects).toHaveLength(1);
  });

  it('reanalyse forces a fresh analysis of the same content', async () => {
    const analyse = vi.fn(async () => ({ analysis: geminiAnalysis(), usage: { model: 'gemini-test' } }));
    const first = await runImport(fresh(), { fileName: 'my_projects.txt', text: DOC, mode: 'gemini', analyse });
    const again = await runImport(first.data, {
      fileName: 'my_projects.txt', text: DOC, mode: 'gemini', analyse,
      existingProjectId: first.projectId, forceReanalyse: true,
    });
    expect(analyse).toHaveBeenCalledTimes(2);
    expect(again.job.stage).toBe('completed');
    expect(again.data.projects).toHaveLength(1);
  });
});
