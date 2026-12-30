export type ThoughtKind = 'thought' | 'project' | 'discovery' | 'idea' | 'question';

export interface Thought {
  id: string;
  title: string;
  body: string;
  kind: ThoughtKind;
  tags: string[];
  /** 1 (faint) … 5 (blazing). Drives node size and glow. */
  intensity: number;
  createdAt: string;
  updatedAt: string;
  /** V2 spatial identity (optional; V1 thoughts omit these). */
  shape?: string;
  colorHex?: string;
}

export interface Link {
  id: string;
  sourceId: string;
  targetId: string;
  /** Optional relationship label, e.g. "inspired by", "blocks", "tests". */
  label: string;
  createdAt: string;
}

export interface UniverseData {
  thoughts: Thought[];
  links: Link[];
}

export interface Cluster {
  id: string;
  /** Human-readable name derived from the cluster's strongest keywords. */
  name: string;
  keywords: string[];
  thoughtIds: string[];
  color: string;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const KIND_META: Record<
  ThoughtKind,
  { label: string; plural: string; color: string; hint: string }
> = {
  thought: { label: 'Thought', plural: 'Thoughts', color: '#8ab4ff', hint: 'A reflection or observation' },
  project: { label: 'Project', plural: 'Projects', color: '#f2c879', hint: 'Something you are building' },
  discovery: { label: 'Discovery', plural: 'Discoveries', color: '#9fe8c1', hint: 'Something you found or learned' },
  idea: { label: 'Idea', plural: 'Ideas', color: '#ff9db1', hint: 'A possibility worth exploring' },
  question: { label: 'Question', plural: 'Questions', color: '#c4a7ff', hint: 'An open unknown' },
};

export const CLUSTER_PALETTE = [
  '#8ab4ff',
  '#f2c879',
  '#9fe8c1',
  '#ff9db1',
  '#c4a7ff',
  '#7de3e0',
  '#ffb27d',
  '#a8e063',
  '#f78ad3',
  '#93c5fd',
];

export function newId(prefix = 'n'): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand}`;
}

/** Deterministic 32-bit hash of a string (FNV-1a). */
export function hashString(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic pseudo-random in [0, 1) from a seed string + salt. */
export function seededRandom(seed: string, salt = 0): number {
  let h = hashString(`${seed}#${salt}`);
  h ^= h << 13;
  h ^= h >>> 17;
  h ^= h << 5;
  return (h >>> 0) / 4294967296;
}
