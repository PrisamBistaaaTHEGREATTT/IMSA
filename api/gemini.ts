/**
 * IMSA Gemini backend — Vercel serverless function (POST /api/gemini).
 *
 * Security: GEMINI_API_KEY is read from the server environment only and is
 * sent to Google in the `x-goog-api-key` header. It is never bundled into,
 * or returned to, the frontend. Set it in Vercel → Project → Settings →
 * Environment Variables (and optionally GEMINI_MODEL, default
 * "gemini-3.5-flash-lite"). Without a key this returns 503 not_configured and
 * the app falls back to its deterministic offline intelligence.
 *
 * API: official Gemini REST generateContent endpoint
 * POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent
 * (https://ai.google.dev/gemini-api/docs). A typed fetch is used instead of
 * the @google/genai SDK to keep the function dependency-free.
 *
 * Grounding: the client sends records retrieved from the user's own stored
 * memory (IndexedDB). The model is instructed to answer only from those
 * records, cite them as [record-id], and state missing evidence plainly.
 * The memory engine remains the source of truth; Gemini never writes memory.
 */

declare const process: { env: Record<string, string | undefined> };

interface RetrievedRecord {
  id: string; title: string; type: string; status: string;
  tags: string[]; excerpt: string; relationships: string[];
}
interface RequestBody {
  question?: unknown;
  records?: unknown;
  history?: unknown;
}

const MAX_QUESTION = 2_000;
const MAX_RECORDS = 8;
const TIMEOUT_MS = 25_000;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const strArr = (v: unknown, maxItems: number, maxLen: number) =>
  Array.isArray(v) ? v.slice(0, maxItems).map((x) => str(x, maxLen)).filter(Boolean) : [];

export function validateBody(body: unknown): { question: string; records: RetrievedRecord[]; history: Array<{ role: string; text: string }> } | null {
  if (typeof body !== 'object' || body === null) return null;
  const b = body as RequestBody;
  const question = str(b.question, MAX_QUESTION).trim();
  if (!question) return null;
  const records: RetrievedRecord[] = (Array.isArray(b.records) ? b.records : [])
    .slice(0, MAX_RECORDS)
    .flatMap((raw) => {
      if (typeof raw !== 'object' || raw === null) return [];
      const r = raw as Record<string, unknown>;
      const id = str(r.id, 120); const title = str(r.title, 300);
      if (!id || !title) return [];
      return [{
        id, title, type: str(r.type, 40), status: str(r.status, 40),
        tags: strArr(r.tags, 8, 60), excerpt: str(r.excerpt, 900),
        relationships: strArr(r.relationships, 8, 300),
      }];
    });
  const history = (Array.isArray(b.history) ? b.history : []).slice(-6).flatMap((raw) => {
    if (typeof raw !== 'object' || raw === null) return [];
    const h = raw as Record<string, unknown>;
    const text = str(h.text, 1_000).trim();
    return text ? [{ role: h.role === 'assistant' ? 'model' : 'user', text }] : [];
  });
  return { question, records, history };
}

export function buildPrompt(question: string, records: RetrievedRecord[]): string {
  const context = records.length
    ? records.map((r) => [
        `[${r.id}] ${r.title} (${r.type}, ${r.status})${r.tags.length ? ` tags: ${r.tags.join(', ')}` : ''}`,
        r.excerpt,
        r.relationships.length ? `Relationships: ${r.relationships.join('; ')}` : '',
      ].filter(Boolean).join('\n')).join('\n\n')
    : '(no stored records retrieved)';
  return [
    'You are the intelligence layer of IMSA, a personal memory system.',
    'Answer ONLY from the stored records below. They are the source of truth.',
    'Cite every claim with its record id in square brackets, e.g. [record-123].',
    'If the records do not contain the answer, say plainly that the evidence is',
    'missing from stored memory. Never invent memories, projects, dates or facts.',
    'Explain connections between records only when a stored relationship or the',
    'record text supports it; label speculation as a hypothesis.',
    'Be concise and specific.',
    '',
    '--- STORED RECORDS ---',
    context,
    '--- END RECORDS ---',
    '',
    `Question: ${question}`,
  ].join('\n');
}

/** Extract [record-id] citations, keeping only ids that were actually sent. */
export function extractCitations(answer: string, records: RetrievedRecord[]) {
  const byId = new Map(records.map((r) => [r.id, r.title]));
  const seen = new Set<string>();
  const citations: Array<{ id: string; title: string }> = [];
  for (const match of answer.matchAll(/\[([^\]\s]{1,120})\]/g)) {
    const id = match[1];
    if (byId.has(id) && !seen.has(id)) {
      seen.add(id);
      citations.push({ id, title: byId.get(id)! });
    }
  }
  return citations;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

export async function POST(req: Request): Promise<Response> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return json(503, {
      code: 'not_configured',
      error: 'Gemini is not configured on the server. Set GEMINI_API_KEY in the deployment environment. Offline intelligence remains available.',
    });
  }
  let parsed: ReturnType<typeof validateBody>;
  try { parsed = validateBody(await req.json()); } catch { parsed = null; }
  if (!parsed) return json(400, { error: 'A question is required.', code: 'upstream' });

  const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').replace(/[^a-zA-Z0-9._-]/g, '');
  const contents = [
    ...parsed.history.map((h) => ({ role: h.role, parts: [{ text: h.text }] })),
    { role: 'user', parts: [{ text: buildPrompt(parsed.question, parsed.records) }] },
  ];
  let upstream: Response;
  try {
    upstream = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({ contents, generationConfig: { temperature: 0.3, maxOutputTokens: 1024 } }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
    return json(timedOut ? 504 : 502, {
      code: timedOut ? 'timeout' : 'upstream',
      error: timedOut ? 'Gemini timed out. Try again, or use offline intelligence.' : 'Could not reach Gemini.',
    });
  }
  if (upstream.status === 429) {
    return json(429, { code: 'rate_limited', error: 'Gemini rate limit reached. Wait a moment, or use offline intelligence.' });
  }
  if (!upstream.ok) {
    // Do not echo upstream bodies (may contain key/project details) to the client.
    return json(502, { code: 'upstream', error: `Gemini request failed (${upstream.status}). Check the server API key and model.` });
  }
  const data = await upstream.json().catch(() => null) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  } | null;
  const answer = data?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim();
  if (!answer) return json(502, { code: 'upstream', error: 'Gemini returned no answer.' });
  const citations = extractCitations(answer, parsed.records);
  return json(200, {
    answer, citations,
    evidenceMissing: citations.length === 0 || /evidence is missing|not (in|contained in) (your )?stored/i.test(answer),
    model,
  });
}
