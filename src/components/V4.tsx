import { useRef, useState } from 'react';
import { FileText, FolderOpen, Inbox, Orbit, Plus, RefreshCw, ShieldCheck, Sparkles, Trash2, Upload, X } from 'lucide-react';
import type { V4WorkspaceData, Workspace, WorkspaceRegistry, ImportJob } from '../lib/v4/types';
import { usageSummary } from '../lib/v4/usage';
import { analysisEngineLabel, modeLabel, type AppMode } from '../lib/mode';
import { Btn, Header, inputCls, type Api } from './Sections';

export const GEMINI_DISCLOSURE =
  'Gemini analysis sends this document to Google through IMSA\u2019s server. On Google\u2019s free (unpaid) tier, ' +
  'Google\u2019s terms say submitted content may be used to improve Google products and may be read by human reviewers ' +
  '(disconnected from your account). Do not send sensitive, confidential or personal information on the free tier. ' +
  'Offline-only import never leaves this browser.';

export function EmptyUniverse({ mode, onImport, onExplore }: { mode: AppMode; onImport: () => void; onExplore: () => void }) {
  return <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
    <div className="pointer-events-auto max-w-lg text-center">
      <Orbit size={28} className="mx-auto text-[#8ab4ff]" aria-hidden />
      <h1 className="mt-5 font-[family-name:var(--font-display)] text-4xl font-semibold text-white sm:text-5xl">
        Your universe begins here.</h1>
      <p className="mx-auto mt-4 max-w-md text-[15px] leading-relaxed text-[#93a4c4]">
        Import your projects, ideas and knowledge. IMSA will transform them into an interconnected universe.</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <button type="button" onClick={onImport}
          className="cursor-pointer rounded-full bg-[#8ab4ff] px-7 py-3.5 text-sm font-semibold text-[#05070f] transition hover:brightness-110">
          Import Project</button>
        <button type="button" onClick={onExplore}
          className="cursor-pointer rounded-full border border-white/20 px-7 py-3.5 text-sm text-white transition hover:border-white/50">
          Explore how IMSA works</button>
      </div>
      <p className="mt-6 text-xs text-[#5d6f92]">Import your first project from a .txt file — {mode === 'gemini'
        ? 'analysed with Gemini in Gemini Mode.' : 'analysed locally in Offline Mode.'} Or capture a memory with Quick capture.</p>
    </div>
  </div>;
}

