import { newId, type Link, type Thought, type UniverseData } from '../types';
import { seedUniverse } from './seed';
import { tokenize } from './keywords';

export type RecordType =
  | 'idea' | 'project' | 'technology' | 'experiment' | 'decision'
  | 'research' | 'document' | 'thought' | 'discovery' | 'question';

export type LifecycleStatus =
  | 'captured' | 'exploring' | 'validated' | 'building' | 'testing'
  | 'completed' | 'paused' | 'abandoned';

export const LIFECYCLE: LifecycleStatus[] = [
  'captured', 'exploring', 'validated', 'building', 'testing', 'completed', 'paused', 'abandoned',
];
export const STATUS_LABEL: Record<LifecycleStatus, string> = {
  captured: 'Captured', exploring: 'Exploring', validated: 'Validated', building: 'Building',
  testing: 'Testing', completed: 'Completed', paused: 'Paused', abandoned: 'Abandoned',
};
export const RECORD_META: Record<RecordType, { label: string; plural: string; color: string; shape: string }> = {
  idea: { label: 'Idea', plural: 'Ideas', color: '#ff9db1', shape: 'icosahedron' },
  project: { label: 'Project', plural: 'Projects', color: '#f2c879', shape: 'cube' },
  technology: { label: 'Technology', plural: 'Technologies', color: '#7de3e0', shape: 'octahedron' },
  experiment: { label: 'Experiment', plural: 'Experiments', color: '#a8e063', shape: 'tetrahedron' },
  decision: { label: 'Decision', plural: 'Decisions', color: '#ffb27d', shape: 'cone' },
  research: { label: 'Research', plural: 'Research', color: '#9fe8c1', shape: 'sphere' },
  document: { label: 'Document', plural: 'Documents', color: '#93c5fd', shape: 'torus' },
  thought: { label: 'Thought', plural: 'Thoughts', color: '#8ab4ff', shape: 'sphere' },
  discovery: { label: 'Discovery', plural: 'Discoveries', color: '#9fe8c1', shape: 'dodecahedron' },
  question: { label: 'Question', plural: 'Questions', color: '#c4a7ff', shape: 'ring' },
};

export interface Attachment { id: string; name: string; mime: string; size: number; dataUrl?: string; sourceId?: string; createdAt: string }
export interface HistoryEntry { id: string; at: string; kind: string; text: string }
export interface VersionEntry { id: string; at: string; summary: string; title: string; body: string; status: LifecycleStatus; type: RecordType }

export interface KnowledgeRecord {
  id: string; type: RecordType; title: string; body: string;
  originalDescription: string; problem: string; solution: string;
  category: string; tags: string[]; status: LifecycleStatus; intensity: number;
  technicalRequirements: string; objective: string; languages: string; frameworks: string;
  hardware: string; dependencies: string; architecture: string; specifications: string;
  outcome: string; whatWorked: string; whatFailed: string; lessons: string;
  futureImprovements: string; reusableComponents: string; nextAction: string;
  sourceCodeLinks: string[]; sourceRefs: string[]; attachments: Attachment[];
  history: HistoryEntry[]; versions: VersionEntry[];
  startDate: string; completionDate: string; completedConfirmedAt?: string;
  progress: number; createdAt: string; updatedAt: string; deletedAt?: string;
  legacyKind?: string; sample?: boolean;
}

