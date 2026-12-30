import { describe, expect, it } from 'vitest';
import { blankRecord, emptyState } from '../v2';
import type { ProjectAnalysis } from './analysis';
import {
  applyGraph, buildProjectGraph, dismissEdge, edgeIdFor, findCrossProjectEdges,
  nodeIdFor, projectIdFor, recordIdFor, removeEdge,
} from './graph';
import {
  diffSections, hashContent, runImport, splitSections, validateTxtFile,
} from './importer';
import { emptyWorkspaceData, validateWorkspaceData, type V4WorkspaceData, type Workspace } from './types';
import { backoffMs, recordUsage, shouldThrottle, usageSummary } from './usage';
import {
  createMemoryStorageAdapter, createWorkspace, getRecordScoped,
  loadRegistry, loadWorkspaceData, migrateLegacy, saveWorkspaceData,
  workspaceKey, REGISTRY_KEY,
} from './workspaces';

const ws: Workspace = { id: 'ws-test', name: 'Test', createdAt: '2026-01-01T00:00:00.000Z' };
const freshData = (): V4WorkspaceData => emptyWorkspaceData(ws);

const analysis = (over: Partial<ProjectAnalysis> = {}): ProjectAnalysis => ({
  projectName: 'Glacier Watch',
  objective: 'Predict glacier melt',
  description: 'ESP32 glacier monitor',
  records: [
    {
      title: 'ESP32', content: 'Microcontroller running the sensors',
      category: 'hardware', confidence: 0.95, entities: ['ESP32'], concepts: ['embedded'],
    },
    {
      title: 'Melt prediction', content: 'Degree-day model',
      category: 'concept', confidence: 0.8, entities: [], concepts: ['glacier', 'ESP32'],
    },
  ],
  relationships: [{
    fromTitle: 'Glacier Watch', toTitle: 'ESP32', label: 'uses',
    category: 'uses', confidence: 0.9, evidence: 'Document says ESP32 runs sensors',
  }],
  ...over,
});

const DOC = '# Glacier Watch\n\n## Hardware\nESP32 with DHT11 sensor.\n\n## Model\nDegree-day melt model.\n';