export function Explainer({ mode: _mode, onClose, onImport }: { mode: AppMode; onClose: () => void; onImport: () => void }) {
  const steps = [
    ['1 · Import', 'Drop a .txt project document in the Import Centre — in either mode. The original file is preserved exactly as your source.'],
    ['2 · Understand', 'The selected mode decides how the document is analysed: Offline Mode extracts locally in this browser; Gemini Mode sends it (with your consent) to Gemini for structured extraction. Either way you get objectives, technologies, components, milestones and decisions as structured memories.'],
    ['3 · Connect', 'IMSA builds a project cluster: a central project node with evidence-based relationships. Shared technologies and concepts link your projects to each other.'],
    ['4 · Explore', 'Pan, zoom and select nodes. Ask the Assistant questions grounded in your stored records, with citations. Browsing never calls Gemini.'],
    ['5 · Own it', 'Each workspace is isolated. Your universe is rebuilt from saved records, works offline, and exports as a portable backup.'],
  ];
  return <div className="animate-fade fixed inset-0 z-[70] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
    role="dialog" aria-modal="true" aria-label="How IMSA works">
    <div className="glass animate-rise max-h-[88dvh] w-full max-w-xl overflow-y-auto rounded-3xl p-6 sm:p-8">
      <div className="flex items-start justify-between gap-4">
        <h2 className="font-[family-name:var(--font-display)] text-2xl font-semibold text-white">How IMSA works</h2>
        <button type="button" aria-label="Close" onClick={onClose} className="cursor-pointer text-[#93a4c4] hover:text-white"><X size={18} /></button>
      </div>
      <div className="mt-5 space-y-4">
        {steps.map(([t, b]) => <section key={t}>
          <h3 className="text-sm font-semibold text-[#8ab4ff]">{t}</h3>
          <p className="mt-1 text-sm leading-relaxed text-[#c6d4f2]">{b}</p>
        </section>)}
      </div>
      <p className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-xs leading-relaxed text-[#93a4c4]">{GEMINI_DISCLOSURE}</p>
      <div className="mt-6 flex gap-3">
        <Btn primary onClick={() => { onClose(); onImport(); }}>Import Project</Btn>
        <Btn onClick={onClose}>Close</Btn>
      </div>
    </div>
  </div>;
}

export interface PendingFile { name: string; size: number; text: string }

export function ImportModal({ files, mode, busy, stage, onCancel, onClose, onStart }: {
  files: PendingFile[]; mode: AppMode; busy: boolean; stage: string;
  onCancel: () => void; onClose: () => void;
  onStart: () => void;
}) {
  const [consent, setConsent] = useState(false);
  const needsConsent = mode === 'gemini';
  return <div className="animate-fade fixed inset-0 z-[70] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
    role="dialog" aria-modal="true" aria-label="Import project">
    <div className="glass animate-rise max-h-[88dvh] w-full max-w-xl overflow-y-auto rounded-3xl p-6 sm:p-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-[family-name:var(--font-display)] text-2xl font-semibold text-white">Import project</h2>
          <p className="mt-1 text-sm text-[#93a4c4]">{files.length} .txt file{files.length === 1 ? '' : 's'} ready · {modeLabel(mode)} — {analysisEngineLabel(mode).toLowerCase()}. Originals are preserved as source documents.</p>
        </div>
        {!busy && <button type="button" aria-label="Close" onClick={onClose} className="cursor-pointer text-[#93a4c4] hover:text-white"><X size={18} /></button>}
      </div>
      <ul className="mt-4 space-y-1.5">
        {files.map((f, i) => <li key={`${f.name}-${i}`} className="flex items-center gap-2 text-sm text-[#d5e1fa]">
          <FileText size={15} className="text-[#8ab4ff]" /><span className="min-w-0 flex-1 truncate">{f.name}</span>
          <span className="text-xs text-[#5d6f92]">{Math.max(1, Math.round(f.size / 1024))} KB</span></li>)}
      </ul>
      {mode === 'offline'
        ? <p className="mt-5 flex items-start gap-2 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-xs leading-relaxed text-[#93a4c4]">
            <ShieldCheck size={15} className="mt-0.5 shrink-0 text-[#8ab4ff]" />
            <span>Offline Mode: analysis runs locally in this browser and nothing is sent anywhere.</span>
          </p>
        : <label className="mt-5 flex cursor-pointer items-start gap-3 rounded-2xl border border-amber-300/25 bg-amber-400/[0.06] px-4 py-3">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)}
              aria-label="Consent to Gemini analysis" className="mt-0.5 h-4 w-4 shrink-0 accent-[#8ab4ff]" />
            <span className="text-xs leading-relaxed text-amber-100/90">{GEMINI_DISCLOSURE} I understand and consent to sending this document for Gemini analysis.</span>
          </label>}
      {busy && <p role="status" className="mt-5 flex items-center gap-2 text-sm text-[#aebfdd]">
        <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#8ab4ff]" /> {stage || `${analysisEngineLabel(mode)}…`}</p>}
      <div className="mt-6 flex gap-3">
        {busy
          ? <Btn danger onClick={onCancel}>Cancel import</Btn>
          : <>
              <Btn primary disabled={needsConsent && !consent} onClick={onStart}>
                <Upload size={15} /> Start Import</Btn>
              <Btn onClick={onClose}>Not now</Btn>
            </>}
      </div>
      {needsConsent && !consent && !busy &&
        <p className="mt-3 text-xs text-[#7d90b5]">Tick the consent box to enable Start Import, or switch to Offline Mode for local analysis.</p>}
    </div>
  </div>;
}