export interface SourceRecord {
  id: string; name: string; kind: string; createdAt: string;
  originalText?: string; dataUrl?: string; mime?: string; size?: number;
  extractionStatus: 'extracted' | 'partial' | 'preserved-only';
  provenance: string; warnings: string[];
}
export interface ImportCandidate {
  id: string; sourceId: string; title: string; body: string; recordType: RecordType;
  category: string; tags: string[]; confidence: number; signal: string;
  duplicateOfId?: string; suggestedRelatedIds: string[];
  status: 'pending' | 'approved' | 'rejected'; createdAt: string; approvedRecordId?: string;
}
export interface BrainstormCard { id: string; title: string; body: string; x: number; y: number; cluster: string; recordId?: string }
export interface BrainstormConnection { id: string; fromId: string; toId: string; label: string }
export interface BrainstormSession {
  id: string; title: string; createdAt: string; updatedAt: string;
  cards: BrainstormCard[]; connections: BrainstormConnection[]; notes: string;
}
export interface TaskItem { id: string; recordId: string; title: string; status: 'todo' | 'doing' | 'done'; nextAction: boolean; dueDate: string; createdAt: string }
export interface Milestone { id: string; recordId: string; title: string; date: string; done: boolean; notes: string }

export interface ImsaState {
  version: 2; records: KnowledgeRecord[]; links: Link[]; sources: SourceRecord[];
  importQueue: ImportCandidate[]; brainstormSessions: BrainstormSession[];
  tasks: TaskItem[]; milestones: Milestone[];
}

const nowIso = () => new Date().toISOString();
const str = (v: unknown, max = 20000): string => (typeof v === 'string' ? v.slice(0, max) : '');
const strArr = (v: unknown, max = 24): string[] =>
  Array.isArray(v) ? [...new Set(v.map((x) => str(x, 300).trim()).filter(Boolean))].slice(0, max) : [];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

export function blankRecord(partial: Partial<KnowledgeRecord> = {}): KnowledgeRecord {
  const now = nowIso();
  const body = partial.body ?? '';
  return {
    id: partial.id ?? newId('record'), type: partial.type ?? 'idea',
    title: partial.title ?? 'Untitled', body,
    originalDescription: partial.originalDescription ?? body,
    problem: '', solution: '', category: '', tags: [], status: 'captured', intensity: 3,
    technicalRequirements: '', objective: '', languages: '', frameworks: '', hardware: '',
    dependencies: '', architecture: '', specifications: '', outcome: '', whatWorked: '',
    whatFailed: '', lessons: '', futureImprovements: '', reusableComponents: '', nextAction: '',
    sourceCodeLinks: [], sourceRefs: [], attachments: [], history: [], versions: [],
    startDate: '', completionDate: '', progress: 0, createdAt: now, updatedAt: now,
    ...partial,
  } as KnowledgeRecord;
}

export function thoughtToRecord(t: Thought): KnowledgeRecord {
  const type: RecordType = t.kind === 'project' ? 'project' : t.kind === 'idea' ? 'idea'
    : t.kind === 'discovery' ? 'discovery' : t.kind === 'question' ? 'question' : 'thought';
  return blankRecord({
    id: t.id, type, title: t.title, body: t.body, originalDescription: t.body,
    category: t.tags[0] ?? '', tags: [...t.tags], intensity: t.intensity,
    status: type === 'project' ? 'exploring' : 'captured',
    createdAt: t.createdAt, updatedAt: t.updatedAt, legacyKind: t.kind,
    sample: t.id.startsWith('seed-'),
    history: [{ id: newId('hist'), at: t.createdAt, kind: 'migrated', text: 'Migrated from IMSA V1 thought, preserving original description.' }],
    versions: [{ id: newId('ver'), at: t.updatedAt, summary: 'V1 migrated version', title: t.title, body: t.body, status: type === 'project' ? 'exploring' : 'captured', type }],
  });
}

export function migrateV1(data: UniverseData): ImsaState {
  return {
    version: 2, records: data.thoughts.map(thoughtToRecord), links: [...data.links],
    sources: [], importQueue: [], brainstormSessions: [], tasks: [], milestones: [],
  };
}
export function seedState(): ImsaState { return migrateV1(seedUniverse()); }
export function emptyState(): ImsaState {
  return { version: 2, records: [], links: [], sources: [], importQueue: [], brainstormSessions: [], tasks: [], milestones: [] };
}

