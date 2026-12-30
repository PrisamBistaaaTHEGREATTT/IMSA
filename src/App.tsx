import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Atom, Brain, Crosshair, FolderKanban, Inbox, List, Minus, Orbit, Plus, RotateCcw, Search, Settings, SlidersHorizontal, Sparkles, Upload, Vault, X } from 'lucide-react';
import { newId } from './types';
import { clusterByThought, computeClusters, similarThoughts } from './lib/keywords';
import { computeLayout } from './lib/layout';
import { findCollisionPairs, generateCollision } from './lib/collision';
import {
  RECORD_META, STATUS_LABEL, blankRecord, emptyState, exportBackup, importBackup,
  searchRecords, transitionStatus, type ImsaState, type KnowledgeRecord, type LifecycleStatus, type RecordType,
} from './lib/v2';
import type { ImportJob, V4WorkspaceData, WorkspaceRegistry } from './lib/v4/types';
import { emptyWorkspaceData } from './lib/v4/types';
import {
  createWorkspace, deleteWorkspace, loadWorkspaceData, migrateLegacy,
  saveWorkspaceData, setActiveWorkspace,
} from './lib/v4/workspaces';
import { runImport, type DuplicatePolicy } from './lib/v4/importer';
import { deleteImportJob, deleteProject } from './lib/v4/projects';
import { shouldThrottle } from './lib/v4/usage';
import { validateAnalysis } from './lib/v4/analysis';
import { analysisEngineLabel, loadMode, saveMode, type AppMode } from './lib/mode';
import { dismissEdge, removeEdge } from './lib/v4/graph';
import { DuplicatePrompt, EmptyUniverse, Explainer, ImportCentre, ImportModal, ProjectsView, WorkspaceSettings, type PendingFile } from './components/V4';
import { recordToThought } from './lib/adapter';
import { UniverseScene } from './three/UniverseScene';
import { DetailPanel } from './components/DetailPanel';
import { CollisionPanel } from './components/CollisionPanel';
import { ListPanel } from './components/ListPanel';
import { IconButton } from './components/ui';
import {
  ImportsSection, LabSection, Overview, ProjectsSection, QuickCapture,
  RecordDetail, RecordForm, SettingsSection, TrackerSection, VaultSection,
  active, download, type Api, type SectionId,
} from './components/Sections';
import { AssistantView, ConnectionsView, SearchView } from './components/Views';
import {
  DESTINATIONS, MEMORY_VIEWS, destinationForSection, memoryViewForSection,
  type Destination, type MemoryView,
} from './lib/nav';

const NAV_ICONS: Record<Destination, React.ReactNode> = {
  universe: <Orbit size={19} />, import: <Inbox size={19} />, projects: <FolderKanban size={19} />, search: <Search size={19} />,
  memories: <Vault size={19} />, assistant: <Brain size={19} />, settings: <Settings size={19} />,
  connections: <FolderKanban size={19} />, dashboard: <FolderKanban size={19} />,
};

interface Toast { id: number; message: string; tone: 'info' | 'success' | 'error' }

