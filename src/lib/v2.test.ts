import { describe, expect, it } from 'vitest';
import { seedUniverse } from './seed';
import {
  answerQuestion, blankRecord, convertIdeaToProject, exportBackup, importBackup,
  migrateV1, searchRecords, transitionStatus, updateRecord, validateState,
} from './v2';

describe('V2 migration and validation', () => {
  it('migrates V1 thoughts losslessly preserving ids and originals', () => {
    const v1 = seedUniverse(new Date('2026-12-29T00:00:00Z'));
    const state = migrateV1(v1);
    expect(state.records).toHaveLength(v1.thoughts.length);
    expect(state.links).toHaveLength(v1.links.length);
    const first = state.records.find((r) => r.id === v1.thoughts[0].id);
    expect(first?.originalDescription).toBe(v1.thoughts[0].body);
    expect(first?.versions.length).toBeGreaterThan(0);
  });
  it('drops broken records and links, enforces completion guard on validate', () => {
    const state = validateState({
      version: 2,
      records: [
        { id: 'a', title: 'A', type: 'project', status: 'completed' },
        { title: 'no id' },
        { id: 'b', title: 'B', type: 'idea', status: 'captured' },
      ],
      links: [
        { id: 'l1', sourceId: 'a', targetId: 'b', label: 'x' },
        { id: 'l2', sourceId: 'a', targetId: 'ghost', label: 'bad' },
        { id: 'l3', sourceId: 'b', targetId: 'a', label: 'dup' },
      ],
    });
    expect(state.records).toHaveLength(2);
    expect(state.links).toHaveLength(1);
    expect(state.records[0].status).toBe('testing');
  });
  it('backup export/import round-trips records, sources and sessions', () => {
    const state = migrateV1(seedUniverse());
    state.sources.push({ id: 's1', name: 'chat.txt', kind: 'conversation', createdAt: '2026-01-01', originalText: 'hello', extractionStatus: 'extracted', provenance: 'test', warnings: [] });
    state.brainstormSessions.push({ id: 'bs1', title: 'Lab', createdAt: '2026-01-01', updatedAt: '2026-01-01', notes: '', cards: [{ id: 'c1', title: 'Card', body: '', x: 1, y: 2, cluster: '' }], connections: [] });
    const back = importBackup(exportBackup(state));
    expect(back.records).toHaveLength(state.records.length);
    expect(back.sources[0].originalText).toBe('hello');
    expect(back.brainstormSessions[0].cards[0].title).toBe('Card');
    expect(() => importBackup('{nope')).toThrow(/not valid JSON/);
  });
});

describe('lifecycle and evolution', () => {
  it('requires confirmation to complete', () => {
    const rec = blankRecord({ title: 'P', type: 'project', status: 'testing' });
    expect(() => transitionStatus(rec, 'completed')).toThrow(/confirmation/);
    const done = transitionStatus(rec, 'completed', { confirmCompleted: true });
    expect(done.status).toBe('completed');
    expect(done.completedConfirmedAt).toBeTruthy();
    expect(done.progress).toBe(100);
  });
  it('preserves original description and identity through edits and conversion', () => {
    const idea = blankRecord({ title: 'Idea', type: 'idea', body: 'original words' });
    const edited = updateRecord(idea, { body: 'new words', title: 'Idea v2' });
    expect(edited.originalDescription).toBe('original words');
    expect(edited.versions.length).toBeGreaterThan(idea.versions.length);
    const project = convertIdeaToProject(edited);
    expect(project.id).toBe(idea.id);
    expect(project.type).toBe('project');
    expect(project.history.some((h) => h.kind === 'converted')).toBe(true);
  });
});

describe('intelligence retrieval', () => {
  it('answers from stored records with links and admits missing evidence', () => {
    const state = migrateV1(seedUniverse());
    const built = answerQuestion(state, 'What have I built previously?');
    expect(built.evidenceMissing).toBe(false);
    expect(built.recordIds.length).toBeGreaterThan(0);
    const empty = answerQuestion({ ...state, records: [] }, 'What have I completed?');
    expect(empty.evidenceMissing).toBe(true);
    expect(empty.answer).toMatch(/will not invent/);
    const tech = answerQuestion(state, 'Which technologies have I used?');
    expect(tech.intent).toBe('technologies');
  });
  it('full-text search ranks title matches first', () => {
    const a = blankRecord({ title: 'Glacier warning', body: 'sensors' });
    const b = blankRecord({ title: 'Other', body: 'glacier glacier' });
    expect(searchRecords([b, a], 'glacier')[0].id).toBe(a.id);
  });
});
