import { useMemo, useRef, useState, type ChangeEvent, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import {
  Atom, Archive, Brain, Check, ChevronRight, Download, FileUp, FlaskConical, FolderKanban,
  GitBranch, History, Inbox, Layers, Lightbulb, Link2, ListTodo, Orbit, Plus, RotateCcw,
  Search, Settings, Sparkles, Trash2, Upload, Vault, X,
} from 'lucide-react';
import { newId } from '../types';
import {
  LIFECYCLE, RECORD_META, STATUS_LABEL, answerQuestion, blankRecord, collisionDetails,
  convertIdeaToProject, recordProgress, searchRecords, updateRecord,
  type BrainstormSession, type ImsaState, type KnowledgeRecord, type LifecycleStatus, type RecordType,
} from '../lib/v2';
import { extractFromText, ingestFile } from '../lib/ingest';
import { findCollisionPairs, generateCollision } from '../lib/collision';
import { recordToThought } from '../lib/adapter';
import type { AppMode } from '../lib/mode';

export type SectionId = 'overview' | 'vault' | 'projects' | 'lab' | 'intelligence' | 'tracker' | 'spatial' | 'imports' | 'settings';
export const SECTIONS: Array<{ id: SectionId; label: string; icon: ReactNode }> = [
  { id: 'overview', label: 'Overview', icon: <Layers size={17} /> },
  { id: 'vault', label: 'Innovation Vault', icon: <Vault size={17} /> },
  { id: 'projects', label: 'Project Archive', icon: <FolderKanban size={17} /> },
  { id: 'lab', label: 'Brainstorming Laboratory', icon: <FlaskConical size={17} /> },
  { id: 'intelligence', label: 'IMSA Intelligence', icon: <Brain size={17} /> },
  { id: 'tracker', label: 'Execution Tracker', icon: <ListTodo size={17} /> },
  { id: 'spatial', label: 'Spatial Universe', icon: <Orbit size={17} /> },
  { id: 'imports', label: 'Knowledge Imports', icon: <Inbox size={17} /> },
  { id: 'settings', label: 'Settings and Backups', icon: <Settings size={17} /> },
];

export interface Api {
  mode: AppMode;
  state: ImsaState;
  commit: (next: ImsaState) => void;
  toast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  openRecord: (id: string) => void;
  editRecord: (r: KnowledgeRecord) => void;
  createRecord: (type: RecordType) => void;
  go: (s: SectionId) => void;
  requestStatus: (r: KnowledgeRecord, next: LifecycleStatus) => void;
}

export const active = (s: ImsaState) => s.records.filter((r) => !r.deletedAt);
export function download(name: string, text: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}
export function Btn({ children, onClick, primary, danger, disabled, title, submit }: {
  children: ReactNode; onClick?: () => void; primary?: boolean; danger?: boolean; disabled?: boolean; title?: string; submit?: boolean;
}) {
  return <button type={submit ? 'submit' : 'button'} title={title} disabled={disabled} onClick={onClick}
    className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${primary ? 'bg-[#8ab4ff] font-semibold text-[#05070f] hover:brightness-110' : danger ? 'border border-rose-400/40 text-rose-200 hover:bg-rose-500/10' : 'border border-white/15 text-[#c6d4f2] hover:border-white/40 hover:text-white'}`}>{children}</button>;
}
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block"><span className="mb-1.5 block text-[11px] font-medium tracking-[0.14em] text-[#93a4c4] uppercase">{label}</span>{children}</label>;
}
export const inputCls = 'w-full rounded-2xl border border-white/12 bg-white/[0.04] px-3.5 py-2.5 text-sm text-white placeholder:text-[#5d6f92] focus:border-[#8ab4ff]/70';
export function Badge({ children, color }: { children: ReactNode; color?: string }) {
  return <span className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
    style={{ color: color ?? '#aebfdd', borderColor: `${color ?? '#8ab4ff'}55`, background: `${color ?? '#8ab4ff'}12` }}>{children}</span>;
}
export function Header({ kicker, title, sub, actions }: { kicker: string; title: string; sub: string; actions?: ReactNode }) {
  return <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
    <div><p className="font-[family-name:var(--font-serif)] text-lg text-[#f2c879] italic">{kicker}</p>
      <h2 className="font-[family-name:var(--font-display)] text-3xl font-semibold tracking-tight text-white sm:text-4xl">{title}</h2>
      <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[#93a4c4]">{sub}</p></div>
    {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
  </div>;
}
function Empty({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return <div className="rounded-3xl border border-dashed border-white/15 bg-white/[0.02] px-6 py-12 text-center">
    <p className="font-[family-name:var(--font-serif)] text-2xl text-[#c9d6f2] italic">{title}</p>
    <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#7d90b5]">{body}</p>
    {action && <div className="mt-5 flex justify-center gap-2">{action}</div>}</div>;
}
export function RecordCard({ api, record }: { api: Api; record: KnowledgeRecord }) {
  const meta = RECORD_META[record.type];
  const rel = api.state.links.filter((l) => l.sourceId === record.id || l.targetId === record.id).length;
  return <article className="group rounded-3xl border border-white/[0.08] bg-white/[0.03] p-5 transition hover:border-[#8ab4ff]/40 hover:bg-white/[0.045]">
    <div className="flex flex-wrap items-center gap-2">
      <Badge color={meta.color}>{meta.label}</Badge><Badge>{STATUS_LABEL[record.status]}</Badge>
      {record.category && <span className="text-[11px] text-[#5d6f92]">{record.category}</span>}
      <span className="ml-auto text-[11px] text-[#5d6f92]">{rel} links</span>
    </div>
    <button type="button" onClick={() => api.openRecord(record.id)} className="mt-3 block w-full cursor-pointer text-left">
      <h3 className="text-lg leading-snug font-semibold text-white group-hover:text-[#cfe0ff]">{record.title}</h3>
      <p className="mt-1.5 line-clamp-3 text-sm leading-relaxed text-[#93a4c4]">{record.body || record.problem || 'No description yet.'}</p>
    </button>
    {record.nextAction && <p className="mt-3 rounded-2xl bg-[#f2c879]/[0.07] px-3 py-2 text-xs text-[#f3e5c3]">Next: {record.nextAction}</p>}
    <div className="mt-4 flex flex-wrap gap-1.5">{record.tags.slice(0, 6).map((t) => <span key={t} className="text-[11px] text-[#5d6f92]">#{t}</span>)}</div>
    <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/[0.06]"><div className="h-full rounded-full" style={{ width: `${recordProgress(api.state, record)}%`, background: meta.color }} /></div>
  </article>;
}

export function Overview({ api }: { api: Api }) {
  const records = active(api.state);
  const pending = api.state.importQueue.filter((c) => c.status === 'pending').length;
  const recent = [...records].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5);
  const next = records.filter((r) => r.nextAction && r.status !== 'completed').slice(0, 4);
  const totals: Array<[string, string]> = [
    [String(records.length), 'memories'],
    [String(api.state.links.length), 'connections'],
    [String(pending), 'imports awaiting approval'],
    ['Local', 'IndexedDB · offline-ready'],
  ];
  return <div className="mx-auto max-w-4xl">
    <Header kicker="a quiet summary — the Universe is home" title="Dashboard"
      sub="Totals, recent memories and system status. Nothing here needs attention unless you choose it."
      actions={<Btn onClick={() => api.go('spatial')}><Orbit size={16} /> Enter universe</Btn>} />
    <div className="grid grid-cols-2 gap-8 lg:grid-cols-4">
      {totals.map(([value, label]) => <div key={label}>
        <p className="font-[family-name:var(--font-display)] text-4xl font-semibold text-white">{value}</p>
        <p className="mt-1 text-xs text-[#93a4c4]">{label}</p></div>)}
    </div>
    <h3 className="mt-12 text-sm font-medium tracking-[0.14em] text-[#93a4c4] uppercase">Recently added / tended</h3>
    {recent.length ? <ul className="mt-2 divide-y divide-white/[0.06]">{recent.map((r) =>
      <li key={r.id}><button type="button" onClick={() => api.openRecord(r.id)}
        className="flex w-full cursor-pointer items-center gap-3 py-3.5 text-left">
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: RECORD_META[r.type].color }} />
        <span className="min-w-0 flex-1"><span className="block truncate font-medium text-white">{r.title}</span>
          <span className="block text-xs text-[#7d90b5]">{RECORD_META[r.type].label} · {STATUS_LABEL[r.status]}</span></span>
        <span className="text-xs text-[#5d6f92]">{r.updatedAt.slice(0, 10)}</span></button></li>)}</ul>
      : <Empty title="An empty universe" body="Capture your first memory or import a conversation. Originals are preserved."
          action={<Btn primary onClick={() => api.createRecord('idea')}>Capture first memory</Btn>} />}
    {next.length > 0 && <>
      <h3 className="mt-10 text-sm font-medium tracking-[0.14em] text-[#93a4c4] uppercase">Next actions</h3>
      <ul className="mt-3 space-y-2">{next.map((r) => <li key={r.id}>
        <button type="button" onClick={() => api.openRecord(r.id)} className="flex w-full cursor-pointer items-center gap-2 text-left text-sm">
          <ChevronRight size={15} className="shrink-0 text-[#8ab4ff]" />
          <span className="text-white">{r.title}</span><span className="truncate text-[#93a4c4]">— {r.nextAction}</span>
        </button></li>)}</ul></>}
    <p className="mt-12 text-xs leading-relaxed text-[#5d6f92]">
      System status: {records.length} active records · {api.state.sources.length} preserved sources ·
      {' '}{api.state.records.filter((r) => r.deletedAt).length} in trash · storage is local to this browser;
      export a backup from Settings to move it.</p>
  </div>;
}

function RecordBrowser({ api, mode }: { api: Api; mode: 'vault' | 'projects' }) {
  const [q, setQ] = useState(''); const [status, setStatus] = useState<'all' | LifecycleStatus>('all');
  const [type, setType] = useState<'all' | RecordType>(mode === 'projects' ? 'project' : 'all');
  const [category, setCategory] = useState('all');
  const pool = active(api.state).filter((r) => mode === 'projects' ? r.type === 'project' : true);
  const categories = [...new Set(pool.map((r) => r.category).filter(Boolean))].sort();
  const list = searchRecords(pool, q).filter((r) =>
    (status === 'all' || r.status === status) && (type === 'all' || r.type === type) &&
    (category === 'all' || r.category === category));
  return <div>
    <Header kicker={mode === 'vault' ? 'iron memory' : 'executed and ongoing work'}
      title={mode === 'vault' ? 'Innovation Vault' : 'Project Archive'}
      sub={mode === 'vault' ? 'Every idea, technology, experiment, decision and document — originals preserved, versions kept, relationships explicit.'
        : 'Complete project memory: objective, stack, hardware, milestones, failures, lessons and reusable components.'}
      actions={<Btn primary onClick={() => api.createRecord(mode === 'projects' ? 'project' : 'idea')}><Plus size={16} /> {mode === 'projects' ? 'New project' : 'Capture idea'}</Btn>} />
    <div className="mb-5 flex flex-wrap gap-2">
      <div className="flex min-w-56 flex-1 items-center gap-2 rounded-full border border-white/12 bg-white/[0.04] px-4">
        <Search size={15} className="text-[#7d90b5]" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search records…" aria-label="Search records" className="min-w-0 flex-1 bg-transparent py-2.5 text-sm text-white placeholder:text-[#5d6f92]" /></div>
      <select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={inputCls + ' w-auto rounded-full'}>
        <option value="all">All statuses</option>{LIFECYCLE.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>
      {mode === 'vault' && <select aria-label="Filter by type" value={type} onChange={(e) => setType(e.target.value as typeof type)} className={inputCls + ' w-auto rounded-full'}>
        <option value="all">All types</option>{(Object.keys(RECORD_META) as RecordType[]).map((t) => <option key={t} value={t}>{RECORD_META[t].plural}</option>)}</select>}
      <select aria-label="Filter by category" value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls + ' w-auto rounded-full'}>
        <option value="all">All categories</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}</select>
    </div>
    {list.length ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{list.map((r) => <RecordCard key={r.id} api={api} record={r} />)}</div>
      : <Empty title="Nothing here yet" body="No records match. Capture one, import knowledge, or clear the filters."
        action={<><Btn primary onClick={() => api.createRecord(mode === 'projects' ? 'project' : 'idea')}>Create record</Btn><Btn onClick={() => { setQ(''); setStatus('all'); setCategory('all'); if (mode === 'vault') setType('all'); }}>Clear filters</Btn></>} />}
  </div>;
}
export const VaultSection = ({ api }: { api: Api }) => <RecordBrowser api={api} mode="vault" />;
export const ProjectsSection = ({ api }: { api: Api }) => <RecordBrowser api={api} mode="projects" />;

const csv = (s: string) => [...new Set(s.split(',').map((x) => x.trim()).filter(Boolean))].slice(0, 24);
async function filesToAttachments(files: FileList | null, toast: Api['toast']) {
  const out: KnowledgeRecord['attachments'] = [];
  for (const file of [...(files ?? [])].slice(0, 8)) {
    if (file.size > 3_000_000) { toast(`“${file.name}” is over the 3 MB attachment limit and was skipped.`, 'error'); continue; }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = reject; r.readAsDataURL(file);
    });
    out.push({ id: newId('att'), name: file.name, mime: file.type, size: file.size, dataUrl, createdAt: new Date().toISOString() });
  }
  return out;
}

export function RecordForm({ api, initial, onClose }: { api: Api; initial: KnowledgeRecord; onClose: () => void }) {
  const [r, setR] = useState<KnowledgeRecord>(initial);
  const [error, setError] = useState('');
  const set = <K extends keyof KnowledgeRecord>(k: K, v: KnowledgeRecord[K]) => setR((c) => ({ ...c, [k]: v }));
  const isNew = !api.state.records.some((x) => x.id === r.id);
  const save = () => {
    if (!r.title.trim()) { setError('A title is required.'); return; }
    if (r.status === 'completed' && !r.completedConfirmedAt) {
      onClose(); api.requestStatus({ ...r, status: initial.status }, 'completed');
      // Persist the edit first without the unconfirmed completion.
      const safe = isNew ? { ...r, status: 'testing' as LifecycleStatus } : updateRecord(initial, { ...r, status: initial.status });
      api.commit({ ...api.state, records: isNew ? [...api.state.records, safe] : api.state.records.map((x) => x.id === safe.id ? safe : x) });
      return;
    }
    const saved = isNew
      ? { ...r, originalDescription: r.originalDescription || r.body, history: [{ id: newId('hist'), at: new Date().toISOString(), kind: 'created', text: 'Record created.' }] }
      : updateRecord(initial, r, 'Edited record');
    api.commit({ ...api.state, records: isNew ? [...api.state.records, saved] : api.state.records.map((x) => x.id === saved.id ? saved : x) });
    api.toast(isNew ? `“${saved.title}” saved to Iron Memory.` : `“${saved.title}” updated; previous version kept.`);
    onClose(); api.openRecord(saved.id);
  };
  const text = (label: string, k: keyof KnowledgeRecord, rows = 3, ph = '') => (
    <Field label={label}><textarea rows={rows} value={String(r[k] ?? '')} placeholder={ph}
      onChange={(e) => set(k, e.target.value as never)} className={inputCls} /></Field>);
  const line = (label: string, k: keyof KnowledgeRecord, ph = '') => (
    <Field label={label}><input value={String(r[k] ?? '')} placeholder={ph}
      onChange={(e) => set(k, e.target.value as never)} className={inputCls} /></Field>);
  return <div className="animate-fade fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={isNew ? 'Create record' : 'Edit record'} onClick={onClose}>
    <div onClick={(e) => e.stopPropagation()} className="glass animate-rise max-h-[94dvh] w-full max-w-3xl overflow-y-auto rounded-t-3xl p-6 imsa-scroll sm:rounded-3xl">
      <div className="mb-5 flex items-start justify-between gap-4">
        <div><p className="font-[family-name:var(--font-serif)] text-lg text-[#f2c879] italic">iron memory</p>
          <h2 className="font-[family-name:var(--font-display)] text-2xl font-semibold text-white">{isNew ? 'New record' : 'Edit record'}</h2></div>
        <button type="button" aria-label="Close" onClick={onClose} className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/12 text-[#aebfdd] hover:text-white"><X size={17} /></button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">{line('Title', 'title', 'Name the idea, project or discovery')}</div>
        <Field label="Type"><select value={r.type} onChange={(e) => set('type', e.target.value as RecordType)} className={inputCls}>
          {(Object.keys(RECORD_META) as RecordType[]).map((t) => <option key={t} value={t}>{RECORD_META[t].label}</option>)}</select></Field>
        <Field label="Lifecycle status"><select value={r.status} onChange={(e) => set('status', e.target.value as LifecycleStatus)} className={inputCls}>
          {LIFECYCLE.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></Field>
        {line('Category', 'category', 'e.g. climate sensing')}
        <Field label="Tags (comma separated)"><input value={r.tags.join(', ')} onChange={(e) => set('tags', csv(e.target.value))} className={inputCls} placeholder="sensors, himalaya" /></Field>
        <div className="sm:col-span-2">{text('Description', 'body', 4, 'The substance. Original wording is preserved separately on first save.')}</div>
        {text('Problem statement', 'problem')}{text('Proposed solution', 'solution')}
        {text('Technical requirements', 'technicalRequirements')}{text('Objective', 'objective')}
        {line('Languages', 'languages', 'TypeScript, Python')}{line('Frameworks', 'frameworks', 'React, Three.js')}
        {line('Hardware components', 'hardware', 'ESP32, DHT11')}{line('Dependencies', 'dependencies')}
        {text('System architecture', 'architecture')}{text('Technical specifications', 'specifications')}
        {text('Final outcome', 'outcome')}{text('What worked', 'whatWorked')}
        {text('What failed', 'whatFailed')}{text('Lessons learned', 'lessons')}
        {text('Future improvements', 'futureImprovements')}{text('Reusable components', 'reusableComponents')}
        {line('Next action', 'nextAction', 'The single next step')}
        <Field label="Progress %"><input type="number" min={0} max={100} value={r.progress}
          onChange={(e) => set('progress', Math.min(100, Math.max(0, Number(e.target.value) || 0)))} className={inputCls} /></Field>
        <Field label="Start date"><input type="date" value={r.startDate} onChange={(e) => set('startDate', e.target.value)} className={inputCls} /></Field>
        <Field label="Completion date"><input type="date" value={r.completionDate} onChange={(e) => set('completionDate', e.target.value)} className={inputCls} /></Field>
        <div className="sm:col-span-2"><Field label="Source code links (one per line)">
          <textarea rows={2} value={r.sourceCodeLinks.join('\n')} onChange={(e) => set('sourceCodeLinks', e.target.value.split('\n').map((x) => x.trim()).filter(Boolean))} className={inputCls} placeholder="https://github.com/…" /></Field></div>
        <div className="sm:col-span-2"><Field label="Attachments (images/documents, max 3 MB each)">
          <input type="file" multiple className={inputCls} onChange={async (e) => {
            const files = e.target.files;
            e.target.value = ''; // reset so the same file can be selected again
            const added = await filesToAttachments(files, api.toast);
            if (added.length) setR((c) => ({ ...c, attachments: [...c.attachments, ...added] }));
          }} /></Field>
          {r.attachments.length > 0 && <p className="mt-2 text-xs text-[#93a4c4]">{r.attachments.map((a) => a.name).join(' · ')}</p>}</div>
      </div>
      {error && <p role="alert" className="mt-4 rounded-2xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</p>}
      <div className="mt-6 flex gap-3"><Btn onClick={onClose}>Cancel</Btn>
        <div className="flex-1"><Btn primary onClick={save}><Sparkles size={16} /> {isNew ? 'Save to Iron Memory' : 'Save new version'}</Btn></div></div>
    </div></div>;
}

export function QuickCapture({ api, onClose }: { api: Api; onClose: () => void }) {
  const [title, setTitle] = useState(''); const [body, setBody] = useState('');
  const [type, setType] = useState<RecordType>('idea'); const [tags, setTags] = useState('');
  return <div className="animate-fade fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label="Quick capture" onClick={onClose}>
    <form onClick={(e) => e.stopPropagation()} onSubmit={(e) => {
      e.preventDefault(); if (!title.trim()) return;
      const rec = blankRecord({ title: title.trim(), body: body.trim(), originalDescription: body.trim(), type, tags: csv(tags), status: 'captured',
        history: [{ id: newId('hist'), at: new Date().toISOString(), kind: 'captured', text: 'Quick captured.' }] });
      api.commit({ ...api.state, records: [...api.state.records, rec] });
      api.toast(`Captured “${rec.title}”.`); onClose(); api.openRecord(rec.id);
    }} className="glass animate-rise w-full max-w-xl rounded-t-3xl p-6 sm:rounded-3xl">
      <p className="font-[family-name:var(--font-serif)] text-lg text-[#f2c879] italic">quick capture</p>
      <h2 className="font-[family-name:var(--font-display)] text-2xl font-semibold text-white">Save it before it drifts</h2>
      <div className="mt-5 space-y-4">
        <Field label="Title"><input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} placeholder="The idea in one line" /></Field>
        <Field label="Notes"><textarea rows={4} value={body} onChange={(e) => setBody(e.target.value)} className={inputCls} placeholder="Problem, spark, context — original wording is preserved." /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type"><select value={type} onChange={(e) => setType(e.target.value as RecordType)} className={inputCls}>
            {(Object.keys(RECORD_META) as RecordType[]).map((t) => <option key={t} value={t}>{RECORD_META[t].label}</option>)}</select></Field>
          <Field label="Tags"><input value={tags} onChange={(e) => setTags(e.target.value)} className={inputCls} placeholder="comma, separated" /></Field>
        </div>
      </div>
      <div className="mt-6 flex gap-3"><Btn onClick={onClose}>Cancel</Btn>
        <button type="submit" disabled={!title.trim()} className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#8ab4ff] px-5 py-3 text-sm font-semibold text-[#05070f] disabled:opacity-40"><Plus size={16} /> Capture</button></div>
    </form></div>;
}

export function RecordDetail({ api, record, onClose }: { api: Api; record: KnowledgeRecord; onClose: () => void }) {
  const [relTarget, setRelTarget] = useState(''); const [relLabel, setRelLabel] = useState('');
  const related = api.state.links.filter((l) => l.sourceId === record.id || l.targetId === record.id)
    .map((l) => ({ link: l, other: api.state.records.find((r) => r.id === (l.sourceId === record.id ? l.targetId : l.sourceId)) }))
    .filter((x) => x.other && !x.other.deletedAt);
  const sources = api.state.sources.filter((s) => record.sourceRefs.includes(s.id));
  const tasks = api.state.tasks.filter((t) => t.recordId === record.id);
  const miles = api.state.milestones.filter((m) => m.recordId === record.id);
  const rows: Array<[string, string]> = [
    ['Problem', record.problem], ['Proposed solution', record.solution], ['Objective', record.objective],
    ['Technical requirements', record.technicalRequirements], ['Languages', record.languages],
    ['Frameworks', record.frameworks], ['Hardware', record.hardware], ['Dependencies', record.dependencies],
    ['Architecture', record.architecture], ['Specifications', record.specifications],
    ['Outcome', record.outcome], ['What worked', record.whatWorked], ['What failed', record.whatFailed],
    ['Lessons learned', record.lessons], ['Future improvements', record.futureImprovements],
    ['Reusable components', record.reusableComponents], ['Next action', record.nextAction],
  ].filter(([, v]) => v) as Array<[string, string]>;
  return <div className="animate-fade fixed inset-0 z-40 flex items-end justify-center bg-black/55 backdrop-blur-sm sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={record.title} onClick={onClose}>
    <aside onClick={(e) => e.stopPropagation()} className="glass animate-rise max-h-[94dvh] w-full max-w-3xl overflow-y-auto rounded-t-3xl p-6 imsa-scroll sm:rounded-3xl">
      <div className="flex flex-wrap items-center gap-2">
        <Badge color={RECORD_META[record.type].color}>{RECORD_META[record.type].label}</Badge>
        <Badge>{STATUS_LABEL[record.status]}</Badge>
        {record.category && <Badge>{record.category}</Badge>}
        <span className="text-[11px] text-[#5d6f92]">{record.id}</span>
        <button type="button" aria-label="Close record" onClick={onClose} className="ml-auto flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/12 text-[#aebfdd] hover:text-white"><X size={17} /></button>
      </div>
      <h2 className="mt-3 font-[family-name:var(--font-display)] text-3xl font-semibold tracking-tight text-white">{record.title}</h2>
      <p className="mt-1 text-xs text-[#5d6f92]">Created {record.createdAt.slice(0, 10)} · updated {record.updatedAt.slice(0, 10)} · progress {recordProgress(api.state, record)}%
        {record.startDate && ` · started ${record.startDate}`}{record.completionDate && ` · completed ${record.completionDate}`}</p>
      {record.body && <p className="mt-4 text-[15px] leading-relaxed whitespace-pre-wrap text-[#c9d6f2]">{record.body}</p>}
      {record.originalDescription && record.originalDescription !== record.body &&
        <section className="mt-4 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4"><h3 className="text-xs tracking-[0.14em] text-[#93a4c4] uppercase">Original description (preserved)</h3>
          <p className="mt-2 text-sm whitespace-pre-wrap text-[#aebfdd]">{record.originalDescription}</p></section>}
      <div className="mt-4 flex flex-wrap gap-1.5">{record.tags.map((t) => <span key={t} className="text-xs text-[#7d90b5]">#{t}</span>)}</div>
      <div className="mt-5 flex flex-wrap gap-2">
        <Btn primary onClick={() => api.editRecord(record)}>Edit</Btn>
        {record.type === 'idea' && <Btn onClick={() => {
          const p = convertIdeaToProject(record);
          api.commit({ ...api.state, records: api.state.records.map((r) => r.id === p.id ? p : r) });
          api.toast(`“${p.title}” is now a project — same identity, same history.`); api.go('projects');
        }}>Convert to project</Btn>}
        <Btn onClick={() => { onClose(); api.go('spatial'); }}>View in universe</Btn>
        <Btn onClick={() => api.go('tracker')}>Execution tracker</Btn>
        <Btn danger onClick={() => {
          const trashed = { ...record, deletedAt: new Date().toISOString() };
          api.commit({ ...api.state, records: api.state.records.map((r) => r.id === record.id ? trashed : r) });
          api.toast(`“${record.title}” moved to trash. Restore it in Settings and Backups.`, 'info'); onClose();
        }}><Trash2 size={15} /> Move to trash</Btn>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <span className="text-xs text-[#93a4c4]">Lifecycle:</span>
        <select aria-label="Change lifecycle status" value={record.status} className={inputCls + ' w-auto rounded-full py-1.5'}
          onChange={(e) => api.requestStatus(record, e.target.value as LifecycleStatus)}>
          {LIFECYCLE.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>
        {record.status === 'completed' && <span className="text-xs text-[#9fe8c1]">Completion confirmed {record.completedConfirmedAt?.slice(0, 10)}</span>}
      </div>
      {rows.length > 0 && <div className="mt-6 grid gap-3 sm:grid-cols-2">{rows.map(([k, v]) =>
        <section key={k} className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4">
          <h3 className="text-[11px] tracking-[0.14em] text-[#93a4c4] uppercase">{k}</h3>
          <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-wrap text-[#c9d6f2]">{v}</p></section>)}</div>}
      {record.sourceCodeLinks.length > 0 && <section className="mt-6"><h3 className="text-xs tracking-[0.14em] text-[#93a4c4] uppercase">Source code</h3>
        <ul className="mt-2 space-y-1">{record.sourceCodeLinks.map((u) => <li key={u}><a href={u} target="_blank" rel="noreferrer" className="text-sm break-all text-[#8ab4ff] underline-offset-2 hover:underline">{u}</a></li>)}</ul></section>}
      {record.attachments.length > 0 && <section className="mt-6"><h3 className="text-xs tracking-[0.14em] text-[#93a4c4] uppercase">Attachments</h3>
        <div className="mt-2 flex flex-wrap gap-3">{record.attachments.map((a) => <div key={a.id} className="max-w-44">
          {a.dataUrl && a.mime.startsWith('image/') && <img src={a.dataUrl} alt={a.name} className="max-h-36 rounded-2xl border border-white/10 object-cover" />}
          {a.dataUrl ? <a href={a.dataUrl} download={a.name} className="mt-1 block truncate text-xs text-[#8ab4ff] hover:underline">{a.name}</a>
            : <span className="text-xs text-[#93a4c4]">{a.name}</span>}</div>)}</div></section>}
      <section className="mt-6"><h3 className="flex items-center gap-2 text-xs tracking-[0.14em] text-[#93a4c4] uppercase"><Link2 size={13} /> Related records · {related.length}</h3>
        {related.length === 0 ? <p className="mt-2 text-sm text-[#7d90b5]">No stored relationships yet.</p>
          : <ul className="mt-2 space-y-1.5">{related.map(({ link, other }) => <li key={link.id} className="flex items-center gap-2 rounded-2xl border border-white/[0.07] bg-white/[0.02] px-3 py-2">
            <button type="button" onClick={() => api.openRecord(other!.id)} className="min-w-0 flex-1 cursor-pointer text-left text-sm text-white">{other!.title}
              {link.label && <span className="block truncate text-xs text-[#7d90b5] italic">{link.label}</span>}</button>
            <button type="button" aria-label={`Remove link to ${other!.title}`} onClick={() => api.commit({ ...api.state, links: api.state.links.filter((l) => l.id !== link.id) })}
              className="cursor-pointer rounded-full p-1.5 text-[#7d90b5] hover:text-rose-300"><X size={14} /></button></li>)}</ul>}
        <div className="mt-3 flex flex-wrap gap-2">
          <select aria-label="Related record" value={relTarget} onChange={(e) => setRelTarget(e.target.value)} className={inputCls + ' w-auto flex-1 rounded-full py-2'}>
            <option value="">Connect to…</option>
            {active(api.state).filter((r) => r.id !== record.id).map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}</select>
          <input value={relLabel} onChange={(e) => setRelLabel(e.target.value)} placeholder="relationship label" aria-label="Relationship label" className={inputCls + ' w-44 rounded-full py-2'} />
          <Btn disabled={!relTarget} onClick={() => {
            if (api.state.links.some((l) => [l.sourceId, l.targetId].sort().join() === [record.id, relTarget].sort().join())) { api.toast('Already connected.', 'info'); return; }
            api.commit({ ...api.state, links: [...api.state.links, { id: newId('link'), sourceId: record.id, targetId: relTarget, label: relLabel.trim(), createdAt: new Date().toISOString() }] });
            setRelTarget(''); setRelLabel(''); api.toast('Relationship stored.');
          }}>Connect</Btn></div></section>
      {(tasks.length > 0 || miles.length > 0) && <section className="mt-6 grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4"><h3 className="text-xs tracking-[0.14em] text-[#93a4c4] uppercase">Tasks</h3>
          <ul className="mt-2 space-y-1 text-sm text-[#c9d6f2]">{tasks.map((t) => <li key={t.id}>{t.status === 'done' ? '✓' : '○'} {t.title}{t.nextAction ? ' · next action' : ''}</li>)}</ul></div>
        <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4"><h3 className="text-xs tracking-[0.14em] text-[#93a4c4] uppercase">Milestones</h3>
          <ul className="mt-2 space-y-1 text-sm text-[#c9d6f2]">{miles.map((m) => <li key={m.id}>{m.done ? '✓' : '○'} {m.title} {m.date && <span className="text-[#5d6f92]">{m.date}</span>}</li>)}</ul></div></section>}
      {sources.length > 0 && <section className="mt-6"><h3 className="text-xs tracking-[0.14em] text-[#93a4c4] uppercase">Source provenance</h3>
        <ul className="mt-2 space-y-1.5">{sources.map((s) => <li key={s.id} className="rounded-2xl border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-sm text-[#c9d6f2]">
          {s.name} <span className="text-xs text-[#5d6f92]">· {s.kind} · extraction: {s.extractionStatus} · {s.provenance}</span></li>)}</ul></section>}
      <section className="mt-6"><h3 className="flex items-center gap-2 text-xs tracking-[0.14em] text-[#93a4c4] uppercase"><History size={13} /> Development history</h3>
        {record.history.length === 0 ? <p className="mt-2 text-sm text-[#7d90b5]">No history entries yet.</p>
          : <ol className="mt-2 space-y-1.5">{[...record.history].reverse().slice(0, 30).map((h) =>
            <li key={h.id} className="text-sm text-[#aebfdd]"><span className="text-[#5d6f92]">{h.at.slice(0, 10)}</span> · {h.text}</li>)}</ol>}</section>
      <section className="mt-6"><h3 className="text-xs tracking-[0.14em] text-[#93a4c4] uppercase">Version history · {record.versions.length}</h3>
        <ol className="mt-2 space-y-1.5">{[...record.versions].reverse().slice(0, 20).map((v) =>
          <li key={v.id} className="rounded-2xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-sm text-[#aebfdd]">
            <span className="text-[#5d6f92]">{v.at.slice(0, 10)}</span> · {v.summary} · “{v.title}” · {STATUS_LABEL[v.status]}</li>)}</ol></section>
    </aside></div>;
}

export function LabSection({ api }: { api: Api }) {
  const sessions = api.state.brainstormSessions;
  const [sessionId, setSessionId] = useState<string | null>(sessions[0]?.id ?? null);
  const session = sessions.find((s) => s.id === sessionId) ?? sessions[0] ?? null;
  const [view, setView] = useState({ x: 40, y: 30, k: 1 });
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [pairIdx, setPairIdx] = useState(0); const [round, setRound] = useState(0);
  const drag = useRef<{ mode: 'pan' | 'card'; id?: string; sx: number; sy: number; ox: number; oy: number } | null>(null);
  const records = active(api.state);
  const thoughts = useMemo(() => records.map(recordToThought), [records]);
  const pairs = useMemo(() => findCollisionPairs(thoughts, api.state.links), [thoughts, api.state.links]);
  const pair = pairs.length ? pairs[pairIdx % pairs.length] : null;
  const idea = pair ? generateCollision(pair, round) : null;
  const pairRecords = pair ? [records.find((r) => r.id === pair.a.id), records.find((r) => r.id === pair.b.id)] : [];
  const details = pair && pairRecords[0] && pairRecords[1] ? collisionDetails(pairRecords[0], pairRecords[1], pair.shared) : null;

  const saveSession = (next: BrainstormSession) => api.commit({
    ...api.state,
    brainstormSessions: sessions.some((s) => s.id === next.id)
      ? sessions.map((s) => s.id === next.id ? { ...next, updatedAt: new Date().toISOString() } : s)
      : [...sessions, next],
  });
  const newSession = () => {
    const s: BrainstormSession = { id: newId('session'), title: `Brainstorm ${sessions.length + 1}`,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), cards: [], connections: [], notes: '' };
    saveSession(s); setSessionId(s.id);
  };
  const addCard = (title = 'New idea card', body = '', x = 120 - view.x, y = 120 - view.y, cluster = '') => {
    if (!session) return;
    saveSession({ ...session, cards: [...session.cards, { id: newId('card'), title, body, x, y, cluster }] });
  };
  const convertCard = (cardId: string) => {
    const card = session?.cards.find((c) => c.id === cardId); if (!card || !session) return;
    const rec = blankRecord({ type: 'idea', title: card.title, body: card.body, originalDescription: card.body,
      category: card.cluster, tags: ['brainstorm'], status: 'captured',
      history: [{ id: newId('hist'), at: new Date().toISOString(), kind: 'brainstorm', text: `Converted from brainstorm session “${session.title}”.` }] });
    api.commit({ ...api.state, records: [...api.state.records, rec],
      brainstormSessions: sessions.map((s) => s.id === session.id
        ? { ...s, cards: s.cards.map((c) => c.id === cardId ? { ...c, recordId: rec.id } : c) } : s) });
    api.toast(`Card saved as permanent idea “${rec.title}”.`); api.openRecord(rec.id);
  };
  const onPointerDown = (e: RPointerEvent, cardId?: string) => {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    if (cardId && connectFrom && connectFrom !== cardId && session) {
      saveSession({ ...session, connections: [...session.connections, { id: newId('bconn'), fromId: connectFrom, toId: cardId, label: '' }] });
      setConnectFrom(null); api.toast('Cards connected.'); return;
    }
    const card = session?.cards.find((c) => c.id === cardId);
    drag.current = card
      ? { mode: 'card', id: card.id, sx: e.clientX, sy: e.clientY, ox: card.x, oy: card.y }
      : { mode: 'pan', sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y };
  };
  const onPointerMove = (e: RPointerEvent) => {
    const d = drag.current; if (!d) return;
    if (d.mode === 'pan') setView((v) => ({ ...v, x: d.ox + e.clientX - d.sx, y: d.oy + e.clientY - d.sy }));
    else if (session) saveSession({ ...session, cards: session.cards.map((c) => c.id === d.id
      ? { ...c, x: d.ox + (e.clientX - d.sx) / view.k, y: d.oy + (e.clientY - d.sy) / view.k } : c) });
  };

  return <div>
    <Header kicker="unrestricted, then preserved" title="Brainstorming Laboratory"
      sub="Pan and zoom an open canvas, move and branch cards, draw connections, cluster themes, save sessions, and convert sparks into permanent ideas."
      actions={<><Btn primary onClick={newSession}><Plus size={16} /> New session</Btn>
        <Btn disabled={!session} onClick={() => addCard()}><Lightbulb size={16} /> Add card</Btn></>} />
    <div className="mb-4 flex flex-wrap gap-2">
      {sessions.map((s) => <button key={s.id} type="button" onClick={() => setSessionId(s.id)}
        className={`cursor-pointer rounded-full border px-4 py-1.5 text-sm ${session?.id === s.id ? 'border-[#f2c879]/70 bg-[#f2c879]/15 text-white' : 'border-white/15 text-[#aebfdd] hover:text-white'}`}>
        {s.title} · {s.cards.length}</button>)}
      {sessions.length === 0 && <span className="text-sm text-[#7d90b5]">No sessions yet.</span>}
    </div>
    {!session ? <Empty title="A blank laboratory bench" body="Start a session, add cards freely, then convert the survivors into permanent Vault ideas."
      action={<Btn primary onClick={newSession}>Start first session</Btn>} />
    : <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input aria-label="Session title" value={session.title} className={inputCls + ' w-64 rounded-full py-2'}
          onChange={(e) => saveSession({ ...session, title: e.target.value })} />
        <Btn onClick={() => setView((v) => ({ ...v, k: Math.min(2, v.k * 1.2) }))}>Zoom in</Btn>
        <Btn onClick={() => setView((v) => ({ ...v, k: Math.max(0.35, v.k / 1.2) }))}>Zoom out</Btn>
        <Btn onClick={() => setView({ x: 40, y: 30, k: 1 })}>Reset view</Btn>
        <Btn onClick={() => {
          const rec = blankRecord({ type: 'idea', title: session.title, status: 'exploring', tags: ['brainstorm'],
            body: session.cards.map((c) => `- ${c.title}${c.body ? `: ${c.body}` : ''}`).join('\n'),
            originalDescription: session.cards.map((c) => c.title).join('; '),
            history: [{ id: newId('hist'), at: new Date().toISOString(), kind: 'brainstorm', text: 'Converted whole brainstorm session to a permanent idea.' }] });
          api.commit({ ...api.state, records: [...api.state.records, rec] });
          api.toast('Session converted to a permanent idea.'); api.openRecord(rec.id);
        }}>Convert session to idea</Btn>
        <Btn danger onClick={() => { api.commit({ ...api.state, brainstormSessions: sessions.filter((s) => s.id !== session.id) }); setSessionId(null); }}>Delete session</Btn>
        {connectFrom && <span className="text-sm text-[#f3e5c3]">Tap another card to connect…</span>}
      </div>
      <div data-testid="brainstorm-canvas" className="relative h-[62dvh] touch-none overflow-hidden rounded-3xl border border-white/[0.09] bg-[radial-gradient(ellipse_at_30%_20%,#131d3d_0%,#05070f_60%)]"
        onPointerDown={(e) => onPointerDown(e)} onPointerMove={onPointerMove}
        onPointerUp={() => { drag.current = null; }}
        onWheel={(e) => setView((v) => ({ ...v, k: Math.min(2, Math.max(0.35, v.k * (e.deltaY < 0 ? 1.08 : 0.92))) }))}>
        <div className="absolute inset-0" style={{ transform: `translate(${view.x}px,${view.y}px) scale(${view.k})`, transformOrigin: '0 0' }}>
          <svg className="pointer-events-none absolute overflow-visible" width="1" height="1" aria-hidden>
            {session.connections.map((c) => {
              const a = session.cards.find((x) => x.id === c.fromId); const b = session.cards.find((x) => x.id === c.toId);
              if (!a || !b) return null;
              return <line key={c.id} x1={a.x + 110} y1={a.y + 55} x2={b.x + 110} y2={b.y + 55} stroke="rgba(242,200,121,0.65)" strokeWidth={2 / view.k} strokeDasharray="6 5" />;
            })}
          </svg>
          {session.cards.map((card) => <article key={card.id}
            className="glass-soft absolute w-56 cursor-grab rounded-3xl p-4 active:cursor-grabbing"
            style={{ left: card.x, top: card.y }}
            onPointerDown={(e) => { e.stopPropagation(); onPointerDown(e, card.id); }}>
            <input aria-label="Card title" value={card.title} onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => saveSession({ ...session, cards: session.cards.map((c) => c.id === card.id ? { ...c, title: e.target.value } : c) })}
              className="w-full bg-transparent text-[15px] font-semibold text-white" />
            <textarea aria-label="Card notes" rows={3} value={card.body} onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => saveSession({ ...session, cards: session.cards.map((c) => c.id === card.id ? { ...c, body: e.target.value } : c) })}
              className="mt-1.5 w-full resize-none bg-transparent text-sm text-[#aebfdd] placeholder:text-[#5d6f92]" placeholder="Notes…" />
            <input aria-label="Card cluster" value={card.cluster} placeholder="cluster label" onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => saveSession({ ...session, cards: session.cards.map((c) => c.id === card.id ? { ...c, cluster: e.target.value } : c) })}
              className="mt-1 w-full bg-transparent text-xs text-[#f2c879] placeholder:text-[#5d6f92]" />
            <div className="mt-2.5 flex flex-wrap gap-1.5" onPointerDown={(e) => e.stopPropagation()}>
              <button type="button" title="Branch card" onClick={() => {
                const branch = { ...card, id: newId('card'), title: `${card.title} — branch`, x: card.x + 260, y: card.y + 90, recordId: undefined };
                saveSession({ ...session, cards: [...session.cards, branch],
                  connections: [...session.connections, { id: newId('bconn'), fromId: card.id, toId: branch.id, label: 'branches to' }] });
              }} className="cursor-pointer rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-[#c6d4f2] hover:text-white"><GitBranch size={11} className="mr-1 inline" />Branch</button>
              <button type="button" onClick={() => setConnectFrom(card.id)} className="cursor-pointer rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-[#c6d4f2] hover:text-white">Connect</button>
              <button type="button" onClick={() => convertCard(card.id)} className="cursor-pointer rounded-full border border-[#9fe8c1]/40 px-2.5 py-1 text-[11px] text-[#9fe8c1] hover:bg-[#9fe8c1]/10">{card.recordId ? 'Saved ✓' : 'To Vault'}</button>
              <button type="button" aria-label="Delete card" onClick={() => saveSession({ ...session,
                cards: session.cards.filter((c) => c.id !== card.id),
                connections: session.connections.filter((c) => c.fromId !== card.id && c.toId !== card.id) })}
                className="cursor-pointer rounded-full border border-white/15 px-2 py-1 text-[11px] text-[#ffb3c0]"><Trash2 size={11} /></button>
            </div>
          </article>)}
          {session.cards.length === 0 && <p className="absolute top-24 left-24 max-w-xs text-sm text-[#7d90b5]">Drag to pan, scroll to zoom. Add a card to begin.</p>}
        </div>
      </div>
      <Field label="Session notes"><textarea rows={2} value={session.notes} className={inputCls + ' mt-3'}
        onChange={(e) => saveSession({ ...session, notes: e.target.value })} placeholder="What did this session discover?" /></Field>
    </>}
    <section className="mt-8 rounded-3xl border border-[#f2c879]/20 bg-[#f2c879]/[0.03] p-6">
      <p className="flex items-center gap-2 font-[family-name:var(--font-serif)] text-lg text-[#f2c879] italic"><Atom size={17} /> idea collision engine</p>
      <h3 className="font-[family-name:var(--font-display)] text-2xl font-semibold text-white">Project combination experiments</h3>
      {!pair || !idea || !details ? <p className="mt-3 text-sm text-[#93a4c4]">No loose unlinked pairs yet. Add records with richer notes or tags so keyword resonance can find a bridge.</p>
      : <div className="mt-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge color="#f2c879">Generated hypothesis — not verified</Badge>
          <span className="text-xs text-[#7d90b5]">{Math.round(pair.similarity * 100)}% resonance · {pairs.length} loose pairs</span></div>
        <p className="mt-3 text-sm text-[#aebfdd]">Original concepts: <button type="button" className="cursor-pointer text-white underline-offset-2 hover:underline" onClick={() => api.openRecord(pair.a.id)}>{pair.a.title}</button>
          {' × '}<button type="button" className="cursor-pointer text-white underline-offset-2 hover:underline" onClick={() => api.openRecord(pair.b.id)}>{pair.b.title}</button></p>
        <h4 className="mt-3 font-[family-name:var(--font-serif)] text-3xl text-white italic">{idea.title}</h4>
        <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-[#c9d6f2]">{idea.concept}</p>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {[['Reason for the connection', details.reason], ['Why it might work', idea.whyItMightWork],
            ['Technical feasibility', details.feasibility], ['Potential challenges', `${details.challenges} ${idea.watchOut}`],
            ['First experiment', idea.firstExperiment]].map(([k, v]) =>
            <section key={k} className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4">
              <h5 className="text-[11px] tracking-[0.14em] text-[#93a4c4] uppercase">{k}</h5>
              <p className="mt-1.5 text-sm leading-relaxed text-[#c9d6f2]">{v}</p></section>)}
          <section className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4">
            <h5 className="text-[11px] tracking-[0.14em] text-[#93a4c4] uppercase">Suggested experiments</h5>
            <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-sm text-[#c9d6f2]">{details.experiments.map((x) => <li key={x}>{x}</li>)}</ol></section>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <Btn primary onClick={() => {
            const rec = blankRecord({ type: 'idea', title: idea.title, status: 'exploring', tags: [...new Set([...idea.bridgeTerms, 'collision'])].slice(0, 6),
              body: `${idea.concept}\n\nWhy it might work: ${idea.whyItMightWork}\n\nFeasibility: ${details.feasibility}\n\nChallenges: ${details.challenges}\n\nExperiments:\n${details.experiments.map((x) => `- ${x}`).join('\n')}`,
              originalDescription: `Collision hypothesis from “${pair.a.title}” × “${pair.b.title}”. Generated locally; not verified.`,
              history: [{ id: newId('hist'), at: new Date().toISOString(), kind: 'collision', text: 'Saved collision hypothesis and linked to both parents.' }] });
            const mk = (s: string, t: string, label: string) => ({ id: newId('link'), sourceId: s, targetId: t, label, createdAt: new Date().toISOString() });
            api.commit({ ...api.state, records: [...api.state.records, rec],
              links: [...api.state.links, mk(rec.id, pair.a.id, 'collision of'), mk(rec.id, pair.b.id, 'collision of')] });
            api.toast('Collision hypothesis saved and linked to both parents.'); api.openRecord(rec.id);
          }}>Save hypothesis + link parents</Btn>
          <Btn onClick={() => setRound((r) => r + 1)}>Another angle</Btn>
          <Btn disabled={pairs.length < 2} onClick={() => { setPairIdx((i) => i + 1); setRound(0); }}>Different pair</Btn>
          <Btn disabled={!session} onClick={() => addCard(idea.title, idea.concept)}>Send to canvas</Btn>
        </div>
      </div>}
    </section>
  </div>;
}

const PRESET_QUESTIONS = [
  'What have I built previously?', 'Which projects have I completed?', 'Which technologies have I used?',
  'What problems have I encountered repeatedly?', 'What unfinished projects do I have?',
  'Which projects share technical components?', 'Can an existing invention be improved?',
  'What could I build by combining my previous ideas?', 'Which ideas have I not explored yet?',
];
export function IntelligenceSection({ api }: { api: Api }) {
  const [q, setQ] = useState(''); const [result, setResult] = useState<ReturnType<typeof answerQuestion> | null>(null);
  const ask = (question: string) => { setQ(question); setResult(answerQuestion(api.state, question)); };
  return <div>
    <Header kicker="structured retrieval, no invented memory" title="IMSA Intelligence"
      sub="Answers come only from your stored records, with supporting record links. Missing evidence is stated plainly. Works fully offline; the architecture leaves room for embeddings or optional AI later." />
    <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (q.trim()) ask(q.trim()); }}>
      <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Ask IMSA Intelligence"
        placeholder="Ask about your projects, technologies, problems, unfinished work…"
        className={inputCls + ' min-w-64 flex-1 rounded-full px-5 py-3'} />
      <Btn primary onClick={() => q.trim() && ask(q.trim())}><Brain size={16} /> Ask</Btn>
    </form>
    <div className="mt-4 flex flex-wrap gap-2">{PRESET_QUESTIONS.map((p) =>
      <button key={p} type="button" onClick={() => ask(p)} className="cursor-pointer rounded-full border border-white/12 bg-white/[0.03] px-3.5 py-1.5 text-xs text-[#aebfdd] transition hover:border-[#8ab4ff]/60 hover:text-white">{p}</button>)}</div>
    {result && <section className="animate-rise mt-6 rounded-3xl border border-white/[0.09] bg-white/[0.02] p-6" aria-live="polite">
      <Badge color={result.evidenceMissing ? '#ffb27d' : '#9fe8c1'}>{result.evidenceMissing ? 'Missing evidence' : 'Grounded in stored records'}</Badge>
      <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-[#d5e1fa]">{result.answer}</p>
      {result.recordIds.length > 0 && <div className="mt-4"><h3 className="text-xs tracking-[0.14em] text-[#93a4c4] uppercase">Supporting records</h3>
        <div className="mt-2 flex flex-wrap gap-2">{result.recordIds.map((id) => {
          const r = api.state.records.find((x) => x.id === id); if (!r) return null;
          return <button key={id} type="button" onClick={() => api.openRecord(id)}
            className="cursor-pointer rounded-full border border-[#8ab4ff]/40 bg-[#8ab4ff]/10 px-3.5 py-1.5 text-sm text-white hover:bg-[#8ab4ff]/20">{r.title}</button>;
        })}</div></div>}
      {result.intent === 'combine' && <div className="mt-4"><Btn onClick={() => api.go('lab')}><Atom size={15} /> Open collision engine</Btn></div>}
    </section>}
  </div>;
}

export function TrackerSection({ api }: { api: Api }) {
  const records = active(api.state);
  const [selectedId, setSelectedId] = useState<string | null>(records.find((r) => r.type === 'project')?.id ?? records[0]?.id ?? null);
  const selected = records.find((r) => r.id === selectedId) ?? null;
  const [taskTitle, setTaskTitle] = useState(''); const [mileTitle, setMileTitle] = useState(''); const [mileDate, setMileDate] = useState('');
  const timeline = useMemo(() => records.flatMap((r) => [
    ...r.history.map((h) => ({ at: h.at, text: `${r.title}: ${h.text}`, id: r.id })),
    ...api.state.milestones.filter((m) => m.recordId === r.id).map((m) => ({ at: m.date || r.updatedAt, text: `${r.title}: milestone ${m.done ? '✓' : '○'} ${m.title}`, id: r.id })),
  ]).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30), [records, api.state.milestones]);
  return <div>
    <Header kicker="captured → exploring → validated → building → testing → completed" title="Execution Tracker"
      sub="Kanban by lifecycle, with tasks, milestones, experiment history, progress and next actions. Completion always asks for your confirmation first."
      actions={<Btn primary onClick={() => api.createRecord('project')}><Plus size={16} /> New project</Btn>} />
    <div className="imsa-scroll -mx-1 flex gap-3 overflow-x-auto px-1 pb-3">
      {LIFECYCLE.map((status) => {
        const col = records.filter((r) => r.status === status);
        return <section key={status} aria-label={`${STATUS_LABEL[status]} column`}
          className="w-64 shrink-0 rounded-3xl border border-white/[0.08] bg-white/[0.02] p-3"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { const id = e.dataTransfer.getData('text/imsa-record'); const rec = records.find((r) => r.id === id); if (rec) api.requestStatus(rec, status); }}>
          <h3 className="flex items-center justify-between px-1 text-xs font-medium tracking-[0.14em] text-[#93a4c4] uppercase">{STATUS_LABEL[status]}<span>{col.length}</span></h3>
          <div className="mt-3 space-y-2.5">{col.map((r) => <article key={r.id} draggable
            onDragStart={(e) => e.dataTransfer.setData('text/imsa-record', r.id)}
            className={`cursor-grab rounded-2xl border bg-white/[0.03] p-3.5 active:cursor-grabbing ${selectedId === r.id ? 'border-[#f2c879]/60' : 'border-white/[0.07]'}`}>
            <button type="button" onClick={() => setSelectedId(r.id)} className="block w-full cursor-pointer text-left">
              <Badge color={RECORD_META[r.type].color}>{RECORD_META[r.type].label}</Badge>
              <span className="mt-1.5 block text-sm leading-snug font-medium text-white">{r.title}</span>
              {r.nextAction && <span className="mt-1 block text-xs text-[#f3e5c3]">Next: {r.nextAction}</span>}
            </button>
            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/[0.06]"><div className="h-full bg-[#8ab4ff]" style={{ width: `${recordProgress(api.state, r)}%` }} /></div>
            <div className="mt-2.5 flex gap-1.5">
              <select aria-label={`Move ${r.title}`} value={r.status} className={inputCls + ' flex-1 rounded-full px-2 py-1 text-xs'}
                onChange={(e) => api.requestStatus(r, e.target.value as LifecycleStatus)}>
                {LIFECYCLE.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>
              <button type="button" onClick={() => api.openRecord(r.id)} className="cursor-pointer rounded-full border border-white/15 px-3 text-xs text-[#c6d4f2] hover:text-white">Open</button>
            </div></article>)}
            {col.length === 0 && <p className="px-1 py-4 text-center text-xs text-[#5d6f92]">Drop records here</p>}
          </div></section>;
      })}
    </div>
    <div className="mt-4 grid gap-6 xl:grid-cols-2">
      <section className="rounded-3xl border border-white/[0.08] bg-white/[0.02] p-5">
        <h3 className="font-semibold text-white">Tasks, milestones and experiments</h3>
        <select aria-label="Tracker record" value={selected?.id ?? ''} onChange={(e) => setSelectedId(e.target.value)} className={inputCls + ' mt-3 rounded-full'}>
          <option value="">Choose a record…</option>{records.map((r) => <option key={r.id} value={r.id}>{r.title} ({RECORD_META[r.type].label})</option>)}</select>
        {selected && <>
          <p className="mt-3 text-sm text-[#93a4c4]">Progress {recordProgress(api.state, selected)}% · {STATUS_LABEL[selected.status]}
            {selected.nextAction && <> · Next: <span className="text-[#f3e5c3]">{selected.nextAction}</span></>}</p>
          <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!taskTitle.trim()) return;
            api.commit({ ...api.state, tasks: [...api.state.tasks, { id: newId('task'), recordId: selected.id, title: taskTitle.trim(), status: 'todo', nextAction: false, dueDate: '', createdAt: new Date().toISOString() }] }); setTaskTitle(''); }}>
            <input value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} placeholder="Add a task or experiment…" aria-label="New task" className={inputCls + ' flex-1 rounded-full'} />
            <Btn primary submit>Add</Btn></form>
          <ul className="mt-3 space-y-1.5">{api.state.tasks.filter((t) => t.recordId === selected.id).map((t) =>
            <li key={t.id} className="flex items-center gap-2 rounded-2xl border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-sm">
              <input type="checkbox" checked={t.status === 'done'} aria-label={`Complete ${t.title}`}
                onChange={(e) => api.commit({ ...api.state, tasks: api.state.tasks.map((x) => x.id === t.id ? { ...x, status: e.target.checked ? 'done' : 'todo' } : x) })} />
              <span className={`flex-1 ${t.status === 'done' ? 'text-[#5d6f92] line-through' : 'text-[#d5e1fa]'}`}>{t.title}</span>
              <button type="button" title="Mark as next action" onClick={() => api.commit({ ...api.state,
                tasks: api.state.tasks.map((x) => ({ ...x, nextAction: x.id === t.id })),
                records: api.state.records.map((r) => r.id === selected.id ? { ...r, nextAction: t.title } : r) })}
                className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] ${t.nextAction ? 'border-[#f2c879]/70 text-[#f2c879]' : 'border-white/15 text-[#93a4c4]'}`}>next</button>
              <button type="button" aria-label={`Delete task ${t.title}`} onClick={() => api.commit({ ...api.state, tasks: api.state.tasks.filter((x) => x.id !== t.id) })}
                className="cursor-pointer text-[#7d90b5] hover:text-rose-300"><X size={14} /></button></li>)}</ul>
          <form className="mt-4 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (!mileTitle.trim()) return;
            api.commit({ ...api.state, milestones: [...api.state.milestones, { id: newId('mile'), recordId: selected.id, title: mileTitle.trim(), date: mileDate, done: false, notes: '' }] });
            setMileTitle(''); setMileDate(''); }}>
            <input value={mileTitle} onChange={(e) => setMileTitle(e.target.value)} placeholder="Milestone…" aria-label="New milestone" className={inputCls + ' min-w-40 flex-1 rounded-full'} />
            <input type="date" value={mileDate} onChange={(e) => setMileDate(e.target.value)} aria-label="Milestone date" className={inputCls + ' w-auto rounded-full'} />
            <Btn submit>Add milestone</Btn></form>
          <ul className="mt-3 space-y-1.5">{api.state.milestones.filter((m) => m.recordId === selected.id)
            .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999')).map((m) =>
            <li key={m.id} className="flex items-center gap-2 rounded-2xl border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-sm">
              <input type="checkbox" checked={m.done} aria-label={`Complete milestone ${m.title}`}
                onChange={(e) => api.commit({ ...api.state, milestones: api.state.milestones.map((x) => x.id === m.id ? { ...x, done: e.target.checked } : x) })} />
              <span className="flex-1 text-[#d5e1fa]">{m.title}</span><span className="text-xs text-[#5d6f92]">{m.date}</span>
              <button type="button" aria-label={`Delete milestone ${m.title}`} onClick={() => api.commit({ ...api.state, milestones: api.state.milestones.filter((x) => x.id !== m.id) })}
                className="cursor-pointer text-[#7d90b5] hover:text-rose-300"><X size={14} /></button></li>)}</ul>
          <h4 className="mt-5 text-xs tracking-[0.14em] text-[#93a4c4] uppercase">Experiment and history log</h4>
          <ol className="mt-2 space-y-1.5">{[...selected.history].reverse().slice(0, 15).map((h) =>
            <li key={h.id} className="text-sm text-[#aebfdd]"><span className="text-[#5d6f92]">{h.at.slice(0, 10)}</span> · {h.text}</li>)}</ol>
        </>}
      </section>
      <section className="rounded-3xl border border-white/[0.08] bg-white/[0.02] p-5">
        <h3 className="font-semibold text-white">Project timeline</h3>
        {timeline.length === 0 ? <p className="mt-3 text-sm text-[#7d90b5]">History and milestones will appear here as you build.</p>
          : <ol className="mt-4 space-y-2.5 border-l border-white/10 pl-5">{timeline.map((t, i) =>
            <li key={`${t.at}-${i}`} className="relative text-sm text-[#aebfdd]">
              <span className="absolute top-1.5 -left-[25px] h-2 w-2 rounded-full bg-[#8ab4ff] shadow-[0_0_10px_#8ab4ff]" />
              <button type="button" onClick={() => api.openRecord(t.id)} className="cursor-pointer text-left hover:text-white">
                <span className="text-[#5d6f92]">{t.at.slice(0, 10)}</span> · {t.text}</button></li>)}</ol>}
      </section>
    </div>
  </div>;
}