export default function App() {
  // One reliable app-level mode state. Mode selects the analysis engine
  // (offline local vs Gemini API) and the Assistant engine — import is
  // available and functional in BOTH modes.
  const [mode, setModeState] = useState<AppMode>(() => loadMode());
  const [data, setData] = useState<V4WorkspaceData | null>(null);
  const [registry, setRegistry] = useState<WorkspaceRegistry | null>(null);
  const state: ImsaState | null = data?.state ?? null;
  const [importFiles, setImportFiles] = useState<PendingFile[] | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importStage, setImportStage] = useState('');
  const [explainerOpen, setExplainerOpen] = useState(false);
  const importAbort = useRef<AbortController | null>(null);
  const selectSpatialRef = useRef<(id: string, focus?: boolean) => void>(() => undefined);
  const revisedTarget = useRef<string | undefined>(undefined);
  const [duplicatePrompt, setDuplicatePrompt] = useState<{
    file: PendingFile; existingProjectName: string;
    resolve: (policy: DuplicatePolicy | null) => void;
  } | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [destination, setDestination] = useState<Destination>('universe');
  const [memoryView, setMemoryView] = useState<MemoryView>('vault');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [formRecord, setFormRecord] = useState<KnowledgeRecord | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [pendingComplete, setPendingComplete] = useState<KnowledgeRecord | null>(null);
  const [panel, setPanel] = useState<'detail' | 'collision' | 'list' | null>(null);
  const [typeFilter, setTypeFilter] = useState<'all' | RecordType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | LifecycleStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [connectSourceId, setConnectSourceId] = useState<string | null>(null);
  const [connectLabel, setConnectLabel] = useState('');
  const [clusterFocusId, setClusterFocusId] = useState<string | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [collisionIndex, setCollisionIndex] = useState(0);
  const [collisionRound, setCollisionRound] = useState(0);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<UniverseScene | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const dirtyRef = useRef(false);
  const toastTimer = useRef<number | undefined>(undefined);

  const showToast = useCallback((message: string, tone: Toast['tone'] = 'success') => {
    window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), message, tone });
    toastTimer.current = window.setTimeout(() => setToast(null), 4600);
  }, []);

  const setMode = useCallback((next: AppMode) => {
    // Switching modes never disables import; an in-flight import keeps the
    // engine it started with, new imports use the newly selected engine.
    setModeState(next);
    saveMode(next);
  }, []);

  useEffect(() => {
    let alive = true;
    migrateLegacy().then((result) => {
      if (!alive) return;
      setRegistry(result.registry);
      setData(result.data);
      if (result.migrated) showToast(`Your existing universe was migrated intact into your private “${result.workspace.name}” workspace.`, 'info');
    }).catch((e) => {
      if (!alive) return;
      const ws = { id: 'ws-local', name: 'My Universe', createdAt: new Date().toISOString() };
      setRegistry({ workspaces: [ws], activeId: ws.id });
      setData(emptyWorkspaceData(ws));
      setBanner(`Local persistence could not be opened (${e instanceof Error ? e.message : 'unknown'}). IMSA started with an empty universe; export backups to keep work.`);
    });
    return () => { alive = false; };
  }, [showToast]);

  const commitData = useCallback((next: V4WorkspaceData) => { dirtyRef.current = true; setData(next); }, []);
  const commit = useCallback((next: ImsaState) => {
    dirtyRef.current = true;
    setData((d) => (d ? { ...d, state: next } : d));
  }, []);
  useEffect(() => {
    if (!data || !dirtyRef.current) return;
    const t = window.setTimeout(() => {
      saveWorkspaceData(data).catch((e) => setBanner(
        `Changes could not be saved locally (${e instanceof Error ? e.message : 'unknown'}). Export a backup from Settings.`));
    }, 250);
    return () => window.clearTimeout(t);
  }, [data]);

  /** Gemini analysis adapter: POST /api/analyse (server-side key).
   *  Errors are clear and coded; throwing preserves the import for retry.
   *  There is deliberately NO silent fallback to offline analysis. */
  const analyseRemote = useCallback(async (text: string, fileName: string) => {
    let res: Response;
    try {
      res = await fetch('/api/analyse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, fileName }),
        signal: AbortSignal.timeout(45_000),
      });
    } catch (e) {
      const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
      throw Object.assign(new Error(timedOut
        ? 'Gemini analysis timed out. Retry is available; your file is preserved.'
        : 'Network failure reaching Gemini analysis. Retry is available; your file is preserved.'),
      { code: timedOut ? 'timeout' : 'network' });
    }
    const body = await res.json().catch(() => ({})) as {
      analysis?: unknown; model?: string;
      usage?: { promptTokens?: number | null; outputTokens?: number | null; totalTokens?: number | null } | null;
      error?: string; code?: string;
    };
    if (!res.ok || !body.analysis) {
      throw Object.assign(
        new Error(body.error ?? `Gemini analysis failed (${res.status}). Retry is available; your file is preserved.`),
        { code: body.code ?? String(res.status) });
    }
    const analysis = validateAnalysis(body.analysis);
    if (!analysis) {
      throw Object.assign(new Error(
        'Gemini returned analysis that did not match the expected schema. Retry is available; your file is preserved.'),
      { code: 'invalid_analysis' });
    }
    return {
      analysis,
      usage: {
        model: body.model,
        promptTokens: body.usage?.promptTokens ?? undefined,
        outputTokens: body.usage?.outputTokens ?? undefined,
        totalTokens: body.usage?.totalTokens ?? undefined,
      },
    };
  }, []);

  /** One shared import pipeline for both modes. The mode captured at start
   *  selects the analysis engine; importing itself is never gated. */
  const startImport = useCallback(async (
    files: PendingFile[], existingProjectId?: string,
    opts: { forceReanalyse?: boolean; navigate?: boolean } = {},
  ) => {
    if (!data || importBusy) return;
    const engine = mode;
    const controller = new AbortController();
    importAbort.current = controller;
    setImportBusy(true);
    let current = data;
    let lastProjectId: string | undefined;
    try {
      for (const f of files) {
        let policy: DuplicatePolicy = 'ask';
        // Loop only for the duplicate-choice prompt (update / separate).
        for (;;) {
          setImportStage(`Uploading ${f.name}…`);
          const throttled = engine === 'gemini' && shouldThrottle(current);
          const result = await runImport(current, {
            fileName: f.name, text: f.text, mode: engine,
            duplicatePolicy: policy,
            forceReanalyse: opts.forceReanalyse,
            analyse: throttled
              ? async () => {
                  throw Object.assign(new Error(
                    'Gemini usage is throttled to protect your free-tier quota. Your file is preserved — retry from Import Centre history shortly.'),
                  { code: 'rate_limited' });
                }
              : analyseRemote,
            signal: controller.signal, existingProjectId,
            onStage: (stage) => setImportStage(stage === 'analysing'
              ? `${f.name}: ${analysisEngineLabel(engine).toLowerCase()}…`
              : `${f.name}: ${stage.replace(/-/g, ' ')}…`),
          });
          if (result.duplicateChoiceRequired) {
            const choice = await new Promise<DuplicatePolicy | null>((resolve) => {
              setDuplicatePrompt({
                file: f,
                existingProjectName: result.existingProjectName ?? 'existing project',
                resolve,
              });
            });
            setDuplicatePrompt(null);
            if (!choice) {
              showToast(`Import of “${f.name}” cancelled — “${result.existingProjectName}” unchanged.`, 'info');
              break;
            }
            policy = choice;
            continue;
          }
          current = result.data;
          commitData(current);
          lastProjectId = result.projectId ?? lastProjectId;
          if (result.duplicate) showToast(`“${f.name}” is unchanged — duplicate detected, cached analysis reused, no new analysis call.`, 'info');
          else if (result.job.stage === 'completed') showToast(`Imported “${f.name}” into your universe (${engine === 'gemini' ? 'Gemini' : 'offline'} analysis).`);
          else if (result.job.stage === 'pending') showToast(`“${f.name}” preserved — Gemini analysis unavailable. Retry from Import Centre history.`, 'error');
          else if (result.job.stage === 'cancelled') showToast(`Import of “${f.name}” cancelled. The document is preserved.`, 'info');
          else if (result.job.stage === 'failed') showToast(result.job.error ?? `Import of “${f.name}” failed. Retry is available in Import Centre.`, 'error');
          if (result.conflicts.length) showToast(`Kept your manual edits; conflicts flagged: ${result.conflicts.join(', ')}`, 'info');
          break;
        }
      }
      setImportFiles(null);
      if (lastProjectId && opts.navigate !== false) {
        setDestination('universe');
        window.setTimeout(() => selectSpatialRef.current(lastProjectId!, true), 120);
      }
    } catch (e) {
      showToast(`Import failed: ${e instanceof Error ? e.message : 'unknown error.'} Your files are preserved in Import Centre history.`, 'error');
    } finally {
      setImportBusy(false); setImportStage(''); importAbort.current = null; revisedTarget.current = undefined;
    }
  }, [mode, data, importBusy, commitData, showToast, analyseRemote]);

  const queueFiles = useCallback(async (list: FileList | File[], existingProjectId?: string) => {
    const files = [...list];
    const txt = files.filter((f) => f.name.toLowerCase().endsWith('.txt'));
    if (txt.length < files.length) showToast('Only .txt project files are imported here; other formats live in Memories → Imports.', 'info');
    if (!txt.length) return;
    const pending: PendingFile[] = [];
    for (const f of txt) pending.push({ name: f.name, size: f.size, text: await f.text() });
    revisedTarget.current = existingProjectId;
    setImportFiles(pending);
  }, [showToast]);

  const deleteProjectById = useCallback((id: string) => {
    if (!data) return;
    try {
      const result = deleteProject(data, id);
      commitData(result.data);
      if (selectedId && result.removedRecordIds.includes(selectedId)) {
        setSelectedId(null); setPanel(null);
      }
      showToast('Project deleted. Import history keeps the source — the same file can be imported fresh any time.', 'info');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Deletion failed; the project was preserved.', 'error');
    }
  }, [data, commitData, selectedId, showToast]);

  const resumeJob = useCallback((job: ImportJob) => {
    if (!data) return;
    const src = data.sources.find((x) => x.id === job.sourceDocId);
    if (!src) { showToast('Preserved source document not found for that import.', 'error'); return; }
    // Retry uses the CURRENT mode's engine — the user chose it explicitly.
    void startImport([{ name: src.fileName, size: src.size, text: src.text }], job.projectId);
  }, [data, startImport, showToast]);

  const reanalyseProject = useCallback((id: string) => {
    if (!data) return;
    const meta = data.projects.find((pr) => pr.id === id);
    const src = meta ? data.sources.find((x) => x.id === meta.sourceDocId) : undefined;
    if (!src) { showToast('Original source document not found.', 'error'); return; }
    void startImport([{ name: src.fileName, size: src.size, text: src.text }], id,
      { forceReanalyse: true });
  }, [data, startImport, showToast]);

  const records = useMemo(() => (state ? active(state) : []), [state]);
  const recordById = useMemo(() => new Map(records.map((r) => [r.id, r])), [records]);
  const selected = selectedId ? (recordById.get(selectedId) ?? null) : null;
  const detail = detailId ? (state?.records.find((r) => r.id === detailId && !r.deletedAt) ?? null) : null;
  const globalResults = useMemo(() => (query.trim() ? searchRecords(records, query).slice(0, 8) : []), [records, query]);

  const requestStatus = useCallback((record: KnowledgeRecord, next: LifecycleStatus) => {
    if (!state) return;
    if (next === 'completed' && !record.completedConfirmedAt) { setPendingComplete(record); return; }
    try {
      const updated = transitionStatus(record, next);
      commit({ ...state, records: state.records.map((r) => (r.id === updated.id ? updated : r)) });
      showToast(`“${updated.title}” → ${STATUS_LABEL[next]}.`);
    } catch (e) { showToast(e instanceof Error ? e.message : 'Status change failed.', 'error'); }
  }, [state, commit, showToast]);

  const api: Api | null = state ? {
    mode, state, commit, toast: showToast,
    openRecord: (id) => { setSelectedId(id); setDetailId(id); },
    editRecord: (r) => setFormRecord(r),
    createRecord: (type) => setFormRecord(blankRecord({ type })),
    go: (next: SectionId) => {
      setDestination(destinationForSection(next));
      const mv = memoryViewForSection(next);
      if (mv) setMemoryView(mv);
    }, requestStatus,
  } : null;

  const spatialRecords = useMemo(() => records.filter((r) =>
    (typeFilter === 'all' || r.type === typeFilter) &&
    (statusFilter === 'all' || r.status === statusFilter) &&
    (categoryFilter === 'all' || r.category === categoryFilter) &&
    (!query.trim() || searchRecords([r], query).length > 0)), [records, typeFilter, statusFilter, categoryFilter, query]);
  const thoughts = useMemo(() => spatialRecords.map(recordToThought), [spatialRecords]);
  const thoughtById = useMemo(() => new Map(thoughts.map((t) => [t.id, t])), [thoughts]);
  const spatialIds = useMemo(() => new Set(spatialRecords.map((r) => r.id)), [spatialRecords]);
  const links = useMemo(() => (state?.links ?? []).filter((l) => spatialIds.has(l.sourceId) && spatialIds.has(l.targetId)), [state, spatialIds]);
  const clusters = useMemo(() => computeClusters(thoughts), [thoughts]);
  const clusterMap = useMemo(() => clusterByThought(clusters), [clusters]);
  const layout = useMemo(() => computeLayout(thoughts, clusters), [thoughts, clusters]);
  const categories = useMemo(() => [...new Set(records.map((r) => r.category).filter(Boolean))].sort(), [records]);
  const highlight = useMemo<Set<string> | null>(() => {
    if (clusterFocusId) {
      const c = clusters.find((x) => x.id === clusterFocusId);
      if (c) return new Set(c.thoughtIds);
    }
    if (selectedId && spatialIds.has(selectedId)) {
      const ids = new Set([selectedId]);
      for (const l of links) {
        if (l.sourceId === selectedId) ids.add(l.targetId);
        if (l.targetId === selectedId) ids.add(l.sourceId);
      }
      return ids;
    }
    return null;
  }, [clusterFocusId, clusters, selectedId, spatialIds, links]);
  const connections = useMemo(() => {
    if (!selected) return [];
    return links.filter((l) => l.sourceId === selected.id || l.targetId === selected.id)
      .map((link) => ({ link, other: thoughtById.get(link.sourceId === selected.id ? link.targetId : link.sourceId)! }))
      .filter((x) => x.other);
  }, [links, selected, thoughtById]);
  const similar = useMemo(() => {
    const t = selected ? thoughtById.get(selected.id) : undefined;
    if (!t) return [];
    const connected = new Set(connections.map((c) => c.other.id));
    return similarThoughts(t, thoughts).map((x) => ({ ...x, connected: connected.has(x.thought.id) }));
  }, [selected, thoughtById, thoughts, connections]);
  const collisionPairs = useMemo(() => findCollisionPairs(thoughts, links), [thoughts, links]);
  const collisionPair = collisionPairs.length ? collisionPairs[collisionIndex % collisionPairs.length] : null;
  const collisionIdea = useMemo(
    () => (collisionPair ? generateCollision(collisionPair, collisionRound) : null),
    [collisionPair, collisionRound]);

  const addLink = useCallback((sourceId: string, targetId: string, label = ''): boolean => {
    if (!state || sourceId === targetId) return false;
    if (state.links.some((l) => [l.sourceId, l.targetId].sort().join() === [sourceId, targetId].sort().join())) {
      showToast('Those records are already connected.', 'info'); return false;
    }
    commit({ ...state, links: [...state.links, { id: newId('link'), sourceId, targetId, label: label.trim(), createdAt: new Date().toISOString() }] });
    return true;
  }, [state, commit, showToast]);

  const selectSpatial = useCallback((id: string | null, focus = false) => {
    setSelectedId(id); setClusterFocusId(null);
    if (id) { setPanel('detail'); if (focus) window.setTimeout(() => sceneRef.current?.focusNode(id), 60); }
  }, []);
  selectSpatialRef.current = (id, focus) => selectSpatial(id, focus);
  const sceneSelectRef = useRef<(id: string | null) => void>(() => undefined);
  sceneSelectRef.current = (id) => {
    if (connectSourceId) {
      if (id && id !== connectSourceId) {
        if (addLink(connectSourceId, id, connectLabel)) showToast('Relationship stored.');
        setConnectSourceId(null); setConnectLabel(''); selectSpatial(connectSourceId);
      } else if (id === connectSourceId) showToast('That is the source node — pick another record.', 'info');
      else { setConnectSourceId(null); setConnectLabel(''); showToast('Connect mode cancelled.', 'info'); }
      return;
    }
    if (id) selectSpatial(id);
    else { setSelectedId(null); setPanel((p) => (p === 'detail' ? null : p)); }
  };

  const inSpatial = destination === 'universe';
  const hasState = state !== null;
  useEffect(() => {
    if (!inSpatial || !hasState || !canvasHostRef.current || sceneRef.current) return;
    try {
      sceneRef.current = new UniverseScene(canvasHostRef.current, { onSelect: (id) => sceneSelectRef.current(id) });
      setWebglError(null);
    } catch (e) {
      setWebglError(e instanceof Error ? e.message : 'WebGL is unavailable in this browser.');
      setPanel('list');
    }
    return () => { sceneRef.current?.dispose(); sceneRef.current = null; };
  }, [inSpatial, hasState]);
  useEffect(() => { if (inSpatial) sceneRef.current?.setData(thoughts, links, layout, clusterMap); }, [inSpatial, thoughts, links, layout, clusterMap]);
  useEffect(() => { sceneRef.current?.setSelection(selectedId); }, [selectedId]);
  useEffect(() => { sceneRef.current?.setConnectSource(connectSourceId); }, [connectSourceId]);
  useEffect(() => { sceneRef.current?.setHighlight(highlight); }, [highlight]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;
      if (e.key === 'Escape') {
        if (formRecord) setFormRecord(null);
        else if (quickOpen) setQuickOpen(false);
        else if (detailId) setDetailId(null);
        else if (connectSourceId) { setConnectSourceId(null); setConnectLabel(''); }
        else if (panel) setPanel(null);
        return;
      }
      if (typing || formRecord || quickOpen) return;
      if (e.key === '/') { e.preventDefault(); searchRef.current?.focus(); }
      else if (e.key.toLowerCase() === 'n') setQuickOpen(true);
      else if (e.key.toLowerCase() === 'c') { setDestination('memories'); setMemoryView('lab'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [formRecord, quickOpen, detailId, connectSourceId, panel]);

  if (!state || !api) {
    return <div className="flex h-full flex-col items-center justify-center bg-[#05070f]" role="status" aria-label="Loading IMSA">
      <span className="h-3 w-3 animate-pulse rounded-full bg-[#8ab4ff]" />
      <p className="mt-5 font-[family-name:var(--font-display)] text-2xl font-semibold tracking-[0.35em] text-white">IMSA</p>
      <p className="mt-2 text-sm text-[#7d90b5]">opening your universe…</p>
    </div>;
  }

  const saveCollision = () => {
    if (!collisionPair || !collisionIdea) return;
    const rec = blankRecord({
      type: 'idea', title: collisionIdea.title, status: 'exploring',
      tags: [...new Set([...collisionIdea.bridgeTerms, 'collision'])].slice(0, 6), intensity: 4,
      body: `${collisionIdea.concept}\n\nWhy it might work: ${collisionIdea.whyItMightWork}\n\nFirst experiment: ${collisionIdea.firstExperiment}\n\nWatch out: ${collisionIdea.watchOut}`,
      originalDescription: `Collision hypothesis from “${collisionPair.a.title}” × “${collisionPair.b.title}”. Generated locally; not verified.`,
      history: [{ id: newId('hist'), at: new Date().toISOString(), kind: 'collision', text: 'Saved collision hypothesis from Spatial Universe.' }],
    });
    const mk = (s: string, t: string) => ({ id: newId('link'), sourceId: s, targetId: t, label: 'collision of', createdAt: new Date().toISOString() });
    commit({ ...state, records: [...state.records, rec], links: [...state.links, mk(rec.id, collisionPair.a.id), mk(rec.id, collisionPair.b.id)] });
    setCollisionRound(0); selectSpatial(rec.id, true);
    showToast(`Collision hypothesis saved as “${rec.title}”.`);
  };

  return (
    <div className="relative flex h-full overflow-hidden bg-[#05070f] text-[#e8eefc]">
      <aside className="hidden w-16 shrink-0 flex-col items-center border-r border-white/[0.07] bg-[#070b18] py-4 lg:flex" aria-label="IMSA">
        <span className="font-[family-name:var(--font-display)] text-[13px] font-semibold tracking-[0.18em] text-white" title="IMSA — Iron Memory Spatial Agent">IMSA</span>
        <nav className="mt-8 flex flex-col gap-1.5" aria-label="Primary">
          {DESTINATIONS.map((d) => <button key={d.id} type="button" title={d.label} aria-label={d.label}
            aria-current={destination === d.id || undefined} onClick={() => setDestination(d.id)}
            className={`relative flex h-11 w-11 cursor-pointer flex-col items-center justify-center rounded-2xl transition ${destination === d.id ? 'bg-[#8ab4ff]/12 text-white' : d.quiet ? 'text-[#5d6f92] hover:text-white' : 'text-[#93a4c4] hover:text-white'}`}>
            {NAV_ICONS[d.id]}
            {d.id === 'memories' && state.importQueue.some((c) => c.status === 'pending') &&
              <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-[#8ab4ff]" aria-label="Imports awaiting approval" />}
          </button>)}
        </nav>
        <span className="mt-auto px-1 text-center text-[10px] leading-relaxed text-[#5d6f92]">{records.length}<br />memories<br />{data?.workspace.name ?? ''}</span>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className={`z-30 flex items-center gap-2 p-3 sm:gap-3 sm:px-5 ${inSpatial ? "absolute inset-x-0 top-0 lg:left-16" : "border-b border-white/[0.07] bg-[#070b18]"}`}>
          <div className="shrink-0 lg:hidden"><span className="font-[family-name:var(--font-display)] text-xl font-semibold tracking-[0.3em] text-white">IMSA</span></div>
          <div className="relative mx-auto w-full max-w-xl min-w-0 flex-1">
            <div className="glass-soft flex items-center gap-2 rounded-full py-1 pr-1.5 pl-4 focus-within:border-[#8ab4ff]/60">
              <Search size={16} className="shrink-0 text-[#7d90b5]" />
              <input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)}
                onFocus={() => setSearchFocused(true)} onBlur={() => window.setTimeout(() => setSearchFocused(false), 180)}
                onKeyDown={(e) => { if (e.key === 'Enter' && globalResults[0]) { api.openRecord(globalResults[0].id); setSearchFocused(false); } }}
                placeholder="Search memories…  ( / )" aria-label="Global search"
                className="min-w-0 flex-1 bg-transparent py-2 text-sm text-white placeholder:text-[#5d6f92]" />
              {query && <button type="button" aria-label="Clear search" onClick={() => setQuery('')}
                className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#93a4c4] hover:bg-white/10 hover:text-white"><X size={14} /></button>}
            </div>
            {searchFocused && query.trim() && <div className="glass animate-rise imsa-scroll absolute inset-x-0 top-full z-40 mt-2 max-h-[50dvh] overflow-y-auto rounded-3xl p-2">
              {globalResults.length === 0
                ? <p className="px-4 py-5 text-center text-sm text-[#93a4c4]">No records match “{query}”.</p>
                : <ul>{globalResults.map((r) => <li key={r.id}><button type="button" onMouseDown={(e) => e.preventDefault()}
                    onClick={() => { api.openRecord(r.id); setSearchFocused(false); }}
                    className="w-full cursor-pointer rounded-2xl px-4 py-2.5 text-left hover:bg-white/[0.06]">
                    <span className="block truncate text-sm font-medium text-white">{r.title}</span>
                    <span className="block truncate text-xs text-[#7d90b5]">{RECORD_META[r.type].label} · {STATUS_LABEL[r.status]}{r.tags.length ? ` · ${r.tags.map((t) => `#${t}`).join(' ')}` : ''}</span>
                  </button></li>)}</ul>}
            </div>}
          </div>
          <div className="glass-soft flex shrink-0 items-center gap-0.5 rounded-full p-1" role="group" aria-label="App mode">
            <button type="button" aria-pressed={mode === 'offline'} onClick={() => setMode('offline')}
              className={`cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold transition ${mode === 'offline' ? 'bg-[#8ab4ff] text-[#05070f]' : 'text-[#93a4c4] hover:text-white'}`}>
              Offline</button>
            <button type="button" aria-pressed={mode === 'gemini'} onClick={() => setMode('gemini')}
              className={`cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold transition ${mode === 'gemini' ? 'bg-[#8ab4ff] text-[#05070f]' : 'text-[#93a4c4] hover:text-white'}`}>
              Gemini</button>
          </div>
          <button type="button" onClick={() => setQuickOpen(true)}
            aria-label="Quick capture" className="flex shrink-0 cursor-pointer items-center gap-2 rounded-full bg-[#8ab4ff] px-3.5 py-2.5 sm:px-5 text-sm font-semibold text-[#05070f] transition hover:brightness-110">
            <Sparkles size={16} /><span className="hidden sm:inline">Quick capture</span>
          </button>
        </header>

        {banner && <div role="alert" className="mx-3 mt-3 flex items-start gap-3 rounded-3xl border border-amber-300/30 bg-amber-400/10 px-5 py-3.5 text-sm text-amber-100 sm:mx-5">
          <p className="flex-1 leading-relaxed">{banner}</p>
          <button type="button" aria-label="Dismiss message" onClick={() => setBanner(null)} className="cursor-pointer text-amber-200/70 hover:text-white"><X size={16} /></button>
        </div>}

        <main className="relative min-h-0 flex-1">
          {inSpatial ? (
            <div className="absolute inset-0 overflow-hidden"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files.length) void queueFiles(e.dataTransfer.files); }}>
              <div ref={canvasHostRef} className="absolute inset-0" aria-hidden={webglError !== null} />
              {webglError && <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_30%_20%,#16224a_0%,#05070f_55%)]" />}
              <div className="absolute inset-x-0 top-14 z-20 flex flex-wrap items-center gap-2 p-3 sm:p-4">
                <div className="glass-soft flex items-center gap-2 rounded-full px-3.5 py-2">
                  <span className="text-xs text-[#93a4c4]">{spatialRecords.length} memories · {links.length} connections</span>
                </div>
                <button type="button" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((v) => !v)}
                  className="glass-soft flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-2 text-xs text-[#d5e1fa] hover:text-white">
                  <SlidersHorizontal size={13} /> Filters</button>
                {filtersOpen && <select aria-label="Filter by type" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
                  className="glass-soft cursor-pointer rounded-full px-3 py-2 text-xs text-[#d5e1fa]">
                  <option value="all">All types</option>
                  {(Object.keys(RECORD_META) as RecordType[]).map((t) => <option key={t} value={t}>{RECORD_META[t].plural}</option>)}
                </select>}
                {filtersOpen && <select aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                  className="glass-soft cursor-pointer rounded-full px-3 py-2 text-xs text-[#d5e1fa]">
                  <option value="all">All statuses</option>
                  {(Object.keys(STATUS_LABEL) as LifecycleStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                </select>}
                {filtersOpen && <select aria-label="Filter by category" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}
                  className="glass-soft cursor-pointer rounded-full px-3 py-2 text-xs text-[#d5e1fa]">
                  <option value="all">All categories</option>
                  {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>}
                <div className="ml-auto flex gap-2">
                  <button type="button" onClick={() => setDestination('import')}
                    className="glass-soft flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-white hover:border-[#8ab4ff]/60">
                    <Upload size={13} /> Import Project</button>
                  <IconButton label="Idea Collision Engine" active={panel === 'collision'} onClick={() => setPanel(panel === 'collision' ? null : 'collision')}><Atom size={18} /></IconButton>
                  <IconButton label="List records (fallback)" active={panel === 'list'} onClick={() => setPanel(panel === 'list' ? null : 'list')}><List size={18} /></IconButton>
                </div>
              </div>
              {webglError && <div role="alert" className="glass absolute top-24 left-1/2 z-20 w-[92vw] max-w-xl -translate-x-1/2 rounded-3xl px-5 py-3.5 text-sm text-[#d5e1fa]">
                3D rendering is unavailable ({webglError}), so IMSA switched to list mode. Records, search, connections and collisions still work.
              </div>}
              {connectSourceId && recordById.get(connectSourceId) && (
                <div className="glass animate-rise absolute top-24 left-1/2 z-20 flex w-[94vw] max-w-xl -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-full py-2 pr-2 pl-5 text-sm">
                  <span className="h-2.5 w-2.5 animate-pulse-dot rounded-full bg-[#f2c879]" />
                  <span>Connecting from <strong className="text-white">“{recordById.get(connectSourceId)?.title}”</strong> — tap another node</span>
                  <input value={connectLabel} onChange={(e) => setConnectLabel(e.target.value)} placeholder="relationship label (optional)"
                    aria-label="Relationship label" maxLength={80}
                    className="w-44 rounded-full border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs text-white placeholder:text-[#5d6f92]" />
                  <button type="button" onClick={() => { setConnectSourceId(null); setConnectLabel(''); }}
                    className="cursor-pointer rounded-full border border-white/20 px-3.5 py-1.5 text-xs text-white hover:border-white/50">Cancel</button>
                </div>)}
              {records.length === 0 && <EmptyUniverse mode={mode}
                onImport={() => setDestination('import')}
                onExplore={() => setExplainerOpen(true)} />}
              {records.length > 0 && spatialRecords.length === 0 && <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
                <div className="glass pointer-events-auto max-w-md rounded-[32px] px-8 py-10 text-center">
                  <p className="font-[family-name:var(--font-serif)] text-2xl text-[#f2c879] italic">an empty sky</p>
                  <h2 className="mt-1 font-[family-name:var(--font-display)] text-3xl font-semibold text-white">No nodes match</h2>
                  <p className="mt-3 text-sm text-[#93a4c4]">Clear filters or capture a record to place a new star.</p>
                  <div className="mt-6 flex justify-center gap-2">
                    <button type="button" onClick={() => { setTypeFilter('all'); setStatusFilter('all'); setCategoryFilter('all'); setQuery(''); }}
                      className="cursor-pointer rounded-full border border-white/20 px-5 py-2.5 text-sm text-white">Clear filters</button>
                    <button type="button" onClick={() => setQuickOpen(true)}
                      className="cursor-pointer rounded-full bg-[#8ab4ff] px-5 py-2.5 text-sm font-semibold text-[#05070f]">Quick capture</button>
                  </div>
                </div></div>}
              {panel && <div className="pointer-events-none absolute inset-x-3 bottom-20 z-30 flex max-h-[58dvh] justify-end sm:inset-x-auto sm:top-24 sm:right-5 sm:bottom-24 sm:max-h-none sm:w-[400px]">
                {panel === 'detail' && selected && thoughtById.get(selected.id) && (
                  <DetailPanel key={selected.id} thought={thoughtById.get(selected.id)!}
                    cluster={clusterMap.get(selected.id) ?? null} connections={connections} similar={similar}
                    connectMode={connectSourceId === selected.id}
                    onClose={() => { setPanel(null); setSelectedId(null); }}
                    onEdit={() => setFormRecord(selected)}
                    onDelete={() => {
                      commit({ ...state, records: state.records.map((r) => r.id === selected.id ? { ...r, deletedAt: new Date().toISOString() } : r) });
                      showToast(`“${selected.title}” moved to trash.`, 'info'); setSelectedId(null); setPanel(null);
                    }}
                    onFocus={() => sceneRef.current?.focusNode(selected.id)}
                    onStartConnect={() => { setConnectSourceId(selected.id); showToast('Connect mode: tap another node.', 'info'); }}
                    onCancelConnect={() => { setConnectSourceId(null); setConnectLabel(''); }}
                    onSelectThought={(id) => selectSpatial(id, true)}
                    onRemoveLink={(linkId) => { commit({ ...state, links: state.links.filter((l) => l.id !== linkId) }); showToast('Connection removed.', 'info'); }}
                    onQuickConnect={(otherId) => { if (addLink(selected.id, otherId)) showToast('Relationship stored.'); }}
                    onTagClick={(tag) => { setQuery(tag); setPanel('list'); }} />)}
                {panel === 'collision' && <CollisionPanel pair={collisionPair} idea={collisionIdea}
                  pairCount={collisionPairs.length} thoughtCount={thoughts.length}
                  onClose={() => setPanel(null)}
                  onNextPair={() => { setCollisionIndex((i) => i + 1); setCollisionRound(0); }}
                  onRegenerate={() => setCollisionRound((r) => r + 1)}
                  onSaveIdea={saveCollision}
                  onSelectThought={(id) => selectSpatial(id, true)} />}
                {panel === 'list' && <ListPanel thoughts={thoughts} totalCount={records.length}
                  clusterById={clusterMap} selectedId={selectedId}
                  kindFilter="all" onKindFilter={() => undefined}
                  onSelect={(id) => selectSpatial(id, true)} onClose={() => setPanel(null)}
                  onCreate={() => setQuickOpen(true)}
                  hasFilters={typeFilter !== 'all' || statusFilter !== 'all' || categoryFilter !== 'all' || query.trim() !== ''}
                  onClearFilters={() => { setTypeFilter('all'); setStatusFilter('all'); setCategoryFilter('all'); setQuery(''); }} />}
              </div>}
              <div className="absolute inset-x-0 bottom-0 z-20 flex items-end justify-center gap-3 p-3 sm:p-5">
                <div className="glass-soft flex items-center gap-1 rounded-full p-1.5">
                  <IconButton label="Zoom out" onClick={() => sceneRef.current?.zoomBy(1.35)}><Minus size={17} /></IconButton>
                  <IconButton label="Reset camera" onClick={() => { setClusterFocusId(null); sceneRef.current?.resetView(); }}><RotateCcw size={16} /></IconButton>
                  <IconButton label={selected ? `Fly to “${selected.title}”` : 'Fly to selected record'}
                    onClick={() => { if (selected) sceneRef.current?.focusNode(selected.id); else showToast('Select a record first, then fly to it.', 'info'); }}>
                    <Crosshair size={17} /></IconButton>
                  <IconButton label="Zoom in" onClick={() => sceneRef.current?.zoomBy(0.72)}><Plus size={17} /></IconButton>
                </div>
              </div>
            </div>
          ) : (
            <div className="imsa-scroll absolute inset-0 overflow-y-auto">
              <div className="mx-auto max-w-[1200px] p-4 pb-12 sm:p-8">
                {destination === 'import' && data &&
                  <ImportCentre api={api} data={data} mode={mode} busy={importBusy} stage={importStage}
                    onStartImport={(files) => void startImport(files)}
                    onOpenProject={(id) => { setDestination('universe'); selectSpatial(id, true); }}
                    onDeleteProject={deleteProjectById}
                    onReanalyse={reanalyseProject}
                    onImportRevised={(id, file) => void queueFiles([file], id)}
                    onRetryJob={resumeJob}
                    onReimportJob={resumeJob}
                    onDeleteJob={(job) => {
                      try {
                        commitData(deleteImportJob(data, job.id));
                        showToast(`Import-history entry for “${job.fileName}” deleted.`, 'info');
                      } catch (e) {
                        showToast(e instanceof Error ? e.message : 'Delete failed; history preserved.', 'error');
                      }
                    }} />}
                {destination === 'projects' && data && <>
                  <ProjectsView api={api} data={data}
                    onImportFiles={(files) => void queueFiles(files)}
                    onOpenProject={(id) => { setDestination('universe'); selectSpatial(id, true); }}
                    onRename={(id, name) => commitData({ ...data,
                      projects: data.projects.map((pr) => pr.id === id ? { ...pr, name, updatedAt: new Date().toISOString() } : pr),
                      state: { ...state, records: state.records.map((r) => r.id === id ? { ...r, title: name, updatedAt: new Date().toISOString() } : r) } })}
                    onDeleteProject={deleteProjectById}
                    onReprocess={reanalyseProject}
                    onImportRevised={(id, file) => void queueFiles([file], id)}
                    onRemoveEdge={(edgeId) => { commitData(removeEdge(data, edgeId)); showToast('Relationship removed.', 'info'); }}
                    onDismissEdge={(edgeId) => { commitData(dismissEdge(data, edgeId)); showToast('Relationship dismissed; it will not be suggested again.', 'info'); }} />
                  <div className="mt-14 border-t border-white/[0.06] pt-10"><Overview api={api} /></div>
                </>}
                {destination === 'dashboard' && <Overview api={api} />}
                {destination === 'search' && <SearchView api={api} initialQuery={query} />}
                {destination === 'connections' && <ConnectionsView api={api}
                  onOpenInUniverse={(id) => { setDestination('universe'); selectSpatial(id, true); }} />}
                {destination === 'assistant' && <AssistantView api={api} mode={mode} />}
                {destination === 'memories' && <>
                  <div className="mb-6 flex flex-wrap items-center gap-2" role="tablist" aria-label="Memory views">
                    {MEMORY_VIEWS.map((v) => <button key={v.id} type="button" role="tab"
                      aria-selected={memoryView === v.id} onClick={() => setMemoryView(v.id)}
                      className={`cursor-pointer rounded-full border px-4 py-2 text-sm transition ${memoryView === v.id ? 'border-[#8ab4ff]/60 bg-[#8ab4ff]/10 text-white' : 'border-white/10 text-[#93a4c4] hover:text-white'}`}>
                      {v.label}{v.id === 'imports' && state.importQueue.some((c) => c.status === 'pending')
                        ? ` · ${state.importQueue.filter((c) => c.status === 'pending').length}` : ''}
                    </button>)}
                  </div>
                  {memoryView === 'vault' && <VaultSection api={api} />}
                  {memoryView === 'projects' && <ProjectsSection api={api} />}
                  {memoryView === 'lab' && <LabSection api={api} />}
                  {memoryView === 'tracker' && <TrackerSection api={api} />}
                  {memoryView === 'imports' && <ImportsSection api={api} />}
                </>}
                {destination === 'settings' && data && registry && <>
                  <WorkspaceSettings data={data} registry={registry}
                    onSwitch={async (id) => {
                      const loaded = await loadWorkspaceData(id);
                      if (!loaded) { showToast('That workspace could not be opened.', 'error'); return; }
                      setRegistry(await setActiveWorkspace(id));
                      dirtyRef.current = false; setData(loaded);
                      setSelectedId(null); setDetailId(null); setDestination('universe');
                      showToast(`Switched to “${loaded.workspace.name}”.`, 'info');
                    }}
                    onCreate={async (name) => {
                      const created = await createWorkspace(name);
                      setRegistry(created.registry); dirtyRef.current = false; setData(created.data);
                      setSelectedId(null); setDetailId(null); setDestination('universe');
                      showToast(`Workspace “${name}” created — an empty universe, yours alone.`);
                    }}
                    onDelete={async (id) => {
                      setRegistry(await deleteWorkspace(id));
                      showToast('Workspace deleted.', 'info');
                    }}
                    onResumeJob={resumeJob}
                    onExportWorkspace={() => { download(`imsa-workspace-${data.workspace.name.replace(/\s+/g, '-').toLowerCase()}-v4.json`, JSON.stringify(data, null, 2)); showToast('Workspace exported.'); }} />
                  <SettingsSection api={api}
                  onExport={() => { download('imsa-backup-v4.json', exportBackup(state)); showToast('Portable IMSA backup exported.'); }}
                  onImportBackup={async (file) => {
                    try {
                      const restored = importBackup(await file.text());
                      commit(restored); setSelectedId(null); setDetailId(null);
                      showToast(`Backup restored: ${restored.records.length} records, ${restored.sources.length} preserved sources.`);
                    } catch (e) { showToast(`Restore failed: ${e instanceof Error ? e.message : 'unreadable backup.'}`, 'error'); }
                  }}
                  onRestoreSamples={() => { showToast('IMSA V4 has no sample universe — every universe is built from your own imports.', 'info'); }}
                  onClearAll={() => { commit(emptyState()); setSelectedId(null); setDetailId(null); showToast('Everything cleared. A blank universe, ready.', 'info'); }} />
                </>}
              </div>
            </div>
          )}
        </main>

        <nav className="z-30 flex justify-around border-t border-white/[0.07] bg-[#070b18] px-1 py-1.5 lg:hidden" aria-label="Primary">
          {DESTINATIONS.map((d) => <button key={d.id} type="button" onClick={() => setDestination(d.id)}
            aria-current={destination === d.id || undefined} aria-label={d.label}
            className={`flex min-w-0 flex-1 cursor-pointer flex-col items-center gap-0.5 rounded-2xl px-0.5 py-1.5 text-[9px] ${destination === d.id ? 'text-white' : 'text-[#7d90b5]'}`}>
            {NAV_ICONS[d.id]}<span>{d.shortLabel ?? d.label}</span>
          </button>)}
        </nav>
      </div>

      {importFiles && <ImportModal files={importFiles} mode={mode} busy={importBusy} stage={importStage}
        onCancel={() => importAbort.current?.abort()}
        onClose={() => { setImportFiles(null); revisedTarget.current = undefined; }}
        onStart={() => void startImport(importFiles, revisedTarget.current)} />}
      {explainerOpen && <Explainer mode={mode} onClose={() => setExplainerOpen(false)}
        onImport={() => setDestination('import')} />}
      {duplicatePrompt && <DuplicatePrompt fileName={duplicatePrompt.file.name}
        existingProjectName={duplicatePrompt.existingProjectName}
        onUpdate={() => duplicatePrompt.resolve('update')}
        onSeparate={() => duplicatePrompt.resolve('separate')}
        onCancel={() => duplicatePrompt.resolve(null)} />}
      {toast && <div key={toast.id} role="status"
        className={`glass animate-rise fixed bottom-24 left-1/2 z-[60] max-w-[92vw] -translate-x-1/2 rounded-full px-5 py-3 text-center text-sm lg:bottom-8 ${toast.tone === 'error' ? 'border-rose-400/50 text-rose-100' : toast.tone === 'info' ? 'text-[#c6d4f2]' : 'border-[#9fe8c1]/40 text-[#dcf5e6]'}`}>
        {toast.message}</div>}
      {quickOpen && <QuickCapture api={api} onClose={() => setQuickOpen(false)} />}
      {formRecord && <RecordForm api={api} initial={formRecord} onClose={() => setFormRecord(null)} />}
      {detail && !formRecord && <RecordDetail api={api} record={detail} onClose={() => setDetailId(null)} />}
      {pendingComplete && <div className="animate-fade fixed inset-0 z-[70] flex items-center justify-center bg-black/65 p-5 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Confirm completion">
        <div className="glass animate-rise w-full max-w-md rounded-3xl p-6">
          <p className="font-[family-name:var(--font-serif)] text-lg text-[#f2c879] italic">only you can call it done</p>
          <h2 className="mt-1 font-[family-name:var(--font-display)] text-2xl font-semibold text-white">Mark “{pendingComplete.title}” completed?</h2>
          <p className="mt-2 text-sm leading-relaxed text-[#93a4c4]">IMSA never marks a project completed on its own. Confirming records your confirmation, sets progress to 100%, and keeps the full history.</p>
          <div className="mt-6 flex gap-3">
            <button type="button" onClick={() => setPendingComplete(null)} className="flex-1 cursor-pointer rounded-full border border-white/15 px-5 py-3 text-sm text-[#c6d4f2] hover:text-white">Not yet</button>
            <button type="button" onClick={() => {
              const current = state.records.find((r) => r.id === pendingComplete.id) ?? pendingComplete;
              const updated = transitionStatus(current, 'completed', { confirmCompleted: true });
              commit({ ...state, records: state.records.map((r) => (r.id === updated.id ? updated : r)) });
              setPendingComplete(null); showToast(`“${updated.title}” completed — confirmed by you.`);
            }} className="flex-1 cursor-pointer rounded-full bg-[#8ab4ff] px-5 py-3 text-sm font-semibold text-[#05070f]">Yes, completed</button>
          </div>
        </div></div>}
    </div>
  );
}