const RECORD_TYPES = Object.keys(RECORD_META) as RecordType[];
export function validateRecord(v: unknown): KnowledgeRecord | null {
  if (!isObj(v)) return null;
  const id = str(v.id, 160).trim(); const title = str(v.title, 300).trim();
  if (!id || !title) return null;
  const base = blankRecord();
  const status = LIFECYCLE.includes(v.status as LifecycleStatus) ? (v.status as LifecycleStatus) : 'captured';
  const rec: KnowledgeRecord = {
    ...base, id, title,
    type: RECORD_TYPES.includes(v.type as RecordType) ? (v.type as RecordType) : 'idea',
    body: str(v.body, 60000), originalDescription: str(v.originalDescription, 60000) || str(v.body, 60000),
    problem: str(v.problem), solution: str(v.solution), category: str(v.category, 120),
    tags: strArr(v.tags, 16), status,
    intensity: Math.min(5, Math.max(1, Math.round(typeof v.intensity === 'number' ? v.intensity : 3))),
    technicalRequirements: str(v.technicalRequirements), objective: str(v.objective),
    languages: str(v.languages, 2000), frameworks: str(v.frameworks, 2000), hardware: str(v.hardware),
    dependencies: str(v.dependencies), architecture: str(v.architecture), specifications: str(v.specifications),
    outcome: str(v.outcome), whatWorked: str(v.whatWorked), whatFailed: str(v.whatFailed),
    lessons: str(v.lessons), futureImprovements: str(v.futureImprovements),
    reusableComponents: str(v.reusableComponents), nextAction: str(v.nextAction, 1000),
    sourceCodeLinks: strArr(v.sourceCodeLinks, 32), sourceRefs: strArr(v.sourceRefs, 64),
    attachments: Array.isArray(v.attachments) ? v.attachments.filter(isObj).map((a) => ({
      id: str(a.id, 160) || newId('att'), name: str(a.name, 300) || 'attachment',
      mime: str(a.mime, 120), size: typeof a.size === 'number' ? a.size : 0,
      dataUrl: typeof a.dataUrl === 'string' && a.dataUrl.startsWith('data:') ? a.dataUrl : undefined,
      sourceId: str(a.sourceId, 160) || undefined, createdAt: str(a.createdAt, 40) || nowIso(),
    })).slice(0, 64) : [],
    history: Array.isArray(v.history) ? v.history.filter(isObj).map((h) => ({
      id: str(h.id, 160) || newId('hist'), at: str(h.at, 40) || nowIso(),
      kind: str(h.kind, 80) || 'note', text: str(h.text, 4000),
    })).slice(0, 500) : [],
    versions: Array.isArray(v.versions) ? v.versions.filter(isObj).map((x) => ({
      id: str(x.id, 160) || newId('ver'), at: str(x.at, 40) || nowIso(),
      summary: str(x.summary, 500), title: str(x.title, 300), body: str(x.body, 60000),
      status: LIFECYCLE.includes(x.status as LifecycleStatus) ? (x.status as LifecycleStatus) : status,
      type: RECORD_TYPES.includes(x.type as RecordType) ? (x.type as RecordType) : 'idea',
    })).slice(0, 200) : [],
    startDate: str(v.startDate, 40), completionDate: str(v.completionDate, 40),
    completedConfirmedAt: str(v.completedConfirmedAt, 40) || undefined,
    progress: Math.min(100, Math.max(0, typeof v.progress === 'number' ? v.progress : 0)),
    createdAt: str(v.createdAt, 40) || nowIso(), updatedAt: str(v.updatedAt, 40) || nowIso(),
    deletedAt: str(v.deletedAt, 40) || undefined,
    legacyKind: str(v.legacyKind, 40) || undefined, sample: v.sample === true,
  };
  // Completion guard: a record may not claim completed without confirmation.
  if (rec.status === 'completed' && !rec.completedConfirmedAt) rec.status = 'testing';
  return rec;
}