export function ImportsSection({ api }: { api: Api }) {
  const [paste, setPaste] = useState(''); const [pasteName, setPasteName] = useState('Pasted conversation');
  const [busy, setBusy] = useState(false); const [openSource, setOpenSource] = useState<string | null>(null);
  const existing = active(api.state).map((r) => ({ id: r.id, title: r.title, body: r.body, tags: r.tags }));
  const addImport = (name: string, kind: string, result: ReturnType<typeof extractFromText>, originalText?: string, dataUrl?: string, mime?: string, size?: number) => {
    const sourceId = newId('source');
    const source = { id: sourceId, name, kind, createdAt: new Date().toISOString(),
      originalText: originalText ?? result.extractedText ?? undefined, dataUrl, mime, size,
      extractionStatus: result.extractionStatus, provenance: `Imported locally on ${new Date().toISOString().slice(0, 10)} from ${name}`,
      warnings: result.warnings };
    const queue = result.candidates.map((c) => ({ id: newId('candidate'), sourceId, title: c.title, body: c.body,
      recordType: c.recordType as RecordType, category: c.category, tags: c.tags, confidence: c.confidence,
      signal: c.signal, duplicateOfId: c.duplicateOfId, suggestedRelatedIds: c.suggestedRelatedIds,
      status: 'pending' as const, createdAt: new Date().toISOString() }));
    api.commit({ ...api.state, sources: [...api.state.sources, source], importQueue: [...api.state.importQueue, ...queue] });
    api.toast(`Preserved “${name}” and queued ${queue.length} extraction${queue.length === 1 ? '' : 's'} for approval (${result.extractionStatus}).`);
  };
  const onFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])]; e.target.value = '';
    if (!files.length) return; setBusy(true);
    try {
      for (const file of files.slice(0, 10)) {
        const result = await ingestFile(file, existing);
        let dataUrl: string | undefined;
        if (file.type.startsWith('image/') && file.size <= 3_000_000) {
          dataUrl = await new Promise<string>((resolve, reject) => {
            const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = reject; r.readAsDataURL(file);
          });
        }
        addImport(file.name, result.kind, result, result.extractedText || undefined, dataUrl, file.type, file.size);
      }
    } catch (err) { api.toast(`Import failed: ${err instanceof Error ? err.message : 'unreadable file.'}`, 'error'); }
    finally { setBusy(false); }
  };
  const pending = api.state.importQueue.filter((c) => c.status === 'pending');
  const approve = (candidateId: string) => {
    const c = api.state.importQueue.find((x) => x.id === candidateId); if (!c) return;
    const source = api.state.sources.find((s) => s.id === c.sourceId);
    const rec = blankRecord({ type: c.recordType, title: c.title, body: c.body, originalDescription: c.body,
      category: c.category, tags: c.tags, status: 'captured', sourceRefs: [c.sourceId],
      attachments: source?.dataUrl ? [{ id: newId('att'), name: source.name, mime: source.mime ?? '', size: source.size ?? 0, dataUrl: source.dataUrl, sourceId: source.id, createdAt: new Date().toISOString() }] : [],
      history: [{ id: newId('hist'), at: new Date().toISOString(), kind: 'import', text: `Approved from import source “${source?.name ?? c.sourceId}” (${c.signal}, ${Math.round(c.confidence * 100)}% confidence).` }] });
    const links = c.suggestedRelatedIds.filter((id) => api.state.records.some((r) => r.id === id))
      .map((id) => ({ id: newId('link'), sourceId: rec.id, targetId: id, label: 'suggested by import', createdAt: new Date().toISOString() }));
    api.commit({ ...api.state, records: [...api.state.records, rec], links: [...api.state.links, ...links],
      importQueue: api.state.importQueue.map((x) => x.id === c.id ? { ...x, status: 'approved', approvedRecordId: rec.id } : x) });
    api.toast(`Approved “${rec.title}” into Iron Memory with provenance.`);
  };
  return <div>
    <Header kicker="preserve first, classify with approval" title="Knowledge Imports"
      sub="Paste conversations or import TXT, Markdown, JSON, images, PDF, DOCX and ZIP project archives. Originals are preserved separately; deterministic local extraction queues ideas, projects, technologies, decisions, problems, solutions, experiments and outcomes for your approval. Imported code is never executed." />
    <div className="grid gap-6 xl:grid-cols-2">
      <section className="rounded-3xl border border-white/[0.08] bg-white/[0.02] p-5">
        <h3 className="font-semibold text-white">Paste a conversation or document</h3>
        <input value={pasteName} onChange={(e) => setPasteName(e.target.value)} aria-label="Source name" className={inputCls + ' mt-3 rounded-full'} />
        <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={9} aria-label="Pasted conversation"
          placeholder="Paste a chat transcript, notes or document text…" className={inputCls + ' mt-3'} />
        <div className="mt-3 flex gap-2"><Btn primary disabled={!paste.trim()} onClick={() => {
          addImport(pasteName.trim() || 'Pasted conversation', 'conversation',
            extractFromText(paste, { sourceName: pasteName, existing, kind: 'conversation' }), paste);
          setPaste('');
        }}><FileUp size={16} /> Preserve and extract</Btn></div>
        <h3 className="mt-7 font-semibold text-white">Import files</h3>
        <p className="mt-1 text-xs leading-relaxed text-[#7d90b5]">TXT · Markdown · JSON · images/screenshots · PDF · DOCX · ZIP. Size and entry limits apply. PDFs/DOCX/ZIP text extraction is best-effort and labelled partial or preserved-only when text cannot be reliably read — IMSA never pretends.</p>
        <label className="mt-3 flex cursor-pointer items-center justify-center gap-2 rounded-3xl border border-dashed border-white/20 px-5 py-8 text-sm text-[#aebfdd] transition hover:border-[#8ab4ff]/60 hover:text-white">
          <Upload size={18} /> {busy ? 'Importing…' : 'Choose files to import'}
          <input type="file" multiple className="hidden" onChange={onFiles}
            accept=".txt,.md,.markdown,.json,.pdf,.docx,.zip,image/*,text/plain,text/markdown,application/json,application/pdf" />
        </label>
      </section>
      <section className="rounded-3xl border border-white/[0.08] bg-white/[0.02] p-5">
        <h3 className="font-semibold text-white">Approval queue · {pending.length} pending</h3>
        {pending.length === 0 ? <p className="mt-3 text-sm text-[#7d90b5]">Nothing awaiting classification. Imports land here before becoming permanent records.</p>
          : <ul className="mt-3 space-y-3">{pending.map((c) => {
            const dup = c.duplicateOfId ? api.state.records.find((r) => r.id === c.duplicateOfId) : null;
            return <li key={c.id} className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4">
              <div className="flex flex-wrap gap-1.5"><Badge color={RECORD_META[c.recordType].color}>{RECORD_META[c.recordType].label}</Badge>
                <Badge>{c.signal}</Badge><Badge>{Math.round(c.confidence * 100)}% confidence</Badge>
                {dup && <Badge color="#ffb27d">possible duplicate of “{dup.title}”</Badge>}</div>
              <input aria-label="Candidate title" value={c.title} className={inputCls + ' mt-2.5'}
                onChange={(e) => api.commit({ ...api.state, importQueue: api.state.importQueue.map((x) => x.id === c.id ? { ...x, title: e.target.value } : x) })} />
              <p className="mt-2 line-clamp-4 text-sm whitespace-pre-wrap text-[#aebfdd]">{c.body}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <select aria-label="Candidate type" value={c.recordType} className={inputCls + ' w-auto rounded-full py-1.5 text-xs'}
                  onChange={(e) => api.commit({ ...api.state, importQueue: api.state.importQueue.map((x) => x.id === c.id ? { ...x, recordType: e.target.value as RecordType } : x) })}>
                  {(Object.keys(RECORD_META) as RecordType[]).map((t) => <option key={t} value={t}>{RECORD_META[t].label}</option>)}</select>
                <span className="text-xs text-[#5d6f92]">{c.tags.map((t) => `#${t}`).join(' ')}</span>
                {c.suggestedRelatedIds.length > 0 && <span className="text-xs text-[#7d90b5]">relates to {c.suggestedRelatedIds.map((id) => api.state.records.find((r) => r.id === id)?.title).filter(Boolean).join(', ')}</span>}
              </div>
              <div className="mt-3 flex gap-2"><Btn primary onClick={() => approve(c.id)}><Check size={15} /> Approve</Btn>
                <Btn danger onClick={() => api.commit({ ...api.state, importQueue: api.state.importQueue.map((x) => x.id === c.id ? { ...x, status: 'rejected' } : x) })}>Reject</Btn></div>
            </li>;
          })}</ul>}
      </section>
    </div>
    <section className="mt-6 rounded-3xl border border-white/[0.08] bg-white/[0.02] p-5">
      <h3 className="flex items-center gap-2 font-semibold text-white"><Archive size={16} /> Preserved sources · {api.state.sources.length}</h3>
      {api.state.sources.length === 0 ? <p className="mt-2 text-sm text-[#7d90b5]">Original imports will be preserved here, separate from extracted records.</p>
        : <ul className="mt-3 space-y-2">{[...api.state.sources].reverse().map((s) => <li key={s.id} className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4">
          <div className="flex flex-wrap items-center gap-2"><strong className="text-sm text-white">{s.name}</strong>
            <Badge>{s.kind}</Badge><Badge color={s.extractionStatus === 'extracted' ? '#9fe8c1' : '#ffb27d'}>{s.extractionStatus}</Badge>
            <span className="text-xs text-[#5d6f92]">{s.provenance}</span>
            <button type="button" onClick={() => setOpenSource(openSource === s.id ? null : s.id)} className="ml-auto cursor-pointer text-xs text-[#8ab4ff] hover:underline">{openSource === s.id ? 'Hide original' : 'View original'}</button></div>
          {s.warnings.length > 0 && <p className="mt-1.5 text-xs text-[#f3e5c3]">{s.warnings.join(' ')}</p>}
          {openSource === s.id && <>
            {s.dataUrl && s.mime?.startsWith('image/') && <img src={s.dataUrl} alt={s.name} className="mt-3 max-h-72 rounded-2xl border border-white/10" />}
            {s.originalText ? <pre className="imsa-scroll mt-3 max-h-80 overflow-auto rounded-2xl bg-black/30 p-4 text-xs whitespace-pre-wrap text-[#aebfdd]">{s.originalText.slice(0, 20000)}</pre>
              : <p className="mt-2 text-sm text-[#7d90b5]">Original preserved as an attachment/source record; no reliable text was extracted.</p>}
          </>}
        </li>)}</ul>}
    </section>
  </div>;
}

