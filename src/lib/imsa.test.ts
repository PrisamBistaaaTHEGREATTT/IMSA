import { describe, expect, it } from 'vitest';
import type { Thought } from '../types';
import {
  computeClusters,
  cosineSimilarity,
  termVector,
  tokenize,
} from './keywords';
import { findCollisionPairs, generateCollision } from './collision';
import { computeLayout } from './layout';
import {
  LocalUniverseRepository,
  STORAGE_KEY,
  exportUniverse,
  importUniverse,
  validateUniverse,
} from './storage';
import { seedUniverse } from './seed';

function thought(partial: Partial<Thought> & Pick<Thought, 'id' | 'title'>): Thought {
  return {
    body: '',
    kind: 'thought',
    tags: [],
    intensity: 3,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...partial,
  };
}

describe('keyword similarity', () => {
  it('tokenises, drops stopwords and stems lightly', () => {
    expect(tokenize('Learning from the learned patterns')).toEqual([
      'learn',
      'learn',
      'pattern',
    ]);
  });

  it('scores identical thoughts at 1 and unrelated thoughts near 0', () => {
    const a = thought({ id: 'a', title: 'Glacier sensors', body: 'climate data from the himalaya' });
    const b = thought({ id: 'b', title: 'Glacier sensors', body: 'climate data from the himalaya' });
    const c = thought({ id: 'c', title: 'Pasta recipes', body: 'tomato basil garlic olive oil' });
    expect(cosineSimilarity(termVector(a), termVector(b))).toBeCloseTo(1);
    expect(cosineSimilarity(termVector(a), termVector(c))).toBeLessThan(0.05);
  });
});

describe('clustering', () => {
  it('groups keyword kin and leaves singletons drifting', () => {
    const thoughts = [
      thought({ id: '1', title: 'Glacier melt sensors', tags: ['climate'], body: 'himalaya temperature humidity sensor warning' }),
      thought({ id: '2', title: 'Monsoon weather stations', tags: ['climate'], body: 'himalaya weather rainfall sensor network' }),
      thought({ id: '3', title: 'Orbital rendezvous', tags: ['space'], body: 'orbit velocity docking spacecraft' }),
      thought({ id: '4', title: 'Deep space communication', tags: ['space'], body: 'spacecraft signal delay orbit' }),
      thought({ id: '5', title: 'Sourdough starter diary', body: 'flour water fermentation bubbles' }),
    ];
    const clusters = computeClusters(thoughts);
    const byMember = (id: string) => clusters.find((cluster) => cluster.thoughtIds.includes(id));
    expect(byMember('1')?.id).toBe(byMember('2')?.id);
    expect(byMember('3')?.id).toBe(byMember('4')?.id);
    expect(byMember('1')?.id).not.toBe(byMember('3')?.id);
    expect(byMember('5')?.id).toBe('cluster-drifting');
    expect(clusters.every((cluster) => cluster.name.length > 0)).toBe(true);
  });

  it('handles empty and single-thought universes', () => {
    expect(computeClusters([])).toEqual([]);
    const single = computeClusters([thought({ id: 'x', title: 'Alone' })]);
    expect(single).toHaveLength(1);
    expect(single[0].id).toBe('cluster-drifting');
  });

  it('produces several named constellations from the sample universe', () => {
    const { thoughts } = seedUniverse(new Date('2026-12-29T00:00:00Z'));
    const clusters = computeClusters(thoughts);
    const real = clusters.filter((cluster) => cluster.id !== 'cluster-drifting');
    expect(real.length).toBeGreaterThanOrEqual(3);
    const covered = clusters.flatMap((cluster) => cluster.thoughtIds);
    expect(new Set(covered).size).toBe(thoughts.length);
  });
});

describe('layout', () => {
  it('is deterministic and positions every thought', () => {
    const { thoughts } = seedUniverse(new Date('2026-12-29T00:00:00Z'));
    const clusters = computeClusters(thoughts);
    const first = computeLayout(thoughts, clusters);
    const second = computeLayout(thoughts, clusters);
    expect(first.positions.size).toBe(thoughts.length);
    for (const [id, position] of first.positions) {
      expect(second.positions.get(id)).toEqual(position);
      expect(Number.isFinite(position.x + position.y + position.z)).toBe(true);
    }
  });
});