describe('graph build', () => {
  it('produces stable ids and dedupes on re-apply', () => {
    const data = freshData();
    const pid = projectIdFor(ws.id, 'Glacier Watch');
    const a = buildProjectGraph(data, pid, analysis(), 'src-1', { now: '2026-01-01T00:00:00.000Z' });
    const b = buildProjectGraph(data, pid, analysis(), 'src-1', { now: '2026-06-01T00:00:00.000Z' });
    expect(a.records.map((r) => r.id)).toEqual(b.records.map((r) => r.id));
    expect(a.nodes.map((n) => n.id)).toEqual(b.nodes.map((n) => n.id));
    expect(a.edges.map((e) => e.id)).toEqual(b.edges.map((e) => e.id));
    expect(nodeIdFor(ws.id, pid, 'ESP32', 'hardware'))
      .toBe(a.nodes.find((n) => n.label === 'ESP32')?.id);
    expect(edgeIdFor('n1', 'n2', 'uses')).toBe(edgeIdFor('n1', 'n2', 'uses'));

    const once = applyGraph(data, a);
    const twice = applyGraph(once.data, b);
    expect(twice.data.state.records).toHaveLength(once.data.state.records.length);
    expect(twice.data.nodes).toHaveLength(once.data.nodes.length);
    expect(twice.data.edges).toHaveLength(once.data.edges.length);
    expect(twice.data.state.links).toHaveLength(once.data.state.links.length);
    expect(twice.conflicts).toEqual([]);
  });

  it('maps categories to types while preserving the exact category', () => {
    const pid = projectIdFor(ws.id, 'Glacier Watch');
    const built = buildProjectGraph(freshData(), pid, analysis({
      records: [
        { title: 'Goal', content: 'x', category: 'objective', confidence: 1, entities: [], concepts: [] },
        { title: 'Ship v1', content: 'x', category: 'milestone', confidence: 1, entities: [], concepts: [] },
        { title: 'ESP32', content: 'x', category: 'hardware', confidence: 1, entities: [], concepts: [] },
      ],
      relationships: [],
    }), 'src-1');
    const byTitle = new Map(built.records.map((r) => [r.title, r]));
    expect(byTitle.get('Glacier Watch')?.type).toBe('project');
    expect(byTitle.get('Goal')).toMatchObject({ type: 'thought', category: 'objective' });
    expect(byTitle.get('Ship v1')).toMatchObject({ type: 'experiment', category: 'milestone' });
    expect(byTitle.get('ESP32')).toMatchObject({ type: 'technology', category: 'hardware' });
    // project->record contains edges cover records with no relationship
    expect(built.edges).toHaveLength(3);
    expect(built.records[1].sourceRefs).toEqual(['src-1']);
    expect(built.records[1].history[0].text).toContain('AI-extracted (confidence 1.00)');
  });

  it('preserves manually edited records and reports conflicts', () => {
    const pid = projectIdFor(ws.id, 'Glacier Watch');
    const first = applyGraph(freshData(),
      buildProjectGraph(freshData(), pid, analysis(), 'src-1')).data;
    const espId = recordIdFor(ws.id, pid, 'ESP32', 'hardware');
    const edited: V4WorkspaceData = {
      ...first,
      projects: [{
        id: pid, workspaceId: ws.id, name: 'Glacier Watch', sourceDocId: 'src-1',
        contentHash: 'h1', createdAt: ws.createdAt, updatedAt: ws.createdAt,
        version: 1, manuallyEditedRecordIds: [espId],
      }],
      state: {
        ...first.state,
        records: first.state.records.map((r) =>
          r.id === espId ? { ...r, body: 'My own notes' } : r),
      },
    };
    const revised = analysis({
      records: [{
        title: 'ESP32', content: 'Rewritten by AI', category: 'hardware',
        confidence: 0.9, entities: ['ESP32'], concepts: [],
      }],
      relationships: [],
    });
    const result = applyGraph(edited, buildProjectGraph(edited, pid, revised, 'src-2'));
    expect(result.conflicts).toEqual([espId]);
    expect(result.data.state.records.find((r) => r.id === espId)?.body).toBe('My own notes');
  });

  it('removeEdge and dismissEdge behave', () => {
    const pid = projectIdFor(ws.id, 'Glacier Watch');
    const data = applyGraph(freshData(),
      buildProjectGraph(freshData(), pid, analysis(), 'src-1')).data;
    const edge = data.edges[0];
    const removed = removeEdge(data, edge.id);
    expect(removed.edges.some((e) => e.id === edge.id)).toBe(false);
    const dismissed = dismissEdge(data, edge.id);
    expect(dismissed.edges.find((e) => e.id === edge.id)?.dismissed).toBe(true);
    expect(dismissed.dismissedEdgeKeys).toHaveLength(1);
  });
});

