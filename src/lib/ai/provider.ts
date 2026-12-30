import { searchRecords, answerQuestion, type ImsaState, type KnowledgeRecord } from '../v2';

/**
 * Modular AI provider layer.
 * - `offline`  : deterministic retrieval over stored records. Always available,
 *                source of truth, never fabricates memory.
 * - `gemini`   : Google Gemini via the server-side /api/gemini function.
 *                The API key never reaches the browser.
 * Add providers by implementing AiProvider; the UI depends only on this shape.
 */
export interface RetrievedRecord {
  id: string; title: string; type: string; status: string;
  tags: string[]; excerpt: string; relationships: string[];
}
export interface AiAnswer {
  provider: string;
  answer: string;
  citations: Array<{ id: string; title: string }>;
  evidenceMissing: boolean;
}
export interface AiProvider {
  id: string;
  label: string;
  ask(state: ImsaState, question: string, history: Array<{ role: 'user' | 'assistant'; text: string }>): Promise<AiAnswer>;
}

const excerpt = (r: KnowledgeRecord) =>
  [r.body, r.problem, r.solution, r.nextAction && `Next: ${r.nextAction}`]
    .filter(Boolean).join('\n').slice(0, 900);

/** Grounded retrieval: rank actual stored records, attach their real relationships. */
export function retrieveRecords(state: ImsaState, question: string, limit = 8): RetrievedRecord[] {
  const active = state.records.filter((r) => !r.deletedAt);
  const byId = new Map(active.map((r) => [r.id, r]));
  let hits = searchRecords(active, question);
  if (!hits.length) {
    // Broad questions ("what am I building?") fall back to most recently tended records.
    hits = [...active].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  return hits.slice(0, limit).map((r) => ({
    id: r.id, title: r.title, type: r.type, status: r.status, tags: r.tags.slice(0, 8),
    excerpt: excerpt(r),
    relationships: state.links
      .filter((l) => l.sourceId === r.id || l.targetId === r.id)
      .map((l) => {
        const other = byId.get(l.sourceId === r.id ? l.targetId : l.sourceId);
        return other ? `${l.label || 'connected to'}: ${other.title} [${other.id}]` : '';
      }).filter(Boolean).slice(0, 8),
  }));
}

export const offlineProvider: AiProvider = {
  id: 'offline',
  label: 'Offline intelligence',
  async ask(state, question) {
    const r = answerQuestion(state, question);
    const byId = new Map(state.records.map((x) => [x.id, x]));
    return {
      provider: 'offline', answer: r.answer, evidenceMissing: r.evidenceMissing,
      citations: r.recordIds.flatMap((id) => {
        const rec = byId.get(id); return rec ? [{ id, title: rec.title }] : [];
      }),
    };
  },
};

export class AiUnavailableError extends Error {
  code: 'not_configured' | 'rate_limited' | 'timeout' | 'upstream' | 'network';
  constructor(code: AiUnavailableError['code'], message: string) {
    super(message); this.code = code;
  }
}

export const geminiProvider: AiProvider = {
  id: 'gemini',
  label: 'Gemini',
  async ask(state, question, history) {
    const records = retrieveRecords(state, question);
    let res: Response;
    try {
      res = await fetch('/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, records, history: history.slice(-6) }),
        signal: AbortSignal.timeout(35_000),
      });
    } catch {
      throw new AiUnavailableError('network',
        'Gemini endpoint unreachable (static hosting without the /api function, or offline). Offline intelligence still works.');
    }
    const data = await res.json().catch(() => ({})) as {
      answer?: string; citations?: Array<{ id: string; title: string }>;
      evidenceMissing?: boolean; error?: string; code?: AiUnavailableError['code'];
    };
    if (!res.ok || !data.answer) {
      throw new AiUnavailableError(data.code ?? 'upstream',
        data.error ?? `Gemini request failed (${res.status}).`);
    }
    // Citations are only trusted if they point at records we actually sent.
    const sent = new Map(records.map((r) => [r.id, r.title]));
    const citations = (data.citations ?? []).filter((c) => sent.has(c.id))
      .map((c) => ({ id: c.id, title: sent.get(c.id)! }));
    return { provider: 'gemini', answer: data.answer, citations, evidenceMissing: !!data.evidenceMissing };
  },
};

export const PROVIDERS: AiProvider[] = [geminiProvider, offlineProvider];
