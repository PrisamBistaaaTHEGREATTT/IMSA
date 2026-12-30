import { CLUSTER_PALETTE, hashString, type Cluster, type Thought } from '../types';

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'when', 'what',
  'how', 'why', 'can', 'could', 'should', 'would', 'are', 'was', 'were', 'will',
  'have', 'has', 'had', 'not', 'but', 'all', 'any', 'each', 'other', 'than',
  'then', 'them', 'they', 'their', 'there', 'these', 'those', 'about', 'over',
  'under', 'more', 'most', 'some', 'such', 'only', 'also', 'just', 'like',
  'make', 'made', 'using', 'use', 'used', 'way', 'ways', 'one', 'two', 'new',
  'get', 'gets', 'per', 'via', 'its', 'it', 'is', 'in', 'on', 'of', 'to', 'a',
  'an', 'or', 'if', 'so', 'as', 'at', 'by', 'be', 'we', 'you', 'i', 'my', 'our',
  'your', 'me', 'us', 'do', 'does', 'did', 'been', 'being', 'out', 'up', 'down',
  'must', 'every', 'without', 'within', 'between', 'through', 'before', 'after',
  'again', 'once', 'own', 'same', 'too', 'very', 'really', 'much', 'many',
]);

/** Light suffix stemming so "learning" / "learned" / "learns" meet. */
function stem(word: string): string {
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith('ed')) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .map((w) => stem(w.trim()))
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

/**
 * Weighted term-frequency vector for a thought.
 * Title terms count ×3, tags ×4 (tags are deliberate signals), body ×1.
 */
export function termVector(thought: Thought): Map<string, number> {
  const vector = new Map<string, number>();
  const add = (term: string, weight: number) =>
    vector.set(term, (vector.get(term) ?? 0) + weight);
  for (const term of tokenize(thought.title)) add(term, 3);
  for (const tag of thought.tags) for (const term of tokenize(tag)) add(term, 4);
  for (const term of tokenize(thought.body)) add(term, 1);
  return vector;
}

export function cosineSimilarity(a: Map<string, number>, b: Map<string, number>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [term, weight] of a) {
    normA += weight * weight;
    const other = b.get(term);
    if (other) dot += weight * other;
  }
  for (const weight of b.values()) normB += weight * weight;
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function sharedTerms(a: Thought, b: Thought, limit = 5): string[] {
  const va = termVector(a);
  const vb = termVector(b);
  const shared: Array<[string, number]> = [];
  for (const [term, weight] of va) {
    const other = vb.get(term);
    if (other) shared.push([term, Math.min(weight, other)]);
  }
  return shared
    .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
    .slice(0, limit)
    .map(([term]) => term);
}

export function topKeywords(thoughts: Thought[], limit = 3): string[] {
  const totals = new Map<string, number>();
  for (const thought of thoughts) {
    for (const [term, weight] of termVector(thought)) {
      totals.set(term, (totals.get(term) ?? 0) + weight);
    }
  }
  return [...totals.entries()]
    .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
    .slice(0, limit)
    .map(([term]) => term);
}

function titleCase(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** Similarity at or above this joins two thoughts into one cluster. */
export const CLUSTER_THRESHOLD = 0.16;

/**
 * Group thoughts into visual clusters with union-find over keyword similarity.
 * A shared tag also joins thoughts (tags are explicit user signals).
 * Singletons are returned as one "Drifting" cluster so the layout can scatter
 * them on an outer ring instead of pretending they belong together.
 */
export function computeClusters(thoughts: Thought[]): Cluster[] {
  if (thoughts.length === 0) return [];

  const parent = new Map<string, string>(thoughts.map((t) => [t.id, t.id]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root) as string;
    let current = id;
    while (parent.get(current) !== root) {
      const next = parent.get(current) as string;
      parent.set(current, root);
      current = next;
    }
    return root;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  const vectors = new Map(thoughts.map((t) => [t.id, termVector(t)]));
  for (let i = 0; i < thoughts.length; i += 1) {
    for (let j = i + 1; j < thoughts.length; j += 1) {
      const a = thoughts[i];
      const b = thoughts[j];
      const sharedTag = a.tags.some((tag) =>
        b.tags.some((other) => other.toLowerCase() === tag.toLowerCase()),
      );
      const similarity = cosineSimilarity(
        vectors.get(a.id) as Map<string, number>,
        vectors.get(b.id) as Map<string, number>,
      );
      if (sharedTag || similarity >= CLUSTER_THRESHOLD) union(a.id, b.id);
    }
  }

  const groups = new Map<string, Thought[]>();
  for (const thought of thoughts) {
    const root = find(thought.id);
    const group = groups.get(root) ?? [];
    group.push(thought);
    groups.set(root, group);
  }

  const multi: Thought[][] = [];
  const singletons: Thought[] = [];
  for (const group of groups.values()) {
    if (group.length >= 2) multi.push(group);
    else singletons.push(group[0]);
  }
  // Stable ordering: biggest clusters first, then by first title.
  multi.sort(
    (a, b) =>
      b.length - a.length ||
      a.map((t) => t.title).sort()[0].localeCompare(b.map((t) => t.title).sort()[0]),
  );

  const clusters: Cluster[] = multi.map((group, index) => {
    const keywords = topKeywords(group, 3);
    const name =
      keywords.length >= 2
        ? `${titleCase(keywords[0])} & ${titleCase(keywords[1])}`
        : titleCase(keywords[0] ?? 'Untitled');
    return {
      id: `cluster-${hashString(group.map((t) => t.id).sort().join('|')).toString(36)}`,
      name,
      keywords,
      thoughtIds: group.map((t) => t.id),
      color: CLUSTER_PALETTE[index % CLUSTER_PALETTE.length],
    };
  });

  if (singletons.length > 0) {
    clusters.push({
      id: 'cluster-drifting',
      name: 'Drifting thoughts',
      keywords: topKeywords(singletons, 3),
      thoughtIds: singletons.map((t) => t.id),
      color: '#94a3b8',
    });
  }
  return clusters;
}

/** Map of thoughtId → cluster for quick lookup during render. */
export function clusterByThought(clusters: Cluster[]): Map<string, Cluster> {
  const map = new Map<string, Cluster>();
  for (const cluster of clusters) {
    for (const id of cluster.thoughtIds) map.set(id, cluster);
  }
  return map;
}

/** Ranked keyword-similar thoughts for the detail panel ("resonates with"). */
export function similarThoughts(
  thought: Thought,
  all: Thought[],
  limit = 4,
): Array<{ thought: Thought; similarity: number; shared: string[] }> {
  const vector = termVector(thought);
  return all
    .filter((other) => other.id !== thought.id)
    .map((other) => ({
      thought: other,
      similarity: cosineSimilarity(vector, termVector(other)),
      shared: sharedTerms(thought, other, 3),
    }))
    .filter((entry) => entry.similarity > 0.03)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, limit);
}
