import type { Thought, ThoughtKind } from '../types';
import { RECORD_META, type KnowledgeRecord } from './v2';

const KIND: Record<KnowledgeRecord['type'], ThoughtKind> = {
  idea: 'idea', project: 'project', technology: 'discovery', experiment: 'discovery',
  decision: 'thought', research: 'discovery', document: 'thought',
  thought: 'thought', discovery: 'discovery', question: 'question',
};
/** Spatial view of a V2 record; rendering stays separate from domain state. */
export function recordToThought(r: KnowledgeRecord): Thought {
  return {
    id: r.id, title: r.title,
    body: [r.body, r.problem, r.solution, r.category, r.languages, r.frameworks, r.hardware].filter(Boolean).join('\n'),
    kind: KIND[r.type], tags: r.tags, intensity: r.intensity,
    createdAt: r.createdAt, updatedAt: r.updatedAt,
    shape: RECORD_META[r.type].shape, colorHex: RECORD_META[r.type].color,
  };
}