describe('cross-project edges', () => {
  const twoProjects = (): { data: V4WorkspaceData; pidA: string; pidB: string } => {
    let data = freshData();
    const pidA = projectIdFor(ws.id, 'Glacier Watch');
    data = applyGraph(data, buildProjectGraph(data, pidA, analysis(), 'src-a')).data;
    const pidB = projectIdFor(ws.id, 'Gesture Mouse');
    data = applyGraph(data, buildProjectGraph(data, pidB, analysis({
      projectName: 'Gesture Mouse',
      records: [{
        title: 'ESP32', content: 'BLE HID bridge', category: 'hardware',
        confidence: 0.9, entities: ['ESP32'], concepts: ['bluetooth'],
      }],
      relationships: [],
    }), 'src-b')).data;
    data = {
      ...data,
      projects: [pidA, pidB].map((id) => ({
        id, workspaceId: ws.id, name: id, sourceDocId: 'src', contentHash: id,
        createdAt: ws.createdAt, updatedAt: ws.createdAt, version: 1,
        manuallyEditedRecordIds: [],
      })),
    };
    return { data, pidA, pidB };
  };

  it('finds a shared-technology edge above threshold, incrementally', () => {
    const { data, pidB } = twoProjects();
    const edges = findCrossProjectEdges(data, pidB);
    const shared = edges.find((e) => e.category === 'shared-technology');
    expect(shared).toBeDefined();
    expect(shared?.confidence).toBeGreaterThanOrEqual(0.6);
    expect(shared?.crossProject).toBe(true);
    // Already-present edges are not re-suggested.
    const withEdges = { ...data, edges: [...data.edges, ...edges] };
    expect(findCrossProjectEdges(withEdges, pidB)).toEqual([]);
  });

  it('dismissed cross-project edges are never re-suggested', () => {
    const { data, pidB } = twoProjects();
    const [edge] = findCrossProjectEdges(data, pidB);
    const dismissed = dismissEdge(data, edge.id);
    expect(findCrossProjectEdges(dismissed, pidB)
      .some((e) => e.id === edge.id)).toBe(false);
  });

  it('weak title-word overlap stays below the 0.6 threshold', () => {
    let data = freshData();
    const pidA = projectIdFor(ws.id, 'Alpha');
    data = applyGraph(data, buildProjectGraph(data, pidA, analysis({
      projectName: 'Alpha',
      records: [{
        title: 'Sensor dashboard overview', content: 'x', category: 'concept',
        confidence: 0.5, entities: [], concepts: [],
      }],
      relationships: [],
    }), 'src-a')).data;
    const pidB = projectIdFor(ws.id, 'Beta');
    data = applyGraph(data, buildProjectGraph(data, pidB, analysis({
      projectName: 'Beta',
      records: [{
        title: 'Sensor calibration notes', content: 'x', category: 'concept',
        confidence: 0.5, entities: [], concepts: [],
      }],
      relationships: [],
    }), 'src-b')).data;
    expect(findCrossProjectEdges(data, pidB)).toEqual([]);
  });
});

