import { hashString, type Link, type Thought } from '../types';
import { cosineSimilarity, sharedTerms, termVector, topKeywords } from './keywords';

export interface CollisionPair {
  a: Thought;
  b: Thought;
  similarity: number;
  shared: string[];
  /** Higher = more promising collision (loose relation, different kinds/tags). */
  score: number;
}

export interface CollisionIdea {
  title: string;
  concept: string;
  whyItMightWork: string;
  firstExperiment: string;
  watchOut: string;
  bridgeTerms: string[];
  templateIndex: number;
}

/**
 * The sweet spot for a collision: related enough to share vocabulary,
 * distant enough that nobody would naturally put them together.
 */
export const COLLISION_MIN_SIMILARITY = 0.02;
export const COLLISION_MAX_SIMILARITY = 0.38;

export function findCollisionPairs(
  thoughts: Thought[],
  links: Link[],
  limit = 12,
): CollisionPair[] {
  if (thoughts.length < 2) return [];
  const linked = new Set<string>();
  for (const link of links) {
    linked.add(`${link.sourceId}|${link.targetId}`);
    linked.add(`${link.targetId}|${link.sourceId}`);
  }
  const vectors = new Map(thoughts.map((t) => [t.id, termVector(t)]));
  const pairs: CollisionPair[] = [];

  for (let i = 0; i < thoughts.length; i += 1) {
    for (let j = i + 1; j < thoughts.length; j += 1) {
      const a = thoughts[i];
      const b = thoughts[j];
      if (linked.has(`${a.id}|${b.id}`)) continue;
      const similarity = cosineSimilarity(
        vectors.get(a.id) as Map<string, number>,
        vectors.get(b.id) as Map<string, number>,
      );
      if (similarity < COLLISION_MIN_SIMILARITY || similarity > COLLISION_MAX_SIMILARITY) {
        continue;
      }
      // Peak interest in the middle of the loose band.
      const bandCentre = 0.16;
      const bandScore = 1 - Math.min(1, Math.abs(similarity - bandCentre) / bandCentre);
      const kindBonus = a.kind !== b.kind ? 0.18 : 0;
      const tagOverlap = a.tags.filter((tag) =>
        b.tags.some((other) => other.toLowerCase() === tag.toLowerCase()),
      ).length;
      const noveltyBonus = tagOverlap === 0 ? 0.12 : 0;
      const intensityBonus = (a.intensity + b.intensity) / 50;
      pairs.push({
        a,
        b,
        similarity,
        shared: sharedTerms(a, b, 4),
        score: bandScore + kindBonus + noveltyBonus + intensityBonus,
      });
    }
  }

  return pairs
    .sort(
      (x, y) =>
        y.score - x.score ||
        `${x.a.id}|${x.b.id}`.localeCompare(`${y.a.id}|${y.b.id}`),
    )
    .slice(0, limit);
}

function pick<T>(items: T[], seed: string): T {
  return items[hashString(seed) % items.length];
}

function sentence(text: string): string {
  const trimmed = text.trim().replace(/\s+/g, ' ');
  if (!trimmed) return trimmed;
  const capped = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(capped) ? capped : `${capped}.`;
}