export function SettingsSection({ api, onExport, onImportBackup, onClearAll }: {
  api: Api; onExport: () => void; onImportBackup: (f: File) => void; onRestoreSamples?: () => void; onClearAll: () => void;
}) {
  const [confirm, setConfirm] = useState<'clear' | null>(null);
  const trash = api.state.records.filter((r) => r.deletedAt);
  return <div>
    <Header kicker="local-first iron memory" title="Settings and Backups"
      sub="IMSA stores everything locally in IndexedDB (with a localStorage fallback), works offline, and needs no account, Supabase or AI API. Export portable backups regularly." />
    <div className="grid gap-6 xl:grid-cols-2">
      <section className="rounded-3xl border border-white/[0.08] bg-white/[0.02] p-5">
        <h3 className="font-semibold text-white">Backup and restore</h3>
        <p className="mt-2 text-sm leading-relaxed text-[#93a4c4]">Portable JSON backup includes records, relationships, preserved sources, import queue, brainstorm sessions, tasks, milestones and data-URL attachments.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Btn primary onClick={onExport}><Download size={16} /> Export backup (JSON)</Btn>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-sm text-[#c6d4f2] hover:border-white/40 hover:text-white">
            <Upload size={16} /> Restore from backup
            <input type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onImportBackup(f); }} />
          </label>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-3 text-sm">
          {[['Active records', active(api.state).length], ['Relationships', api.state.links.length],
            ['Preserved sources', api.state.sources.length], ['Brainstorm sessions', api.state.brainstormSessions.length],
            ['Tasks', api.state.tasks.length], ['In trash', trash.length]].map(([k, v]) =>
            <div key={String(k)} className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-3">
              <dt className="text-xs text-[#7d90b5]">{k}</dt><dd className="mt-0.5 text-xl font-semibold text-white">{v}</dd></div>)}
        </dl>
        <p className="mt-4 text-xs leading-relaxed text-[#5d6f92]">Optional Supabase sync is designed in <code>supabase/schema.sql</code> (normalized, owner-scoped Row Level Security). It is not required and no credentials are stored in the app. Never ship a service-role key in a browser bundle.</p>
      </section>
      <section className="rounded-3xl border border-white/[0.08] bg-white/[0.02] p-5">
        <h3 className="font-semibold text-white">Trash</h3>
        {trash.length === 0 ? <p className="mt-2 text-sm text-[#7d90b5]">Trash is empty. Deleted records land here first — nothing is destroyed silently.</p>
          : <ul className="mt-3 space-y-2">{trash.map((r) => <li key={r.id} className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
            <span className="min-w-0 flex-1"><strong className="block truncate text-sm text-white">{r.title}</strong>
              <span className="text-xs text-[#5d6f92]">{RECORD_META[r.type].label} · trashed {r.deletedAt?.slice(0, 10)}</span></span>
            <Btn onClick={() => { api.commit({ ...api.state, records: api.state.records.map((x) => x.id === r.id ? { ...x, deletedAt: undefined } : x) }); api.toast(`Restored “${r.title}”.`); }}><RotateCcw size={14} /> Restore</Btn>
            <Btn danger onClick={() => { api.commit({ ...api.state, records: api.state.records.filter((x) => x.id !== r.id),
              links: api.state.links.filter((l) => l.sourceId !== r.id && l.targetId !== r.id),
              tasks: api.state.tasks.filter((t) => t.recordId !== r.id), milestones: api.state.milestones.filter((m) => m.recordId !== r.id) });
              api.toast(`Permanently deleted “${r.title}”.`, 'info'); }}>Delete forever</Btn></li>)}</ul>}
        <h3 className="mt-7 font-semibold text-white">Danger zone</h3>
        {confirm === 'clear' ? <div className="mt-3 rounded-2xl border border-rose-400/40 bg-rose-500/10 p-4 text-sm text-rose-100">
          Delete every record, source, session and task? Export a backup first.
          <div className="mt-3 flex gap-2"><Btn danger onClick={() => { setConfirm(null); onClearAll(); }}>Clear everything</Btn><Btn onClick={() => setConfirm(null)}>Cancel</Btn></div></div>
        : <div className="mt-3 flex flex-wrap gap-2">
          <Btn danger onClick={() => setConfirm('clear')}>Clear everything</Btn></div>}
      </section>
    </div>
  </div>;
}