describe('importer', () => {
  it('imports, then a duplicate import makes no second analyse call', async () => {
    let calls = 0;
    const analyse = async () => {
      calls += 1;
      return { analysis: analysis(), usage: { model: 'gemini-test', totalTokens: 42 } };
    };
    const first = await runImport(freshData(), {
      fileName: 'glacier.txt', text: DOC, mode: 'gemini', analyse,
    });
    expect(first.duplicate).toBe(false);
    expect(first.job.stage).toBe('completed');
    expect(first.job.history.map((h) => h.stage)).toEqual([
      'uploaded', 'validated', 'extracted', 'analysing', 'structured',
      'validated-data', 'memories-saved', 'relationships-saved',
      'universe-updated', 'completed',
    ]);
    expect(first.data.state.records.length).toBeGreaterThan(1);
    expect(first.data.sources).toHaveLength(1);
    expect(first.data.usage[0].totalTokens).toBe(42);

    const second = await runImport(first.data, {
      fileName: 'glacier.txt', text: DOC, mode: 'gemini', analyse,
    });
    expect(second.duplicate).toBe(true);
    expect(calls).toBe(1);
    expect(second.data.state.records).toHaveLength(first.data.state.records.length);
    expect(second.data.nodes).toHaveLength(first.data.nodes.length);
    expect(second.data.edges).toHaveLength(first.data.edges.length);
    expect(second.data.jobs).toHaveLength(first.data.jobs.length);
  });

  it('cache hit avoids the analyse call entirely', async () => {
    const hash = await hashContent(DOC);
    const seeded: V4WorkspaceData = {
      ...freshData(),
      cache: [{ contentHash: hash, analysis: analysis(), at: ws.createdAt }],
    };
    let calls = 0;
    const result = await runImport(seeded, {
      fileName: 'glacier.txt', text: DOC, mode: 'gemini',
      analyse: async () => { calls += 1; return { analysis: analysis() }; },
    });
    expect(calls).toBe(0);
    expect(result.job.stage).toBe('completed');
  });

  it('gemini failure preserves the source as pending, resume succeeds', async () => {
    let calls = 0;
    const analyse = async () => {
      calls += 1;
      if (calls === 1) {
        throw Object.assign(new Error('rate limited'), { status: 429 });
      }
      return { analysis: analysis() };
    };
    const failed = await runImport(freshData(), {
      fileName: 'glacier.txt', text: DOC, mode: 'gemini', analyse,
    });
    expect(failed.job.stage).toBe('pending');
    expect(failed.data.sources).toHaveLength(1);
    expect(failed.data.sources[0].text).toBe(DOC);
    expect(failed.data.state.records).toHaveLength(0);
    expect(failed.data.usage.at(-1)).toMatchObject({ ok: false, code: '429' });

    const resumed = await runImport(failed.data, {
      fileName: 'glacier.txt', text: DOC, mode: 'gemini', analyse,
    });
    expect(resumed.job.stage).toBe('completed');
    expect(resumed.job.id).toBe(failed.job.id);
    expect(resumed.job.attempts).toBe(2);
    expect(resumed.data.state.records.length).toBeGreaterThan(1);
    expect(resumed.data.sources).toHaveLength(1);
  });

  it('cancellation preserves the source and saves no memories', async () => {
    const controller = new AbortController();
    let calls = 0;
    const result = await runImport(freshData(), {
      fileName: 'glacier.txt', text: DOC, mode: 'gemini',
      signal: controller.signal,
      analyse: async () => {
        calls += 1;
        controller.abort();
        return { analysis: analysis() };
      },
    });
    expect(calls).toBe(1);
    expect(result.job.stage).toBe('cancelled');
    expect(result.data.sources).toHaveLength(1);
    expect(result.data.state.records).toHaveLength(0);
  });

  it('revised version analyses only changed sections and keeps manual edits', async () => {
    const v1 = '# Glacier Watch\n\n## Hardware\nESP32 with DHT11.\n\n## Model\nDegree-day v1.\n';
    const v2 = '# Glacier Watch\n\n## Hardware\nESP32 with DHT11.\n\n## Model\nDegree-day v2 with radiation.\n';
    const first = await runImport(freshData(), {
      fileName: 'glacier.txt', text: v1, mode: 'gemini',
      analyse: async () => ({
        analysis: analysis({
          records: [
            { title: 'Hardware', content: 'ESP32 with DHT11', category: 'hardware', confidence: 0.9, entities: [], concepts: [] },
            { title: 'Model', content: 'Degree-day v1', category: 'concept', confidence: 0.9, entities: [], concepts: [] },
          ],
          relationships: [],
        }),
      }),
    });
    const projectId = first.projectId as string;
    const modelId = recordIdFor(ws.id, projectId, 'Model', 'concept');
    const hardwareId = recordIdFor(ws.id, projectId, 'Hardware', 'hardware');
    // User hand-edits the Model memory before importing v2.
    const edited: V4WorkspaceData = {
      ...first.data,
      projects: first.data.projects.map((p) => ({
        ...p, manuallyEditedRecordIds: [modelId],
      })),
      state: {
        ...first.data.state,
        records: first.data.state.records.map((r) =>
          r.id === modelId ? { ...r, body: 'My hand-written model notes' } : r),
      },
    };

    let analysedText = '';
    const second = await runImport(edited, {
      fileName: 'glacier.txt', text: v2, mode: 'gemini',
      existingProjectId: projectId,
      analyse: async (text) => {
        analysedText = text;
        return {
          analysis: analysis({
            records: [{
              title: 'Model', content: 'Degree-day v2', category: 'concept',
              confidence: 0.9, entities: [], concepts: [],
            }],
            relationships: [],
          }),
        };
      },
    });
    expect(analysedText).toContain('Degree-day v2 with radiation');
    expect(analysedText).not.toContain('ESP32 with DHT11');
    expect(second.job.stage).toBe('completed');
    expect(second.conflicts).toEqual([modelId]);
    expect(second.data.state.records.find((r) => r.id === modelId)?.body)
      .toBe('My hand-written model notes');
    expect(second.data.state.records.find((r) => r.id === hardwareId)?.body)
      .toBe('ESP32 with DHT11');
    expect(second.data.projects[0].version).toBe(2);
    expect(second.data.sources).toHaveLength(2);
  });

  it('offline mode completes without calling analyse', async () => {
    let calls = 0;
    const result = await runImport(freshData(), {
      fileName: 'glacier.txt', text: DOC, mode: 'offline',
      analyse: async () => { calls += 1; return { analysis: analysis() }; },
    });
    expect(calls).toBe(0);
    expect(result.job.stage).toBe('completed');
    expect(result.data.state.records.length).toBeGreaterThan(0);
  });

  it('invalid file fails the job but preserves the upload', async () => {
    const result = await runImport(freshData(), {
      fileName: 'glacier.md', text: DOC, mode: 'gemini',
      analyse: async () => ({ analysis: analysis() }),
    });
    expect(result.job.stage).toBe('failed');
    expect(result.data.sources).toHaveLength(1);
  });
});

