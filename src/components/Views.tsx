import { useMemo, useState } from 'react';
import { ArrowRight, Brain, Link2, Search, Send, Sparkles } from 'lucide-react';
import { RECORD_META, STATUS_LABEL, searchRecords } from '../lib/v2';
import { AiUnavailableError, geminiProvider, offlineProvider, type AiAnswer } from '../lib/ai/provider';
import { active, Badge, Btn, Header, inputCls, RecordCard, type Api } from './Sections';
import type { AppMode } from '../lib/mode';

export function SearchView({ api, initialQuery }: { api: Api; initialQuery: string }) {
  const [q, setQ] = useState(initialQuery);
  const records = active(api.state);
  const results = useMemo(() => (q.trim() ? searchRecords(records, q) : []), [records, q]);
  return <div>
    <Header kicker="across every stored memory" title="Search"
      sub="Titles, bodies, tags, categories and next actions. Nothing leaves this browser." />
    <div className="flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.04] px-5">
      <Search size={16} className="shrink-0 text-[#7d90b5]" />
      <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search memories"
        placeholder="Search memories…" className="min-w-0 flex-1 bg-transparent py-3.5 text-[15px] text-white placeholder:text-[#5d6f92]" />
    </div>
    {q.trim() && <p className="mt-4 text-sm text-[#7d90b5]">{results.length} result{results.length === 1 ? '' : 's'} for “{q}”</p>}
    {results.length > 0 && <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {results.map((r) => <RecordCard key={r.id} api={api} record={r} />)}</div>}
    {q.trim() && results.length === 0 &&
      <p className="mt-10 text-center text-sm text-[#7d90b5]">No stored memory matches. IMSA does not invent results.</p>}
  </div>;
}

export function ConnectionsView({ api, onOpenInUniverse }: { api: Api; onOpenInUniverse: (id: string) => void }) {
  const records = active(api.state);
  const byId = new Map(records.map((r) => [r.id, r]));
  const links = api.state.links.filter((l) => byId.has(l.sourceId) && byId.has(l.targetId));
  const degree = new Map<string, number>();
  for (const l of links) {
    degree.set(l.sourceId, (degree.get(l.sourceId) ?? 0) + 1);
    degree.set(l.targetId, (degree.get(l.targetId) ?? 0) + 1);
  }
  const hubs = [...records].sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0)).slice(0, 6);
  const unconnected = records.filter((r) => !degree.get(r.id));
  return <div>
    <Header kicker="stored relationships only" title="Connections"
      sub="Every line here is a relationship you stored — never an inferred one. Similarity suggestions live in the Universe detail panel until you accept them."
      actions={<Btn onClick={() => api.go('spatial')}>Open in Universe</Btn>} />
    <div className="grid gap-8 lg:grid-cols-[1fr_320px]">
      <section aria-label="Stored relationships">
        <h3 className="text-sm font-medium tracking-[0.14em] text-[#93a4c4] uppercase">{links.length} relationships</h3>
        {links.length === 0
          ? <p className="mt-4 text-sm text-[#7d90b5]">No relationships stored yet. Select a node in the Universe and choose Connect.</p>
          : <ul className="mt-3 divide-y divide-white/[0.06]">
              {links.map((l) => {
                const a = byId.get(l.sourceId)!; const b = byId.get(l.targetId)!;
                return <li key={l.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
                  <button type="button" onClick={() => api.openRecord(a.id)} className="cursor-pointer font-medium text-white hover:text-[#8ab4ff]">{a.title}</button>
                  <span className="flex items-center gap-1 text-xs text-[#5d6f92]"><Link2 size={12} />{l.label || 'connected to'}<ArrowRight size={12} /></span>
                  <button type="button" onClick={() => api.openRecord(b.id)} className="cursor-pointer font-medium text-white hover:text-[#8ab4ff]">{b.title}</button>
                  <button type="button" onClick={() => onOpenInUniverse(a.id)}
                    className="ml-auto cursor-pointer text-xs text-[#7d90b5] hover:text-white">view in universe</button>
                </li>;
              })}
            </ul>}
      </section>
      <aside>
        <h3 className="text-sm font-medium tracking-[0.14em] text-[#93a4c4] uppercase">Most connected</h3>
        <ul className="mt-3 space-y-2">{hubs.map((r) => <li key={r.id}>
          <button type="button" onClick={() => onOpenInUniverse(r.id)}
            className="flex w-full cursor-pointer items-center gap-2 rounded-2xl border border-white/[0.07] bg-white/[0.02] px-4 py-2.5 text-left text-sm hover:border-[#8ab4ff]/40">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: RECORD_META[r.type].color }} />
            <span className="min-w-0 flex-1 truncate text-white">{r.title}</span>
            <span className="text-xs text-[#5d6f92]">{degree.get(r.id) ?? 0}</span>
          </button></li>)}</ul>
        <h3 className="mt-8 text-sm font-medium tracking-[0.14em] text-[#93a4c4] uppercase">Not yet connected · {unconnected.length}</h3>
        <ul className="mt-3 space-y-1.5">{unconnected.slice(0, 10).map((r) => <li key={r.id}>
          <button type="button" onClick={() => api.openRecord(r.id)}
            className="cursor-pointer text-left text-sm text-[#aebfdd] hover:text-white">
            {r.title} <span className="text-xs text-[#5d6f92]">· {STATUS_LABEL[r.status]}</span>
          </button></li>)}</ul>
      </aside>
    </div>
  </div>;
}

