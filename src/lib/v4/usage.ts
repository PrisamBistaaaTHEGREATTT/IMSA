/** V4 AI usage accounting + client-side throttling (per workspace). */
import { newId } from '../../types';
import type { UsageEvent, V4WorkspaceData } from './types';

export const MAX_ANALYSE_PER_HOUR = 15;
export const OFFLINE_MODEL = 'offline-local';
const MAX_USAGE_EVENTS = 5000;

export type UsageInput = Omit<UsageEvent, 'id' | 'at'>
  & Partial<Pick<UsageEvent, 'id' | 'at'>>;

/** Append a usage event, returning new data. totalTokens is derived from
 *  prompt+output when the provider did not report it. */
export function recordUsage(data: V4WorkspaceData, event: UsageInput): V4WorkspaceData {
  const totalTokens = event.totalTokens
    ?? ((event.promptTokens ?? 0) + (event.outputTokens ?? 0) || undefined);
  const entry: UsageEvent = {
    ...event,
    id: event.id ?? newId('usage'),
    at: event.at ?? new Date().toISOString(),
    totalTokens,
  };
  return { ...data, usage: [...data.usage, entry].slice(-MAX_USAGE_EVENTS) };
}

export interface UsageSummary {
  totalRequests: number;
  todayRequests: number;
  totalTokens: number;
  todayTokens: number;
  byKind: Record<'analyse' | 'ask', { requests: number; tokens: number }>;
  lastError?: { at: string; kind: 'analyse' | 'ask'; code?: string };
}

/** "Today" is the UTC calendar day of `now` (deterministic across devices). */
export function usageSummary(
  data: V4WorkspaceData, now: Date = new Date(),
): UsageSummary {
  const today = now.toISOString().slice(0, 10);
  const summary: UsageSummary = {
    totalRequests: data.usage.length, todayRequests: 0,
    totalTokens: 0, todayTokens: 0,
    byKind: { analyse: { requests: 0, tokens: 0 }, ask: { requests: 0, tokens: 0 } },
  };
  let lastError: UsageSummary['lastError'];
  for (const e of data.usage) {
    const tokens = e.totalTokens ?? ((e.promptTokens ?? 0) + (e.outputTokens ?? 0));
    summary.totalTokens += tokens;
    summary.byKind[e.kind].requests += 1;
    summary.byKind[e.kind].tokens += tokens;
    if (e.at.slice(0, 10) === today) {
      summary.todayRequests += 1;
      summary.todayTokens += tokens;
    }
    if (!e.ok && (!lastError || e.at >= lastError.at)) {
      lastError = { at: e.at, kind: e.kind, code: e.code };
    }
  }
  summary.lastError = lastError;
  return summary;
}

/** Exponential backoff for retry attempt 1, 2, 3… capped at 60s. */
export function backoffMs(attempt: number): number {
  if (attempt <= 0) return 0;
  return Math.min(60_000, 1000 * 2 ** (attempt - 1));
}

const isRemoteAnalyse = (e: UsageEvent): boolean =>
  e.kind === 'analyse' && e.model !== OFFLINE_MODEL;

/**
 * True when another remote analysis should wait: the rolling-hour analyse
 * budget is spent, or a recent 429 is still inside its backoff window
 * (window grows with the number of 429s in the last hour).
 */
export function shouldThrottle(
  data: V4WorkspaceData, now: Date = new Date(),
): boolean {
  const nowMs = now.getTime();
  const hourAgo = nowMs - 3_600_000;
  let analyseLastHour = 0;
  let rateLimitedLastHour = 0;
  let latest429 = 0;
  for (const e of data.usage) {
    const at = Date.parse(e.at);
    if (!Number.isFinite(at) || at <= hourAgo || at > nowMs) continue;
    if (isRemoteAnalyse(e)) analyseLastHour += 1;
    if (!e.ok && e.code === '429') {
      rateLimitedLastHour += 1;
      latest429 = Math.max(latest429, at);
    }
  }
  if (analyseLastHour >= MAX_ANALYSE_PER_HOUR) return true;
  if (latest429 && nowMs - latest429 < backoffMs(rateLimitedLastHour)) return true;
  return false;
}