describe('sections + txt validation', () => {
  it('splitSections and diffSections classify added/changed/unchanged/removed', () => {
    const sections = splitSections(DOC);
    expect(sections.map((s) => s.heading)).toEqual(['Glacier Watch', 'Hardware', 'Model']);
    const diff = diffSections(DOC,
      '# Glacier Watch\n\n## Hardware\nESP32 with DHT22.\n\n## Results\nMelt rose.\n');
    expect(diff.unchanged.map((s) => s.heading)).toEqual(['Glacier Watch']);
    expect(diff.changed.map((c) => c.heading)).toEqual(['Hardware']);
    expect(diff.added.map((s) => s.heading)).toEqual(['Results']);
    expect(diff.removed.map((s) => s.heading)).toEqual(['Model']);
  });

  it('validateTxtFile rejects wrong type, oversize, empty and NUL', () => {
    expect(validateTxtFile({ name: 'a.txt', size: 3, type: 'text/plain' }, 'abc').ok).toBe(true);
    expect(validateTxtFile({ name: 'a.md', size: 3 }, 'abc').ok).toBe(false);
    expect(validateTxtFile({ name: 'a.txt', size: 3 * 1024 * 1024 }, 'abc').ok).toBe(false);
    expect(validateTxtFile({ name: 'a.txt', size: 0 }, '   ').ok).toBe(false);
    expect(validateTxtFile({ name: 'a.txt', size: 3 }, 'a\u0000b').ok).toBe(false);
    expect(validateTxtFile({ name: 'a.txt', size: 3, type: 'image/png' }, 'abc').ok).toBe(false);
  });
});

describe('workspaces', () => {
  it('isolates workspaces: separate keys, tampered id yields null', async () => {
    const adapter = createMemoryStorageAdapter();
    const a = await createWorkspace('Alpha', adapter);
    const b = await createWorkspace('Beta', adapter);
    const record = blankRecord({ id: 'rec-secret', title: 'Alpha only' });
    await saveWorkspaceData({
      ...a.data, state: { ...emptyState(), records: [record] },
    }, adapter);

    const loadedA = await loadWorkspaceData(a.workspace.id, adapter);
    const loadedB = await loadWorkspaceData(b.workspace.id, adapter);
    expect(loadedA?.state.records.map((r) => r.id)).toEqual(['rec-secret']);
    expect(loadedB?.state.records).toEqual([]);
    expect(getRecordScoped(loadedA as V4WorkspaceData, a.workspace.id, 'rec-secret')?.title)
      .toBe('Alpha only');
    // Tampered scope: asking for A's record as if inside B.
    expect(getRecordScoped(loadedA as V4WorkspaceData, b.workspace.id, 'rec-secret')).toBeNull();
    expect(await loadWorkspaceData('ws-does-not-exist', adapter)).toBeNull();

    const keys = await adapter.keys();
    expect(keys).toContain(REGISTRY_KEY);
    expect(keys).toContain(workspaceKey(a.workspace.id));
    expect(keys).toContain(workspaceKey(b.workspace.id));
    expect(workspaceKey(a.workspace.id)).not.toBe(workspaceKey(b.workspace.id));
  });

  it('validateWorkspaceData drops foreign-workspace rows', () => {
    const data = freshData();
    const polluted = {
      ...data,
      projects: [{
        id: 'proj-x', workspaceId: 'ws-other', name: 'Foreign', sourceDocId: 's',
        contentHash: 'h', createdAt: ws.createdAt, updatedAt: ws.createdAt,
        version: 1, manuallyEditedRecordIds: [],
      }],
    };
    expect(validateWorkspaceData(polluted)?.projects).toEqual([]);
    expect(validateWorkspaceData(null)).toBeNull();
    expect(validateWorkspaceData({ workspace: ws, state: { nope: true } })).toBeNull();
  });

  it('migrates legacy V2 data intact into a private MUSA workspace', async () => {
    const legacy = {
      ...emptyState(),
      records: [blankRecord({ id: 'seed-1', title: 'Sample', sample: true }),
        blankRecord({ id: 'mine-1', title: 'My project' })],
    };
    const adapter = createMemoryStorageAdapter({
      'imsa.state.v2': JSON.stringify(legacy),
    });
    const result = await migrateLegacy(adapter);
    expect(result.migrated).toBe(true);
    expect(result.workspace).toMatchObject({ name: 'MUSA', private: true });
    expect(result.data.state.records.map((r) => r.id)).toEqual(['seed-1', 'mine-1']);
    const registry = await loadRegistry(adapter);
    expect(registry?.activeId).toBe(result.workspace.id);
    // Second run: registry exists, no re-migration.
    const again = await migrateLegacy(adapter);
    expect(again.migrated).toBe(false);
    expect(again.data.state.records).toHaveLength(2);
  });

  it('migrates legacy V1 thoughts too', async () => {
    const adapter = createMemoryStorageAdapter({
      'imsa.universe.v1': JSON.stringify({
        thoughts: [{
          id: 't1', title: 'Old idea', body: 'from v1', kind: 'idea',
          tags: [], intensity: 3,
          createdAt: ws.createdAt, updatedAt: ws.createdAt,
        }],
        links: [],
      }),
    });
    const result = await migrateLegacy(adapter);
    expect(result.migrated).toBe(true);
    expect(result.data.state.records[0].title).toBe('Old idea');
  });

  it('fresh install gets one empty My Universe workspace, no seed', async () => {
    const adapter = createMemoryStorageAdapter();
    const result = await migrateLegacy(adapter);
    expect(result.migrated).toBe(false);
    expect(result.workspace.name).toBe('My Universe');
    expect(result.data.state.records).toEqual([]);
    expect(result.registry.workspaces).toHaveLength(1);
  });
});