describe('collision engine', () => {
  it('finds loose, unlinked pairs in the sample universe', () => {
    const { thoughts, links } = seedUniverse(new Date('2026-12-29T00:00:00Z'));
    const pairs = findCollisionPairs(thoughts, links);
    expect(pairs.length).toBeGreaterThan(0);
    for (const pair of pairs) {
      expect(pair.similarity).toBeGreaterThanOrEqual(0.02);
      expect(pair.similarity).toBeLessThanOrEqual(0.38);
      const linked = links.some(
        (link) =>
          (link.sourceId === pair.a.id && link.targetId === pair.b.id) ||
          (link.sourceId === pair.b.id && link.targetId === pair.a.id),
      );
      expect(linked).toBe(false);
    }
  });

  it('generates deterministically, and a new round gives a new angle', () => {
    const { thoughts, links } = seedUniverse(new Date('2026-12-29T00:00:00Z'));
    const [pair] = findCollisionPairs(thoughts, links);
    const first = generateCollision(pair, 0);
    const again = generateCollision(pair, 0);
    expect(again).toEqual(first);
    expect(first.title.length).toBeGreaterThan(3);
    expect(first.concept).toContain(pair.a.title.split(':')[0].slice(0, 12).trim().split(' ')[0]);
    const angles = new Set(
      [0, 1, 2, 3, 4, 5].map((round) => generateCollision(pair, round).title),
    );
    expect(angles.size).toBeGreaterThan(1);
  });

  it('returns no pairs for tiny universes', () => {
    expect(findCollisionPairs([], [])).toEqual([]);
    expect(findCollisionPairs([thought({ id: 'a', title: 'Solo' })], [])).toEqual([]);
  });
});

describe('storage', () => {
  function fakeStorage(initial: Record<string, string> = {}): Storage {
    const map = new Map(Object.entries(initial));
    return {
      get length() {
        return map.size;
      },
      clear: () => map.clear(),
      getItem: (key: string) => map.get(key) ?? null,
      key: (index: number) => [...map.keys()][index] ?? null,
      removeItem: (key: string) => {
        map.delete(key);
      },
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
    } as Storage;
  }

  it('seeds on first run and round-trips through save/load', () => {
    const storage = fakeStorage();
    const repository = new LocalUniverseRepository(storage);
    const first = repository.load();
    expect(first.source).toBe('seeded');
    expect(first.data.thoughts.length).toBeGreaterThan(8);

    const edited = {
      thoughts: first.data.thoughts.slice(0, 2),
      links: [],
    };
    repository.save(edited);
    const second = repository.load();
    expect(second.source).toBe('stored');
    expect(second.data.thoughts).toHaveLength(2);
  });

  it('recovers from corrupted saved data instead of crashing', () => {
    const repository = new LocalUniverseRepository(
      fakeStorage({ [STORAGE_KEY]: '{not json' }),
    );
    const result = repository.load();
    expect(result.source).toBe('recovered');
    expect(result.error).toContain('corrupted');
    expect(result.data.thoughts.length).toBeGreaterThan(0);
  });

  it('validates imports, dropping broken rows and duplicate links', () => {
    const data = validateUniverse({
      thoughts: [
        { id: 'a', title: 'Alpha', kind: 'idea', tags: ['x', 'x'], intensity: 99 },
        { id: 'b', title: 'Beta' },
        { id: 'a', title: 'Duplicate id' },
        { title: 'Missing id' },
        'garbage',
      ],
      links: [
        { id: 'l1', sourceId: 'a', targetId: 'b', label: 'relates' },
        { id: 'l2', sourceId: 'b', targetId: 'a' },
        { id: 'l3', sourceId: 'a', targetId: 'a' },
        { id: 'l4', sourceId: 'a', targetId: 'missing' },
      ],
    });
    expect(data.thoughts).toHaveLength(2);
    expect(data.thoughts[0].intensity).toBe(5);
    expect(data.thoughts[0].tags).toEqual(['x']);
    expect(data.links).toHaveLength(1);
  });

  it('export → import preserves the universe and rejects bad JSON', () => {
    const original = seedUniverse(new Date('2026-12-29T00:00:00Z'));
    const restored = importUniverse(exportUniverse(original));
    expect(restored.thoughts).toHaveLength(original.thoughts.length);
    expect(restored.links).toHaveLength(original.links.length);
    expect(() => importUniverse('nope')).toThrow(/not valid JSON/);
    expect(() => importUniverse('{"thoughts":42}')).toThrow(/thoughts/);
  });
});