export function DuplicatePrompt({ fileName, existingProjectName, onUpdate, onSeparate, onCancel }: {
  fileName: string; existingProjectName: string;
  onUpdate: () => void; onSeparate: () => void; onCancel: () => void;
}) {
  return <div className="animate-fade fixed inset-0 z-[75] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
    role="dialog" aria-modal="true" aria-label="Duplicate import">
    <div className="glass animate-rise w-full max-w-md rounded-3xl p-6">
      <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-white">Already in your universe</h2>
      <p className="mt-2 text-sm leading-relaxed text-[#93a4c4]">
        “{fileName}” has identical content to the active project “{existingProjectName}”.
        Update that project with this file, or import it as a separate project?</p>
      <div className="mt-6 flex flex-col gap-2">
        <Btn primary onClick={onUpdate}>Update “{existingProjectName}”</Btn>
        <Btn onClick={onSeparate}>Import separately as a new project</Btn>
        <Btn onClick={onCancel}>Cancel</Btn>
      </div>
    </div>
  </div>;
}

export function ProjectsView({ api, data, onImportFiles, onOpenProject, onRename, onDeleteProject,
  onReprocess, onImportRevised, onRemoveEdge, onDismissEdge }: {
  api: Api; data: V4WorkspaceData;
  onImportFiles: (files: FileList | File[]) => void;
  onOpenProject: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onDeleteProject: (id: string) => void;
  onReprocess: (id: string) => void;
  onImportRevised: (id: string, file: File) => void;
  onRemoveEdge: (edgeId: string) => void;
  onDismissEdge: (edgeId: string) => void;
}) {
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const revisedRef = useRef<HTMLInputElement | null>(null);
  const revisedFor = useRef<string | null>(null);
  const byId = new Map(api.state.records.map((r) => [r.id, r]));
  const projects = data.projects.filter((p) => !q.trim() || p.name.toLowerCase().includes(q.toLowerCase()));
  const source = sourceId ? data.sources.find((s) => s.id === sourceId) : null;
  return <div>
    <Header kicker="your imported universes" title="Projects"
      sub="Each project is its own cluster. Shared technologies and concepts connect clusters — every relationship shows its evidence and confidence."
      actions={<Btn primary onClick={() => fileRef.current?.click()}><Plus size={15} /> Import Project</Btn>} />
    <input ref={fileRef} type="file" accept=".txt,text/plain" multiple className="hidden" aria-label="Choose TXT project files"
      onChange={(e) => { const files = e.target.files ? [...e.target.files] : []; e.target.value = ''; if (files.length) onImportFiles(files); }} />
    <input ref={revisedRef} type="file" accept=".txt,text/plain" className="hidden" aria-label="Choose revised TXT file"
      onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f && revisedFor.current) onImportRevised(revisedFor.current, f); }} />
    <div role="button" tabIndex={0} aria-label="Drop TXT project files here"
      onClick={() => fileRef.current?.click()}
      onKeyDown={(e) => { if (e.key === 'Enter') fileRef.current?.click(); }}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) onImportFiles(e.dataTransfer.files); }}
      className={`mb-6 cursor-pointer rounded-3xl border border-dashed px-6 py-8 text-center transition ${drag ? 'border-[#8ab4ff] bg-[#8ab4ff]/10' : 'border-white/15 hover:border-white/35'}`}>
      <Upload size={22} className="mx-auto text-[#8ab4ff]" />
      <p className="mt-2 text-sm font-medium text-white">Drop .txt project files here, or click to choose</p>
      <p className="mt-1 text-xs text-[#7d90b5]">Multiple files supported · originals preserved · duplicates detected by content hash</p>
    </div>
    <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search projects" placeholder="Search projects…"
      className={inputCls + ' mb-5 rounded-full px-5'} />
    {projects.length === 0
      ? <p className="py-10 text-center text-sm text-[#7d90b5]">No imported projects yet. Your universe begins with the first import.</p>
      : <ul className="divide-y divide-white/[0.06]">
          {projects.map((p) => {
            const rec = byId.get(p.id);
            const nodes = data.nodes.filter((n) => n.projectId === p.id);
            const edges = data.edges.filter((e) => e.projectId === p.id || (e.crossProject && nodes.some((n) => n.id === e.fromNodeId || n.id === e.toNodeId)));
            const memories = nodes.map((n) => byId.get(n.recordId)).filter(Boolean);
            const open = openId === p.id;
            return <li key={p.id} className="py-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#8ab4ff]" />
                <button type="button" onClick={() => onOpenProject(p.id)}
                  className="min-w-0 flex-1 cursor-pointer truncate text-left text-[15px] font-semibold text-white hover:text-[#8ab4ff]">{p.name}</button>
                <span className="text-xs text-[#5d6f92]">v{p.version} · {memories.length} memories · {edges.length} relationships</span>
                <Btn onClick={() => setOpenId(open ? null : p.id)}>{open ? 'Close' : 'Manage'}</Btn>
              </div>
              {rec?.body && <p className="mt-1.5 line-clamp-2 pl-6 text-sm text-[#93a4c4]">{rec.body}</p>}
              {open && <div className="mt-4 space-y-4 pl-6">
                <div className="flex flex-wrap gap-2">
                  <Btn onClick={() => onOpenProject(p.id)}><FolderOpen size={14} /> Open in Universe</Btn>
                  <Btn onClick={() => { const name = window.prompt('Rename project', p.name); if (name?.trim()) onRename(p.id, name.trim()); }}>Rename</Btn>
                  <Btn onClick={() => setSourceId(p.sourceDocId)}>Inspect source</Btn>
                  <Btn onClick={() => onReprocess(p.id)}><RefreshCw size={14} /> Reanalyse</Btn>
                  <Btn onClick={() => { revisedFor.current = p.id; revisedRef.current?.click(); }}>Import revised version</Btn>
                  <Btn danger onClick={() => { if (window.confirm(`Delete project “${p.name}”, its extracted memories and graph? Import history keeps the source so you can re-import the same file fresh. Shared records are preserved.`)) onDeleteProject(p.id); }}>
                    <Trash2 size={14} /> Delete</Btn>
                </div>
                <section aria-label={`Memories in ${p.name}`}>
                  <h3 className="text-xs tracking-[0.14em] text-[#93a4c4] uppercase">Extracted memories</h3>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {memories.map((m) => m && <button key={m.id} type="button" onClick={() => api.openRecord(m.id)}
                      className="cursor-pointer rounded-full border border-white/12 px-3 py-1.5 text-xs text-[#d5e1fa] hover:border-[#8ab4ff]/60">
                      {m.title}{m.category ? ` · ${m.category}` : ''}</button>)}
                  </div>
                </section>
                <section aria-label={`Relationships in ${p.name}`}>
                  <h3 className="text-xs tracking-[0.14em] text-[#93a4c4] uppercase">Relationships</h3>
                  {edges.length === 0 ? <p className="mt-2 text-sm text-[#7d90b5]">None stored.</p>
                    : <ul className="mt-2 space-y-1.5">{edges.map((e) => {
                        const from = data.nodes.find((n) => n.id === e.fromNodeId);
                        const to = data.nodes.find((n) => n.id === e.toNodeId);
                        return <li key={e.id} className="flex flex-wrap items-center gap-2 text-sm text-[#c6d4f2]">
                          <span>{from?.label ?? '?'}</span><span className="text-xs text-[#5d6f92]">—{e.label}→</span><span>{to?.label ?? '?'}</span>
                          <span className="text-xs text-[#5d6f92]">{e.category} · {Math.round(e.confidence * 100)}%{e.crossProject ? ' · cross-project' : ''}</span>
                          {e.evidence && <span className="w-full truncate text-xs text-[#5d6f92]" title={e.evidence}>“{e.evidence}”</span>}
                          <button type="button" onClick={() => onDismissEdge(e.id)} className="cursor-pointer text-xs text-[#7d90b5] hover:text-white">dismiss</button>
                          <button type="button" onClick={() => onRemoveEdge(e.id)} className="cursor-pointer text-xs text-rose-300/80 hover:text-rose-200">remove</button>
                        </li>; })}</ul>}
                </section>
              </div>}
            </li>;
          })}
        </ul>}
    {source && <div className="animate-fade fixed inset-0 z-[70] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      role="dialog" aria-modal="true" aria-label={`Source document ${source.fileName}`}>
      <div className="glass animate-rise max-h-[88dvh] w-full max-w-2xl overflow-y-auto rounded-3xl p-6">
        <div className="flex items-start justify-between gap-4">
          <div><h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-white">{source.fileName}</h2>
          <p className="mt-1 text-xs text-[#7d90b5]">Original preserved · hash {source.contentHash.slice(0, 12)}… · v{source.version}</p></div>
          <button type="button" aria-label="Close" onClick={() => setSourceId(null)} className="cursor-pointer text-[#93a4c4] hover:text-white"><X size={18} /></button>
        </div>
        <pre className="mt-4 text-sm leading-relaxed whitespace-pre-wrap text-[#d5e1fa]">{source.text}</pre>
      </div>
    </div>}
  </div>;
}