interface Turn { role: 'user' | 'assistant'; text: string; answer?: AiAnswer }

const PRESETS = [
  'What am I currently building?',
  'Which projects are unfinished?',
  'What technologies do I keep using?',
  'What could I combine?',
];

export function AssistantView({ api, mode }: { api: Api; mode: AppMode }) {
  const [q, setQ] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const ask = async (question: string) => {
    const text = question.trim();
    if (!text || busy) return;
    setQ(''); setBusy(true); setNotice(null);
    const history = turns.map((t) => ({ role: t.role, text: t.text }));
    setTurns((t) => [...t, { role: 'user', text }]);
    try {
      let answer: AiAnswer;
      if (mode === 'gemini') {
        try {
          answer = await geminiProvider.ask(api.state, text, history);
        } catch (e) {
          if (!(e instanceof AiUnavailableError)) throw e;
          setNotice(`${e.message} Answered with offline intelligence instead — no answer was faked.`);
          answer = await offlineProvider.ask(api.state, text, history);
        }
      } else {
        answer = await offlineProvider.ask(api.state, text, history);
      }
      setTurns((t) => [...t, { role: 'assistant', text: answer.answer, answer }]);
    } finally { setBusy(false); }
  };

  return <div className="mx-auto max-w-3xl">
    <Header kicker="grounded in your stored memory" title="Assistant"
      sub={mode === 'gemini'
        ? 'Gemini Mode: Gemini reasons over records retrieved from your own memory and cites them.'
        : 'Offline Mode: the deterministic offline engine answers from your stored records. Nothing leaves this browser.'} />
    <div className="mb-5 flex flex-wrap items-center gap-2" aria-label="Current mode">
      <span className="flex items-center gap-2 rounded-full border border-[#8ab4ff]/60 bg-[#8ab4ff]/10 px-4 py-2 text-sm text-white">
        {mode === 'gemini' ? <><Sparkles size={15} /> Gemini Mode</> : <><Brain size={15} /> Offline Mode</>}
      </span>
      <span className="text-xs text-[#5d6f92]">{mode === 'gemini'
        ? 'Gemini runs server-side; your API key never reaches the browser.'
        : 'Switch to Gemini Mode in the top bar for Gemini conversations.'}</span>
    </div>

    {turns.length === 0 && <div className="flex flex-wrap gap-2">
      {PRESETS.map((p) => <button key={p} type="button" onClick={() => void ask(p)}
        className="cursor-pointer rounded-full border border-white/12 bg-white/[0.03] px-3.5 py-1.5 text-xs text-[#aebfdd] hover:border-[#8ab4ff]/60 hover:text-white">{p}</button>)}
    </div>}

    <div className="space-y-5" aria-live="polite">
      {turns.map((turn, i) => turn.role === 'user'
        ? <p key={i} className="ml-auto w-fit max-w-[85%] rounded-3xl bg-[#8ab4ff]/12 px-5 py-3 text-[15px] text-white">{turn.text}</p>
        : <section key={i} className="rounded-3xl border border-white/[0.08] bg-white/[0.02] p-6">
            <Badge color={turn.answer?.evidenceMissing ? '#ffb27d' : '#8ab4ff'}>
              {turn.answer?.provider === 'gemini' ? 'Gemini · grounded' : 'Offline intelligence'}
              {turn.answer?.evidenceMissing ? ' · missing evidence' : ''}
            </Badge>
            <p className="mt-3 text-[15px] leading-relaxed whitespace-pre-wrap text-[#d5e1fa]">{turn.text}</p>
            {turn.answer && turn.answer.citations.length > 0 && <div className="mt-4">
              <h3 className="text-xs tracking-[0.14em] text-[#93a4c4] uppercase">Supporting records</h3>
              <div className="mt-2 flex flex-wrap gap-2">{turn.answer.citations.map((c) =>
                <button key={c.id} type="button" onClick={() => api.openRecord(c.id)}
                  className="cursor-pointer rounded-full border border-[#8ab4ff]/40 bg-[#8ab4ff]/10 px-3.5 py-1.5 text-sm text-white hover:bg-[#8ab4ff]/20">{c.title}</button>)}
              </div></div>}
          </section>)}
      {busy && <p className="text-sm text-[#7d90b5]" role="status">Retrieving from your memory…</p>}
      {notice && <p role="status" className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-[#aebfdd]">{notice}</p>}
    </div>

    <form className="sticky bottom-4 mt-8 flex gap-2" onSubmit={(e) => { e.preventDefault(); void ask(q); }}>
      <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Ask the assistant"
        placeholder="Ask about your memories, projects, connections…"
        className={inputCls + ' min-w-0 flex-1 rounded-full px-5 py-3.5'} />
      <Btn primary submit disabled={busy || !q.trim()}><Send size={16} /> Ask</Btn>
    </form>
  </div>;
}
