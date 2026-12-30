import type { Link, Thought, ThoughtKind, UniverseData } from '../types';
import { seedUniverse } from './seed';

export const STORAGE_KEY = 'imsa.universe.v1';
const KINDS: ThoughtKind[] = ['thought', 'project', 'discovery', 'idea', 'question'];

export type LoadSource = 'stored' | 'seeded' | 'recovered';

export interface LoadResult {
  data: UniverseData;
  source: LoadSource;
  /** Human-readable problem description when source is "recovered". */
  error?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function cleanString(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : null;
}

/** Validate + normalise one thought; returns null when unusable. */
export function validateThought(value: unknown): Thought | null {
  if (!isRecord(value)) return null;
  const id = cleanString(value.id, 120);
  const title = cleanString(value.title, 160);
  if (!id || !title) return null;
  const kind = KINDS.includes(value.kind as ThoughtKind)
    ? (value.kind as ThoughtKind)
    : 'thought';
  const tags = Array.isArray(value.tags)
    ? [...new Set(value.tags.map((tag) => cleanString(tag, 40)).filter(Boolean) as string[])].slice(0, 12)
    : [];
  const intensityRaw = typeof value.intensity === 'number' ? value.intensity : 3;
  const intensity = Math.min(5, Math.max(1, Math.round(intensityRaw)));
  const now = new Date().toISOString();
  return {
    id,
    title,
    body: typeof value.body === 'string' ? value.body.slice(0, 8000) : '',
    kind,
    tags,
    intensity,
    createdAt: cleanString(value.createdAt, 40) ?? now,
    updatedAt: cleanString(value.updatedAt, 40) ?? now,
  };
}

export function validateLink(value: unknown, thoughtIds: Set<string>): Link | null {
  if (!isRecord(value)) return null;
  const id = cleanString(value.id, 120);
  const sourceId = cleanString(value.sourceId, 120);
  const targetId = cleanString(value.targetId, 120);
  if (!id || !sourceId || !targetId) return null;
  if (sourceId === targetId) return null;
  if (!thoughtIds.has(sourceId) || !thoughtIds.has(targetId)) return null;
  return {
    id,
    sourceId,
    targetId,
    label: typeof value.label === 'string' ? value.label.slice(0, 60) : '',
    createdAt: cleanString(value.createdAt, 40) ?? new Date().toISOString(),
  };
}

/**
 * Validate an unknown payload into a UniverseData. Throws with a readable
 * message when the shape is fundamentally wrong; silently drops individual
 * broken records and duplicate/self links so one bad row cannot brick the app.
 */
export function validateUniverse(value: unknown): UniverseData {
  if (!isRecord(value) || !Array.isArray(value.thoughts) || !Array.isArray(value.links)) {
    throw new Error('Expected an object with "thoughts" and "links" arrays.');
  }
  const thoughts: Thought[] = [];
  const seenIds = new Set<string>();
  for (const raw of value.thoughts) {
    const thought = validateThought(raw);
    if (thought && !seenIds.has(thought.id)) {
      seenIds.add(thought.id);
      thoughts.push(thought);
    }
  }
  const links: Link[] = [];
  const seenPairs = new Set<string>();
  for (const raw of value.links) {
    const link = validateLink(raw, seenIds);
    if (!link) continue;
    const pair = [link.sourceId, link.targetId].sort().join('|');
    if (seenPairs.has(pair)) continue;
    seenPairs.add(pair);
    links.push(link);
  }
  return { thoughts, links };
}

export interface UniverseRepository {
  load(): LoadResult;
  save(data: UniverseData): void;
  clear(): void;
}

/**
 * Local persistence (used because no Supabase credentials are available in
 * this environment). The repository interface is the seam where a Supabase
 * implementation drops in — see supabase/schema.sql.
 */
export class LocalUniverseRepository implements UniverseRepository {
  constructor(private readonly storage: Storage | null = defaultStorage()) {}

  load(): LoadResult {
    if (!this.storage) {
      return {
        data: seedUniverse(),
        source: 'recovered',
        error: 'Local storage is unavailable in this browser, so changes will not persist.',
      };
    }
    let raw: string | null = null;
    try {
      raw = this.storage.getItem(STORAGE_KEY);
    } catch {
      return {
        data: seedUniverse(),
        source: 'recovered',
        error: 'Local storage could not be read, so IMSA started from the sample universe.',
      };
    }
    if (raw === null) {
      const data = seedUniverse();
      try {
        this.storage.setItem(STORAGE_KEY, JSON.stringify(data));
      } catch {
        /* first-run seeding is best-effort; save() will surface real errors */
      }
      return { data, source: 'seeded' };
    }
    try {
      return { data: validateUniverse(JSON.parse(raw)), source: 'stored' };
    } catch (error) {
      return {
        data: seedUniverse(),
        source: 'recovered',
        error: `Saved data was corrupted (${error instanceof Error ? error.message : 'unknown error'}). IMSA restored the sample universe; your previous data was left untouched in storage.`,
      };
    }
  }

  save(data: UniverseData): void {
    if (!this.storage) throw new Error('Local storage is unavailable.');
    this.storage.setItem(STORAGE_KEY, JSON.stringify(data));
  }

  clear(): void {
    this.storage?.removeItem(STORAGE_KEY);
  }
}

function defaultStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function exportUniverse(data: UniverseData): string {
  return JSON.stringify(
    { app: 'IMSA', version: 1, exportedAt: new Date().toISOString(), ...data },
    null,
    2,
  );
}

export function importUniverse(json: string): UniverseData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  return validateUniverse(parsed);
}