export function validateState(v: unknown): ImsaState {
  if (!isObj(v)) throw new Error('Expected an IMSA state object.');
  // Accept a V1 universe payload too.
  if (Array.isArray(v.thoughts) && Array.isArray(v.links) && !Array.isArray(v.records)) {
    const thoughts = (v.thoughts as unknown[]).filter(isObj) as unknown as Thought[];
    return migrateV1({ thoughts, links: v.links as Link[] });
  }
  if (!Array.isArray(v.records)) throw new Error('Expected a "records" array in the IMSA backup.');
  const records: KnowledgeRecord[] = []; const seen = new Set<string>();
  for (const raw of v.records) {
    const r = validateRecord(raw);
    if (r && !seen.has(r.id)) { seen.add(r.id); records.push(r); }
  }
  const links: Link[] = []; const pairs = new Set<string>();
  for (const raw of Array.isArray(v.links) ? v.links : []) {
    if (!isObj(raw)) continue;
    const id = str(raw.id, 160), s = str(raw.sourceId, 160), t = str(raw.targetId, 160);
    if (!id || !seen.has(s) || !seen.has(t) || s === t) continue;
    const pair = [s, t].sort().join('|');
    if (pairs.has(pair)) continue; pairs.add(pair);
    links.push({ id, sourceId: s, targetId: t, label: str(raw.label, 120), createdAt: str(raw.createdAt, 40) || nowIso() });
  }
  const arr = <T,>(x: unknown, fn: (o: Record<string, unknown>) => T | null): T[] =>
    Array.isArray(x) ? x.filter(isObj).map(fn).filter(Boolean) as T[] : [];
  return {
    version: 2, records, links,
    sources: arr(v.sources, (o) => str(o.id) ? {
      id: str(o.id, 160), name: str(o.name, 300) || 'source', kind: str(o.kind, 60),
      createdAt: str(o.createdAt, 40) || nowIso(), originalText: str(o.originalText, 500000) || undefined,
      dataUrl: typeof o.dataUrl === 'string' && o.dataUrl.startsWith('data:') ? o.dataUrl : undefined,
      mime: str(o.mime, 120) || undefined, size: typeof o.size === 'number' ? o.size : undefined,
      extractionStatus: ['extracted', 'partial', 'preserved-only'].includes(str(o.extractionStatus))
        ? (o.extractionStatus as SourceRecord['extractionStatus']) : 'preserved-only',
      provenance: str(o.provenance, 1000), warnings: strArr(o.warnings, 32),
    } : null),
    importQueue: arr(v.importQueue, (o) => str(o.id) ? {
      id: str(o.id, 160), sourceId: str(o.sourceId, 160), title: str(o.title, 300) || 'Untitled import',
      body: str(o.body, 60000),
      recordType: RECORD_TYPES.includes(o.recordType as RecordType) ? (o.recordType as RecordType) : 'idea',
      category: str(o.category, 120), tags: strArr(o.tags, 16),
      confidence: Math.min(1, Math.max(0, typeof o.confidence === 'number' ? o.confidence : 0.5)),
      signal: str(o.signal, 60), duplicateOfId: str(o.duplicateOfId, 160) || undefined,
      suggestedRelatedIds: strArr(o.suggestedRelatedIds, 16),
      status: ['pending', 'approved', 'rejected'].includes(str(o.status)) ? (o.status as ImportCandidate['status']) : 'pending',
      createdAt: str(o.createdAt, 40) || nowIso(), approvedRecordId: str(o.approvedRecordId, 160) || undefined,
    } : null),
    brainstormSessions: arr(v.brainstormSessions, (o) => str(o.id) ? {
      id: str(o.id, 160), title: str(o.title, 300) || 'Brainstorm',
      createdAt: str(o.createdAt, 40) || nowIso(), updatedAt: str(o.updatedAt, 40) || nowIso(),
      notes: str(o.notes, 20000),
      cards: arr(o.cards, (c) => str(c.id) ? {
        id: str(c.id, 160), title: str(c.title, 300) || 'Card', body: str(c.body, 8000),
        x: typeof c.x === 'number' ? c.x : 0, y: typeof c.y === 'number' ? c.y : 0,
        cluster: str(c.cluster, 80), recordId: str(c.recordId, 160) || undefined,
      } : null),
      connections: arr(o.connections, (c) => str(c.id) ? {
        id: str(c.id, 160), fromId: str(c.fromId, 160), toId: str(c.toId, 160), label: str(c.label, 120),
      } : null),
    } : null),
    tasks: arr(v.tasks, (o) => str(o.id) && seen.has(str(o.recordId)) ? {
      id: str(o.id, 160), recordId: str(o.recordId, 160), title: str(o.title, 300) || 'Task',
      status: ['todo', 'doing', 'done'].includes(str(o.status)) ? (o.status as TaskItem['status']) : 'todo',
      nextAction: o.nextAction === true, dueDate: str(o.dueDate, 40), createdAt: str(o.createdAt, 40) || nowIso(),
    } : null),
    milestones: arr(v.milestones, (o) => str(o.id) && seen.has(str(o.recordId)) ? {
      id: str(o.id, 160), recordId: str(o.recordId, 160), title: str(o.title, 300) || 'Milestone',
      date: str(o.date, 40), done: o.done === true, notes: str(o.notes, 4000),
    } : null),
  };
}