function shorten(text: string, max = 110): string {
  const clean = text.trim().replace(/\s+/g, ' ');
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

interface TemplateContext {
  a: Thought;
  b: Thought;
  bridge: string;
  keywordA: string;
  keywordB: string;
  sharedList: string;
}

interface CollisionTemplate {
  title: (ctx: TemplateContext) => string;
  concept: (ctx: TemplateContext) => string;
  why: (ctx: TemplateContext) => string;
  experiment: (ctx: TemplateContext) => string;
  watchOut: (ctx: TemplateContext) => string;
}

const TEMPLATES: CollisionTemplate[] = [
  {
    title: ({ keywordA, keywordB }) => `The ${cap(keywordA)}–${cap(keywordB)} Bridge`,
    concept: ({ a, b, bridge }) =>
      `Treat “${a.title}” and “${b.title}” as two ends of one system, joined by ${bridge}. Design the missing middle layer that lets each side feed the other instead of existing as separate notes.`,
    why: ({ sharedList }) =>
      `Both already speak the language of ${sharedList}, so the bridge has real load-bearing vocabulary — it is a connection waiting to be drawn, not a forced metaphor.`,
    experiment: ({ a, b }) =>
      `In one sitting, sketch the shared system on a single page: put “${shorten(a.title, 48)}” on the left, “${shorten(b.title, 48)}” on the right, and force yourself to label every arrow between them.`,
    watchOut: () =>
      'If every arrow needs a paragraph of justification, the bridge is decorative. Keep only arrows you could test.',
  },
  {
    title: ({ a, b }) => `${shorten(a.title, 34)} × ${shorten(b.title, 34)}`,
    concept: ({ a, b, keywordA, keywordB }) =>
      `Apply the core mechanism of “${a.title}” (${keywordA}) directly to the problem inside “${b.title}” (${keywordB}), then run it in reverse. Whichever direction survives contact is the real idea.`,
    why: ({ bridge }) =>
      `The overlap around ${bridge} suggests the mechanism transfers; the distance between the domains is exactly where the non-obvious version hides.`,
    experiment: ({ keywordB }) =>
      `Write a one-paragraph pitch for the transferred version aimed at someone who only cares about ${keywordB}. If they would not lean in, flip the direction and pitch again.`,
    watchOut: () =>
      'Transfers fail when only the surface vocabulary moves. Name the mechanism in one sentence before building anything.',
  },
  {
    title: ({ bridge }) => `What ${cap(bridge)} Knows`,
    concept: ({ a, b, bridge }) =>
      `Use ${bridge} as the narrator: build a small artefact — a page, a prototype, a ritual — that shows what “${a.title}” looks like through the lens of “${b.title}”, and vice versa.`,
    why: ({ sharedList }) =>
      `Shared terms (${sharedList}) give the artefact a spine, while the two different contexts keep it from collapsing into a summary of either one.`,
    experiment: () =>
      'Produce the smallest visible version in under two hours and show it to one person. Ask only: “What does this remind you of?” — their answer tells you which side dominates.',
    watchOut: ({ a }) =>
      `Do not let “${shorten(a.title, 48)}” become mere decoration for the other idea; both sides must change each other.`,
  },
  {
    title: ({ keywordA, keywordB }) => `${cap(keywordA)} as a Lens on ${cap(keywordB)}`,
    concept: ({ b, keywordA, keywordB }) =>
      `Re-read “${b.title}” assuming ${keywordA} is the primary force and ${keywordB} is the side effect. Rewrite its goal statement under that assumption and see what new decisions fall out.`,
    why: ({ a }) =>
      `“${a.title}” already contains a worked example of that force, so you are borrowing a proven pattern rather than inventing one.`,
    experiment: () =>
      'Rewrite the goal in three alternative versions, each led by a different borrowed force. Keep the version that makes you slightly uncomfortable — it is usually the honest one.',
    watchOut: () =>
      'A lens that explains everything explains nothing. Decide in advance what observation would prove the lens wrong.',
  },
  {
    title: ({ a, b }) => `The ${shorten(a.title, 28)} / ${shorten(b.title, 28)} Loop`,
    concept: ({ a, b, bridge }) =>
      `Close the loop: let the output of “${a.title}” become the input of “${b.title}”, with ${bridge} as the feedback signal. A loop turns two static notes into a system that improves itself.`,
    why: ({ sharedList }) =>
      `Because both sides already track ${sharedList}, the feedback signal exists today — you only need to wire it, not invent new measurements.`,
    experiment: ({ bridge }) =>
      `Run one manual cycle by hand: take a real output, feed it across, and record what ${bridge} does. One honest cycle beats a diagram of ten imagined ones.`,
    watchOut: () =>
      'Loops amplify whatever they contain, including errors. Add a deliberate damping step before automating anything.',
  },
  {
    title: ({ keywordB, bridge }) => `${cap(keywordB)}, Reimagined Through ${cap(bridge)}`,
    concept: ({ a, b }) =>
      `Steal the constraints of “${a.title}” — its limits, materials and rhythms — and impose them on “${b.title}”. Constraints borrowed from a foreign domain are a reliable creativity engine.`,
    why: ({ bridge }) =>
      `The shared ground of ${bridge} means the constraints will bite in interesting places instead of simply breaking the idea.`,
    experiment: () =>
      'List the five hardest constraints from the donor idea, apply all five for one prototype, then remove them one at a time and note which removal kills the magic.',
    watchOut: () =>
      'Keep the constraint that hurts most for longest; the comfortable ones rarely generate anything new.',
  },
];

function cap(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/**
 * Deterministic generation: the same pair + round always yields the same idea,
 * so collisions are reproducible, shareable and testable. `round` cycles
 * through templates when the user asks for another angle on the same pair.
 */
export function generateCollision(pair: CollisionPair, round = 0): CollisionIdea {
  const { a, b } = pair;
  const bridgeTerms = pair.shared.length > 0 ? pair.shared : topKeywords([a, b], 3);
  const keywordA = topKeywords([a], 1)[0] ?? 'signal';
  const keywordB = topKeywords([b], 1)[0] ?? 'pattern';
  const ctx: TemplateContext = {
    a,
    b,
    bridge: bridgeTerms[0] ?? 'the shared pattern',
    keywordA,
    keywordB,
    sharedList: bridgeTerms.slice(0, 3).join(', ') || 'a shared pattern',
  };
  const seed = `${[a.id, b.id].sort().join('|')}#${round}`;
  const templateIndex = hashString(seed) % TEMPLATES.length;
  const template = TEMPLATES[templateIndex];
  const flavour = pick(
    [
      'Start ugly and small; elegance can arrive once the connection proves itself.',
      'The first version exists to be argued with, not admired.',
      'If it survives one real user, one real week, or one real dataset, it deserves a second version.',
    ],
    `${seed}-flavour`,
  );
  return {
    title: template.title(ctx),
    concept: sentence(template.concept(ctx)),
    whyItMightWork: sentence(template.why(ctx)),
    firstExperiment: `${sentence(template.experiment(ctx))} ${flavour}`,
    watchOut: sentence(template.watchOut(ctx)),
    bridgeTerms,
    templateIndex,
  };
}