export function WorkspaceSettings({ data, registry, onSwitch, onCreate, onDelete, onResumeJob, onExportWorkspace }: {
  data: V4WorkspaceData; registry: WorkspaceRegistry;
  onSwitch: (id: string) => void; onCreate: (name: string) => void; onDelete: (id: string) => void;
  onResumeJob: (job: ImportJob) => void; onExportWorkspace: () => void;
}) {
  const [name, setName] = useState('');
  const usage = usageSummary(data);
  const pending = data.jobs.filter((j) => j.stage === 'pending' || j.stage === 'failed' || j.stage === 'cancelled');
  return <section className="mb-10 space-y-8" aria-label="Workspace and AI settings">
    <div>
      <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-white">Workspace</h2>
      <p className="mt-1 text-sm text-[#93a4c4]">Every workspace is an isolated universe. Data never crosses between workspaces.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {registry.workspaces.map((w: Workspace) => <span key={w.id} className="flex items-center gap-1">
          <button type="button" onClick={() => onSwitch(w.id)} aria-current={w.id === data.workspace.id || undefined}
            className={`cursor-pointer rounded-full border px-4 py-2 text-sm ${w.id === data.workspace.id ? 'border-[#8ab4ff]/70 bg-[#8ab4ff]/10 text-white' : 'border-white/12 text-[#93a4c4] hover:text-white'}`}>
            {w.name}{w.private ? ' · private' : ''}</button>
          {registry.workspaces.length > 1 && w.id !== data.workspace.id &&
            <button type="button" aria-label={`Delete workspace ${w.name}`}
              onClick={() => { if (window.confirm(`Delete workspace “${w.name}” and all its data?`)) onDelete(w.id); }}
              className="cursor-pointer text-[#5d6f92] hover:text-rose-300"><Trash2 size={14} /></button>}
        </span>)}
      </div>
      <form className="mt-4 flex max-w-md gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { onCreate(name.trim()); setName(''); } }}>
        <input value={name} onChange={(e) => setName(e.target.value)} aria-label="New workspace name"
          placeholder="New workspace name…" className={inputCls + ' rounded-full px-5'} />
        <Btn primary submit disabled={!name.trim()}>Create</Btn>
      </form>
      <div className="mt-4"><Btn onClick={onExportWorkspace}>Export this workspace (JSON)</Btn></div>
    </div>
    <div>
      <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-white">AI usage</h2>
      <p className="mt-1 text-sm text-[#93a4c4]">Browsing, searching and rendering never call Gemini. Analysis runs once per new document; duplicates reuse cache.
        IMSA tracks its own usage below — Google does not expose an exact remaining free-tier quota, so none is invented here.</p>
      <dl className="mt-4 grid max-w-lg grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        {[['Requests today', usage.todayRequests], ['Requests total', usage.totalRequests],
          ['Tokens today', usage.todayTokens.toLocaleString()], ['Tokens total', usage.totalTokens.toLocaleString()]]
          .map(([k, v]) => <div key={k as string} className="rounded-2xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
            <dt className="text-xs text-[#7d90b5]">{k}</dt><dd className="mt-1 text-lg font-semibold text-white">{v}</dd></div>)}
      </dl>
      {usage.lastError && <p className="mt-3 text-sm text-amber-200/90">Last AI error: {usage.lastError.code ?? 'unavailable'} · {usage.lastError.at.slice(0, 10)}</p>}
      <p className="mt-3 max-w-2xl text-xs leading-relaxed text-[#7d90b5]">{GEMINI_DISCLOSURE}</p>
    </div>
    <div>
      <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-white">Import history</h2>
      {data.jobs.length === 0 ? <p className="mt-2 text-sm text-[#7d90b5]">No imports yet in this workspace.</p>
        : <ul className="mt-3 divide-y divide-white/[0.06]">{[...data.jobs].reverse().slice(0, 20).map((j) =>
            <li key={j.id} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
              <FileText size={14} className="text-[#8ab4ff]" />
              <span className="min-w-0 flex-1 truncate text-[#d5e1fa]">{j.fileName}</span>
              <span className="text-xs text-[#5d6f92]">{j.mode} · {j.stage} · attempts {j.attempts}</span>
              {j.error && <span className="w-full text-xs text-amber-200/80">{j.error}</span>}
            </li>)}</ul>}
      {pending.length > 0 && <div className="mt-4 space-y-2">
        <p className="text-sm text-[#aebfdd]">Pending imports are preserved and resumable — nothing was lost.</p>
        {pending.map((j) => <div key={j.id} className="flex items-center gap-3 text-sm">
          <span className="min-w-0 flex-1 truncate text-[#d5e1fa]">{j.fileName}</span>
          <Btn onClick={() => onResumeJob(j)}><RefreshCw size={14} /> Retry</Btn>
        </div>)}
      </div>}
    </div>
  </section>;
}