export function exportBackup(state: ImsaState): string {
  return JSON.stringify({ ...state, app: 'IMSA', version: 2, exportedAt: nowIso() }, null, 2);
}
export function importBackup(json: string): ImsaState {
  let parsed: unknown;
  try { parsed = JSON.parse(json); } catch { throw new Error('That file is not valid JSON.'); }
  return validateState(parsed);
}

/** Lifecycle transition with the completion-confirmation guard. */
export function transitionStatus(
  record: KnowledgeRecord, next: LifecycleStatus, opts: { confirmCompleted?: boolean } = {},
): KnowledgeRecord {
  if (next === 'completed' && !opts.confirmCompleted && !record.completedConfirmedAt) {
    throw new Error('Completion requires explicit user confirmation.');
  }
  const now = nowIso();
  return {
    ...record, status: next, updatedAt: now,
    completedConfirmedAt: next === 'completed' ? (record.completedConfirmedAt ?? now) : record.completedConfirmedAt,
    completionDate: next === 'completed' ? (record.completionDate || now.slice(0, 10)) : record.completionDate,
    progress: next === 'completed' ? 100 : record.progress,
    history: [...record.history, { id: newId('hist'), at: now, kind: 'status', text: `Status ${STATUS_LABEL[record.status]} → ${STATUS_LABEL[next]}${next === 'completed' ? ' (confirmed by user)' : ''}` }],
    versions: [...record.versions, { id: newId('ver'), at: now, summary: `Status → ${STATUS_LABEL[next]}`, title: record.title, body: record.body, status: next, type: record.type }],
  };
}

export function updateRecord(record: KnowledgeRecord, patch: Partial<KnowledgeRecord>, summary = 'Edited'): KnowledgeRecord {
  const now = nowIso();
  // Original description is preserved unless explicitly still empty.
  const originalDescription = record.originalDescription || patch.originalDescription || patch.body || record.body;
  const next: KnowledgeRecord = { ...record, ...patch, id: record.id, createdAt: record.createdAt, originalDescription, updatedAt: now };
  if (next.status === 'completed' && !next.completedConfirmedAt) next.status = record.status === 'completed' ? 'testing' : record.status;
  next.history = [...record.history, { id: newId('hist'), at: now, kind: 'edit', text: summary }];
  next.versions = [...record.versions, { id: newId('ver'), at: now, summary, title: next.title, body: next.body, status: next.status, type: next.type }];
  return next;
}