describe('usage', () => {
  it('summarises totals, today, by-kind and last error', () => {
    let data = freshData();
    data = recordUsage(data, {
      kind: 'analyse', ok: true, at: '2026-01-02T10:00:00.000Z',
      promptTokens: 100, outputTokens: 50,
    });
    data = recordUsage(data, {
      kind: 'ask', ok: false, code: '500', at: '2026-01-02T11:00:00.000Z',
      totalTokens: 10,
    });
    data = recordUsage(data, {
      kind: 'analyse', ok: true, at: '2026-01-01T10:00:00.000Z', totalTokens: 5,
    });
    const summary = usageSummary(data, new Date('2026-01-02T12:00:00.000Z'));
    expect(summary.totalRequests).toBe(3);
    expect(summary.todayRequests).toBe(2);
    expect(summary.totalTokens).toBe(165);
    expect(summary.todayTokens).toBe(160);
    expect(summary.byKind.analyse).toEqual({ requests: 2, tokens: 155 });
    expect(summary.byKind.ask).toEqual({ requests: 1, tokens: 10 });
    expect(summary.lastError).toMatchObject({ code: '500', kind: 'ask' });
  });

  it('throttles after the hourly analyse budget and during 429 backoff', () => {
    const now = new Date('2026-01-02T12:00:00.000Z');
    let data = freshData();
    for (let i = 0; i < 16; i += 1) {
      data = recordUsage(data, {
        kind: 'analyse', ok: true, model: 'gemini-test',
        at: new Date(now.getTime() - i * 60_000).toISOString(),
      });
    }
    expect(shouldThrottle(data, now)).toBe(true);

    const limited = recordUsage(freshData(), {
      kind: 'analyse', ok: false, code: '429', model: 'gemini-test',
      at: new Date(now.getTime() - 100).toISOString(),
    });
    expect(shouldThrottle(limited, now)).toBe(true);
    expect(shouldThrottle(limited, new Date(now.getTime() + 120_000))).toBe(false);
    expect(shouldThrottle(freshData(), now)).toBe(false);
  });

  it('backoff grows exponentially and caps at 60s', () => {
    expect(backoffMs(0)).toBe(0);
    expect(backoffMs(1)).toBe(1000);
    expect(backoffMs(2)).toBe(2000);
    expect(backoffMs(3)).toBe(4000);
    expect(backoffMs(30)).toBe(60_000);
  });
});
