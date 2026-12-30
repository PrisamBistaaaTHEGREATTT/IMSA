import { describe, expect, it } from 'vitest';
import { DESTINATIONS, MEMORY_VIEWS, destinationForSection, memoryViewForSection } from './nav';
import { retrieveRecords, offlineProvider } from './ai/provider';
import { blankRecord, emptyState } from './v2';
import { buildPrompt, extractCitations, validateBody } from '../../api/gemini';

describe('V3 navigation', () => {
  it('lands on the Universe with only essential destinations', () => {
    expect(DESTINATIONS[0].id).toBe('universe');
    expect(DESTINATIONS.map((d) => d.id)).toEqual(
      ['universe', 'import', 'projects', 'search', 'memories', 'assistant', 'settings']);
  });
  it('keeps every V2 feature reachable via Memories sub-views', () => {
    expect(MEMORY_VIEWS.map((v) => v.id)).toEqual(['vault', 'projects', 'tracker', 'lab', 'imports']);
    for (const s of ['vault', 'projects', 'lab', 'tracker', 'imports'] as const) {
      expect(destinationForSection(s)).toBe('memories');
      expect(memoryViewForSection(s)).toBe(s);
    }
    expect(destinationForSection('spatial')).toBe('universe');
    expect(destinationForSection('overview')).toBe('projects');
    expect(destinationForSection('intelligence')).toBe('assistant');
  });
});

function fixture() {
  const a = blankRecord({ id: 'rec-glacier', type: 'project', title: 'Glacier melt sensor', body: 'ESP32 DHT11 temperature index model for Himalayan glacier melt.', tags: ['esp32', 'glacier'] });
  const b = blankRecord({ id: 'rec-habitat', type: 'project', title: 'Wild habitat detector', body: 'Species habitat risk scoring for Nepal.', tags: ['nepal'] });
  const state = { ...emptyState(), records: [a, b],
    links: [{ id: 'l1', sourceId: a.id, targetId: b.id, label: 'shares field sites with', createdAt: a.createdAt }] };
  return state;
}

describe('grounded retrieval', () => {
  it('retrieves actual stored records with their real relationships', () => {
    const hits = retrieveRecords(fixture(), 'glacier melt sensor');
    expect(hits[0].id).toBe('rec-glacier');
    expect(hits[0].relationships.join(' ')).toContain('Wild habitat detector');
  });
  it('offline provider cites stored records and never fabricates', async () => {
    const answer = await offlineProvider.ask(fixture(), 'which projects are unfinished?', []);
    expect(answer.provider).toBe('offline');
    expect(answer.citations.length).toBeGreaterThan(0);
  });
});

describe('Gemini backend validation', () => {
  it('rejects empty questions and caps records', () => {
    expect(validateBody({ question: '  ' })).toBeNull();
    expect(validateBody(null)).toBeNull();
    const many = Array.from({ length: 30 }, (_, i) => ({ id: `r${i}`, title: `T${i}` }));
    expect(validateBody({ question: 'q', records: many })!.records).toHaveLength(8);
  });
  it('prompt grounds the model and citations only trust sent ids', () => {
    const records = retrieveRecords(fixture(), 'glacier');
    const prompt = buildPrompt('why?', records);
    expect(prompt).toContain('[rec-glacier]');
    expect(prompt).toContain('Never invent memories');
    const cites = extractCitations('See [rec-glacier] and [rec-invented].', records);
    expect(cites).toEqual([{ id: 'rec-glacier', title: 'Glacier melt sensor' }]);
  });
});