export function convertIdeaToProject(record: KnowledgeRecord): KnowledgeRecord {
  const now = nowIso();
  return {
    ...record, type: 'project', updatedAt: now,
    status: record.status === 'captured' ? 'exploring' : record.status,
    objective: record.objective || record.problem || record.body,
    history: [...record.history, { id: newId('hist'), at: now, kind: 'converted', text: 'Converted from idea to project, preserving identity and history.' }],
    versions: [...record.versions, { id: newId('ver'), at: now, summary: 'Converted to project', title: record.title, body: record.body, status: record.status, type: 'project' }],
  };
}

export function recordSearchText(r: KnowledgeRecord): string {
  return [r.title, r.body, r.originalDescription, r.problem, r.solution, r.category, r.tags.join(' '),
    r.type, r.status, r.technicalRequirements, r.objective, r.languages, r.frameworks, r.hardware,
    r.dependencies, r.architecture, r.specifications, r.outcome, r.lessons, r.nextAction,
    r.history.map((h) => h.text).join(' ')].join(' ').toLowerCase();
}
export function searchRecords(records: KnowledgeRecord[], query: string): KnowledgeRecord[] {
  const terms = tokenize(query);
  const active = records.filter((r) => !r.deletedAt);
  if (!terms.length) return active;
  return active
    .map((r) => {
      const text = recordSearchText(r);
      const title = r.title.toLowerCase();
      const score = terms.reduce((s, t) => s + (title.includes(t) ? 3 : 0) + (text.includes(t) ? 1 : 0), 0);
      return { r, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.r.updatedAt.localeCompare(a.r.updatedAt))
    .map((x) => x.r);
}

export interface IntelligenceAnswer { answer: string; recordIds: string[]; evidenceMissing: boolean; intent: string }

export function answerQuestion(state: ImsaState, question: string): IntelligenceAnswer {
  const q = question.toLowerCase();
  const records = state.records.filter((r) => !r.deletedAt);
  const projects = records.filter((r) => r.type === 'project');
  const done = (list: KnowledgeRecord[], answer: string, intent: string): IntelligenceAnswer => ({
    answer: list.length ? answer : 'No supporting records are stored for that yet. IMSA will not invent history — capture or import records first.',
    recordIds: list.map((r) => r.id), evidenceMissing: list.length === 0, intent,
  });
  const names = (list: KnowledgeRecord[]) => list.slice(0, 12).map((r) => `“${r.title}” (${STATUS_LABEL[r.status]})`).join(', ');

  if (/complet|finished|done/.test(q) && !/unfinished|not/.test(q)) {
    const list = projects.filter((r) => r.status === 'completed' && r.completedConfirmedAt);
    return done(list, `Confirmed completed projects: ${names(list)}.`, 'completed');
  }
  if (/built|build previously|what have i (built|made)/.test(q)) {
    return done(projects, `Projects in your archive: ${names(projects)}.`, 'built');
  }
  if (/technolog|stack|used|tools/.test(q)) {
    const tech = new Map<string, KnowledgeRecord[]>();
    for (const r of records) {
      const fields = [r.languages, r.frameworks, r.hardware, r.dependencies, r.technicalRequirements]
        .join(',').split(/[,;]/).map((x) => x.trim()).filter(Boolean);
      if (r.type === 'technology') fields.push(r.title);
      for (const f of fields) tech.set(f, [...(tech.get(f) ?? []), r]);
    }
    const list = [...new Set([...tech.values()].flat())];
    const summary = [...tech.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 14)
      .map(([name, rs]) => `${name} (${rs.length})`).join(', ');
    return done(list, `Technologies recorded across your records: ${summary}.`, 'technologies');
  }
  if (/problem|repeated|fail|challenge|stuck/.test(q)) {
    const list = records.filter((r) => r.problem || r.whatFailed || /problem|fail|bug|blocked/i.test(r.body));
    return done(list, `Records mentioning problems or failures: ${names(list)}. Open them to compare the exact problem statements.`, 'problems');
  }
  if (/unfinished|incomplete|paused|abandoned|still/.test(q)) {
    const list = projects.filter((r) => r.status !== 'completed');
    return done(list, `Unfinished projects: ${names(list)}.`, 'unfinished');
  }
  if (/share|common|component|overlap/.test(q)) {
    const byTag = new Map<string, KnowledgeRecord[]>();
    for (const r of projects) for (const t of [...r.tags, ...r.languages.split(',').map((x) => x.trim()), ...r.frameworks.split(',').map((x) => x.trim())].filter(Boolean)) {
      byTag.set(t.toLowerCase(), [...(byTag.get(t.toLowerCase()) ?? []), r]);
    }
    const shared = [...byTag.entries()].filter(([, rs]) => new Set(rs.map((r) => r.id)).size > 1);
    const list = [...new Set(shared.flatMap(([, rs]) => rs))];
    return done(list, `Shared components/tags: ${shared.slice(0, 10).map(([t, rs]) => `${t} → ${[...new Set(rs.map((r) => r.title))].join(' + ')}`).join('; ')}.`, 'shared');
  }
  if (/improve|upgrade|better/.test(q)) {
    const list = records.filter((r) => r.futureImprovements || r.lessons || r.status === 'paused');
    return done(list, `Improvement candidates from your own lessons/future notes: ${names(list)}.`, 'improve');
  }
  if (/combin|collid|together|new invention|what could i build/.test(q)) {
    const ideas = records.filter((r) => r.type === 'idea' || r.type === 'project');
    if (ideas.length < 2) return done([], '', 'combine');
    return {
      answer: 'Use the Brainstorming Laboratory collision engine on these stored concepts — combinations there are labelled hypotheses, not verified facts. Candidate concepts are linked below.',
      recordIds: ideas.slice(0, 8).map((r) => r.id), evidenceMissing: false, intent: 'combine',
    };
  }
  if (/unexplored|not explored|forgotten|old idea/.test(q)) {
    const linked = new Set(state.links.flatMap((l) => [l.sourceId, l.targetId]));
    const list = records.filter((r) => r.type === 'idea' && (r.status === 'captured' || !linked.has(r.id)))
      .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
    return done(list, `Unexplored or unconnected ideas, oldest first: ${names(list)}.`, 'unexplored');
  }
  const found = searchRecords(records, question).slice(0, 10);
  return done(found, `Found ${found.length} matching record${found.length === 1 ? '' : 's'}: ${names(found)}.`, 'search');
}

export function recordProgress(state: ImsaState, record: KnowledgeRecord): number {
  const tasks = state.tasks.filter((t) => t.recordId === record.id);
  const miles = state.milestones.filter((m) => m.recordId === record.id);
  const total = tasks.length + miles.length;
  if (!total) return record.status === 'completed' ? 100 : record.progress;
  const doneCount = tasks.filter((t) => t.status === 'done').length + miles.filter((m) => m.done).length;
  return Math.round((doneCount / total) * 100);
}

export function collisionDetails(a: KnowledgeRecord, b: KnowledgeRecord, shared: string[]) {
  return {
    reason: shared.length
      ? `Stored records share vocabulary around ${shared.join(', ')}, while belonging to different contexts (${RECORD_META[a.type].label} × ${RECORD_META[b.type].label}).`
      : 'Stored records are loosely related by keyword resonance across different contexts.',
    feasibility: `Start from existing assets in “${a.title}” and “${b.title}”. Feasibility is unproven until a prototype tests the shared mechanism, power/data constraints and user need.`,
    challenges: 'Integration complexity, unclear user, and the risk that only surface vocabulary transfers. Name the mechanism in one sentence before building.',
    experiments: [
      'Sketch the combined system on one page and label every arrow.',
      'Build the smallest visible prototype in one sitting and test it with one real user or dataset.',
      'Record the result as an experiment linked to both parent records.',
    ],
  };
}