/* ------------------------------------------------------------------ */
/* Import Centre — permanent, mode-independent import home.            */
/* Mode selects the analysis engine only; import always works.         */
/* ------------------------------------------------------------------ */

export function ImportCentre({ api, data, mode, busy, stage, onStartImport, onOpenProject,
  onDeleteProject, onReanalyse, onImportRevised, onRetryJob, onReimportJob, onDeleteJob }: {
  api: Api; data: V4WorkspaceData; mode: AppMode; busy: boolean; stage: string;
  onStartImport: (files: PendingFile[]) => void;
  onOpenProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onReanalyse: (id: string) => void;
  onImportRevised: (id: string, file: File) => void;
  onRetryJob: (job: ImportJob) => void;
  onReimportJob: (job: ImportJob) => void;
  onDeleteJob: (job: ImportJob) => void;
}) {
  const [selected, setSelected] = useState<PendingFile[]>([]);
  const [consent, setConsent] = useState(false);
  const [drag, setDrag] = useState(false);
  const [notice, setNotice] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);
  const revisedRef = useRef<HTMLInputElement | null>(null);
  const revisedFor = useRef<string | null>(null);

  const addFiles = async (list: FileList | File[]) => {
    const files = [...list];
    const txt = files.filter((f) => f.name.toLowerCase().endsWith('.txt'));
    setNotice(txt.length < files.length
      ? 'Only .txt project files are imported here; other formats live in Memories → Imports.'
      : '');
    if (!txt.length) return;
    const pending: PendingFile[] = [];
    for (const f of txt) pending.push({ name: f.name, size: f.size, text: await f.text() });
    setSelected((cur) => [...cur, ...pending]);
  };

  const status = busy
    ? (stage || `${analysisEngineLabel(mode)}…`)
    : selected.length
      ? `File selected — ready to import (${analysisEngineLabel(mode).toLowerCase()})`
      : 'Ready to import';
  const needsConsent = mode === 'gemini';
  const canStart = selected.length > 0 && !busy && (!needsConsent || consent);
  const sourceById = new Map(data.sources.map((x) => [x.id, x]));

  return <div>
    <Header kicker="universal project import" title="Import Centre"
      sub={`Import works in both modes — ${modeLabel(mode)} decides how documents are analysed, never whether you can import. Currently: ${analysisEngineLabel(mode).toLowerCase()}.`} />

    <section aria-label="Import new projects" className="rounded-3xl border border-white/[0.08] bg-white/[0.02] p-5">
      <h2 className="flex items-center gap-2 font-semibold text-white"><Inbox size={17} className="text-[#8ab4ff]" /> Import new projects</h2>
      <p className="mt-1 flex items-center gap-1.5 text-sm text-[#93a4c4]">
        {mode === 'gemini' ? <Sparkles size={14} className="text-[#8ab4ff]" /> : <ShieldCheck size={14} className="text-[#8ab4ff]" />}
        Analysis engine: <strong className="text-white">{mode === 'gemini' ? 'Gemini API' : 'Local (offline)'}</strong>
        <span className="text-[#5d6f92]">· switch mode in the top bar to change engine</span>
      </p>
      <input ref={fileRef} type="file" accept=".txt,text/plain" multiple className="hidden"
        aria-label="Choose TXT project files"
        onChange={(e) => {
          const files = e.target.files ? [...e.target.files] : [];
          e.target.value = ''; // reset so the same file can be selected again
          if (files.length) void addFiles(files);
        }} />
      <input ref={revisedRef} type="file" accept=".txt,text/plain" className="hidden"
        aria-label="Choose revised TXT file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f && revisedFor.current) onImportRevised(revisedFor.current, f);
        }} />
      <div role="button" tabIndex={0} aria-label="Drop TXT project files here"
        onClick={() => fileRef.current?.click()}
        onKeyDown={(e) => { if (e.key === 'Enter') fileRef.current?.click(); }}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) void addFiles(e.dataTransfer.files); }}
        className={`mt-4 cursor-pointer rounded-3xl border border-dashed px-6 py-8 text-center transition ${drag ? 'border-[#8ab4ff] bg-[#8ab4ff]/10' : 'border-white/15 hover:border-white/35'}`}>
        <Upload size={22} className="mx-auto text-[#8ab4ff]" />
        <p className="mt-2 text-sm font-medium text-white">Drop .txt project files here, or click to choose</p>
        <p className="mt-1 text-xs text-[#7d90b5]">Multiple files supported · originals preserved · duplicates detected by content hash ·
          re-importing a file whose project was deleted always works</p>
      </div>
      {notice && <p role="status" className="mt-3 text-sm text-amber-200/90">{notice}</p>}
      {selected.length > 0 && <ul className="mt-4 space-y-1.5" aria-label="Selected files">
        {selected.map((f, i) => <li key={`${f.name}-${i}`} className="flex items-center gap-2 text-sm text-[#d5e1fa]">
          <FileText size={15} className="text-[#8ab4ff]" />
          <span className="min-w-0 flex-1 truncate">{f.name}</span>
          <span className="text-xs text-[#5d6f92]">{Math.max(1, Math.round(f.size / 1024))} KB</span>
          <button type="button" aria-label={`Remove ${f.name}`} disabled={busy}
            onClick={() => setSelected((cur) => cur.filter((_, j) => j !== i))}
            className="cursor-pointer text-[#7d90b5] hover:text-white disabled:opacity-40"><X size={14} /></button>
        </li>)}
      </ul>}
      {needsConsent && <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-2xl border border-amber-300/25 bg-amber-400/[0.06] px-4 py-3">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)}
          aria-label="Consent to Gemini analysis" className="mt-0.5 h-4 w-4 shrink-0 accent-[#8ab4ff]" />
        <span className="text-xs leading-relaxed text-amber-100/90">{GEMINI_DISCLOSURE} I understand and consent to sending these documents for Gemini analysis.</span>
      </label>}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Btn primary disabled={!canStart} onClick={() => { onStartImport(selected); setSelected([]); }}>
          <Upload size={15} /> Start Import</Btn>
        <p role="status" className="flex items-center gap-2 text-sm text-[#aebfdd]">
          {busy && <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#8ab4ff]" />}{status}</p>
      </div>
      {needsConsent && selected.length > 0 && !consent && !busy &&
        <p className="mt-2 text-xs text-[#7d90b5]">Tick the consent box to enable Start Import, or switch to Offline Mode for local analysis.</p>}
    </section>

    <section aria-label="Import history" className="mt-8">
      <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-white">Import history</h2>
      {data.jobs.length === 0
        ? <p className="mt-2 text-sm text-[#7d90b5]">No imports yet in this workspace.</p>
        : <ul className="mt-3 divide-y divide-white/[0.06]">
            {[...data.jobs].reverse().map((j) => {
              const hasSource = sourceById.has(j.sourceDocId);
              const retryable = j.stage === 'pending' || j.stage === 'failed' || j.stage === 'cancelled';
              const statusLabel = j.stage === 'completed' ? 'Completed'
                : retryable ? 'Failed — retry available' : j.stage.replace(/-/g, ' ');
              return <li key={j.id} className="py-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <FileText size={14} className="shrink-0 text-[#8ab4ff]" />
                  <span className="min-w-0 flex-1 truncate font-medium text-[#d5e1fa]">{j.fileName}</span>
                  <span className="text-xs text-[#5d6f92]">{j.createdAt.slice(0, 10)} · {j.mode === 'gemini' ? 'Gemini' : 'Offline'} · {statusLabel}</span>
                  {retryable && hasSource && <Btn onClick={() => onRetryJob(j)}><RefreshCw size={13} /> Retry</Btn>}
                  {!retryable && hasSource && <Btn onClick={() => onReimportJob(j)}>Re-import</Btn>}
                  <Btn danger onClick={() => {
                    if (window.confirm(`Delete the import-history entry for “${j.fileName}”? The project itself is not deleted.`)) onDeleteJob(j);
                  }}><Trash2 size={13} /> Delete</Btn>
                </div>
                {j.error && <p className="mt-1 pl-6 text-xs text-amber-200/85">{j.error}</p>}
              </li>;
            })}
          </ul>}
    </section>

    <section aria-label="Imported projects" className="mt-8">
      <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-white">Imported projects</h2>
      {data.projects.length === 0
        ? <p className="mt-2 text-sm text-[#7d90b5]">No imported projects yet — your universe begins with the first import above.</p>
        : <ul className="mt-3 divide-y divide-white/[0.06]">
            {data.projects.map((p) => <li key={p.id} className="flex flex-wrap items-center gap-2 py-3">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#8ab4ff]" />
              <button type="button" onClick={() => onOpenProject(p.id)}
                className="min-w-0 flex-1 cursor-pointer truncate text-left text-[15px] font-semibold text-white hover:text-[#8ab4ff]">{p.name}</button>
              <span className="text-xs text-[#5d6f92]">v{p.version} · updated {p.updatedAt.slice(0, 10)}</span>
              <Btn onClick={() => onOpenProject(p.id)}><FolderOpen size={13} /> Open</Btn>
              <Btn onClick={() => { revisedFor.current = p.id; revisedRef.current?.click(); }}>Update</Btn>
              <Btn onClick={() => onReanalyse(p.id)}><RefreshCw size={13} /> Reanalyse</Btn>
              <Btn danger onClick={() => {
                if (window.confirm(`Delete project “${p.name}”, its extracted memories and graph? Import history keeps the source so you can re-import the same file fresh. Shared records are preserved.`)) onDeleteProject(p.id);
              }}><Trash2 size={13} /> Delete</Btn>
            </li>)}
          </ul>}
      <p className="mt-4 text-xs text-[#5d6f92]">Signed in to workspace “{data.workspace.name}” · {api.state.records.filter((r) => !r.deletedAt).length} active memories</p>
    </section>
  </div>;
}
