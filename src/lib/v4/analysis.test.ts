import { describe, expect, it } from 'vitest';
import {
  ANALYSIS_LIMITS,
  buildAnalysisPrompt,
  detectProjectName,
  localExtract,
  validateAnalysis,
} from './analysis';

const validPayload = () => ({
  projectName: 'Glacier Rover',
  objective: 'Predict glacier melt from sensor data.',
  description: 'An ESP32 rover for Himalayan fieldwork.',
  records: [
    {
      title: 'ESP32', content: 'Main controller board.', category: 'hardware',
      confidence: 0.95, entities: ['ESP32'], concepts: ['embedded systems'],
    },
    {
      title: 'Python', content: 'Analysis scripts.', category: 'language',
      confidence: 0.9, entities: [], concepts: [],
    },
  ],
  relationships: [
    {
      fromTitle: 'Glacier Rover', toTitle: 'ESP32', label: 'uses',
      category: 'uses', confidence: 0.95, evidence: 'The ESP32 reads the sensors.',
    },
  ],
});

describe('validateAnalysis', () => {
  it('accepts a valid payload unchanged in shape', () => {
    const out = validateAnalysis(validPayload());
    expect(out?.projectName).toBe('Glacier Rover');
    expect(out?.records).toHaveLength(2);
    expect(out?.records[0]).toMatchObject({ title: 'ESP32', category: 'hardware', confidence: 0.95 });
    expect(out?.relationships).toHaveLength(1);
    expect(out?.relationships[0]).toMatchObject({ fromTitle: 'Glacier Rover', toTitle: 'ESP32' });
  });

  it('returns null for malformed payloads and never throws', () => {
    for (const bad of [null, undefined, 42, 'text', [], {}, { projectName: '  ' },
      { records: 'nope' }, { projectName: 7, records: [null, 3, { title: '' }] }]) {
      expect(() => validateAnalysis(bad)).not.toThrow();
      expect(validateAnalysis(bad)).toBeNull();
    }
  });

  it('uses the fallback project name when the payload omits one', () => {
    const out = validateAnalysis({ records: [], relationships: [] }, 'Fallback Project');
    expect(out?.projectName).toBe('Fallback Project');
    expect(out?.records).toEqual([]);
  });

  it('caps oversized payloads and clamps confidence', () => {
    const out = validateAnalysis({
      projectName: 'P'.repeat(500),
      objective: 'o'.repeat(10_000),
      description: 'd'.repeat(10_000),
      records: Array.from({ length: 200 }, (_, i) => ({
        title: `Record ${i} ${'t'.repeat(400)}`,
        content: 'c'.repeat(10_000),
        category: 'concept',
        confidence: i % 2 ? 7 : -3,
        entities: Array.from({ length: 50 }, (_, j) => `e${j}`),
        concepts: 'not-an-array',
      })),
      relationships: Array.from({ length: 300 }, (_, i) => ({
        fromTitle: 'P'.repeat(200), toTitle: `Record ${i % 60} ${'t'.repeat(400)}`.slice(0, 300),
        label: 'l'.repeat(500), category: 'related', confidence: Number.NaN,
        evidence: 'e'.repeat(5_000),
      })),
    });
    expect(out).not.toBeNull();
    expect(out!.projectName).toHaveLength(ANALYSIS_LIMITS.projectName);
    expect(out!.objective).toHaveLength(ANALYSIS_LIMITS.objective);
    expect(out!.description).toHaveLength(ANALYSIS_LIMITS.description);
    expect(out!.records).toHaveLength(ANALYSIS_LIMITS.maxRecords);
    expect(out!.records[0].title).toHaveLength(ANALYSIS_LIMITS.title);
    expect(out!.records[0].content).toHaveLength(ANALYSIS_LIMITS.content);
    expect(out!.records[0].entities).toHaveLength(ANALYSIS_LIMITS.listItems);
    expect(out!.records[0].concepts).toEqual([]);
    expect(out!.records[0].confidence).toBe(0);
    expect(out!.records[1].confidence).toBe(1);
    expect(out!.relationships.length).toBeLessThanOrEqual(ANALYSIS_LIMITS.maxRelationships);
    for (const rel of out!.relationships) {
      expect(rel.label.length).toBeLessThanOrEqual(ANALYSIS_LIMITS.label);
      expect(rel.evidence.length).toBeLessThanOrEqual(ANALYSIS_LIMITS.evidence);
      expect(rel.confidence).toBe(0.5); // NaN defaults
    }
  });

  it('maps unknown categories to unclassified / related', () => {
    const out = validateAnalysis({
      projectName: 'X',
      records: [{ title: 'Mystery', content: '?', category: 'wizardry', confidence: 0.4 }],
      relationships: [{
        fromTitle: 'X', toTitle: 'Mystery', label: 'linked',
        category: 'teleports-to', confidence: 0.4, evidence: 'somewhere',
      }],
    });
    expect(out?.records[0].category).toBe('unclassified');
    expect(out?.relationships[0].category).toBe('related');
  });

  it('drops relationships to unknown titles, keeps case-insensitive matches canonically', () => {
    const out = validateAnalysis({
      ...validPayload(),
      relationships: [
        { fromTitle: 'glacier rover', toTitle: 'esp32', label: 'uses', category: 'uses', confidence: 1, evidence: 'e' },
        { fromTitle: 'Glacier Rover', toTitle: 'Nonexistent Sensor', label: 'uses', category: 'uses', confidence: 1, evidence: 'e' },
        { fromTitle: 'Ghost Project', toTitle: 'ESP32', label: 'uses', category: 'uses', confidence: 1, evidence: 'e' },
        { fromTitle: 'ESP32', toTitle: 'ESP32', label: 'self', category: 'related', confidence: 1, evidence: 'e' },
      ],
    });
    expect(out?.relationships).toHaveLength(1);
    expect(out?.relationships[0]).toMatchObject({ fromTitle: 'Glacier Rover', toTitle: 'ESP32' });
  });

  it('dedupes records by title+category but keeps same title in another category', () => {
    const out = validateAnalysis({
      projectName: 'X',
      records: [
        { title: 'Servo', content: 'first', category: 'hardware', confidence: 0.9 },
        { title: 'servo', content: 'dupe', category: 'hardware', confidence: 0.8 },
        { title: 'Servo', content: 'as concept', category: 'concept', confidence: 0.7 },
      ],
      relationships: [],
    });
    expect(out?.records).toHaveLength(2);
    expect(out?.records[0].content).toBe('first');
    expect(out?.records[1].category).toBe('concept');
  });
});

describe('buildAnalysisPrompt', () => {
  it('demands only JSON, evidence-based, with caps and the source text', () => {
    const prompt = buildAnalysisPrompt('ESP32 rover notes', 'rover.txt');
    expect(prompt).toContain('ONLY a single JSON object');
    expect(prompt).toContain('Never invent');
    expect(prompt).toContain('unclassified');
    expect(prompt).toContain(String(ANALYSIS_LIMITS.maxRecords));
    expect(prompt).toContain('rover.txt');
    expect(prompt).toContain('ESP32 rover notes');
  });
});

describe('detectProjectName', () => {
  it('prefers a labelled project line', () => {
    expect(detectProjectName('Project: Himalayan Sentinel\nSome notes', 'notes.txt'))
      .toBe('Himalayan Sentinel');
  });

  it('uses a markdown H1 heading', () => {
    expect(detectProjectName('# Glacier Rover\n\nBody text here.', 'notes.txt'))
      .toBe('Glacier Rover');
  });

  it('uses a short title-like first line', () => {
    expect(detectProjectName('Autonomous Herb Garden\nIt waters plants.', 'notes.txt'))
      .toBe('Autonomous Herb Garden');
  });

  it('falls back to a humanised filename when the text has no title', () => {
    const longFirstLine =
      'This document describes in considerable detail the various field observations gathered over the whole season.';
    expect(detectProjectName(longFirstLine, 'glacier-rover_notes.txt')).toBe('Glacier Rover Notes');
    expect(detectProjectName('', 'wild-escape.md')).toBe('Wild Escape');
    expect(detectProjectName('', '')).toBe('Untitled Project');
  });
});

const ROBOTICS_TXT = `Obstacle-Avoiding Rover

Objective: Build a small rover that avoids obstacles on its own.

The rover uses an ESP32 as its main controller. An HC-SR04 ultrasonic sensor
measures distance ahead, and a servo motor sweeps the sensor left and right.
Control code is written in Python, with a React dashboard for telemetry.

Milestones:
- Prototype chassis ready by 2026-03-15
- Field test on 2 April 2026

Field Diary:
The left wheel kept slipping on wet gravel near the stream, so we added
rubber bands around the tyres and it climbed much better afterwards.
`;

describe('localExtract', () => {
  it('extracts project, records and relationships from a robotics TXT sample', () => {
    const out = localExtract(ROBOTICS_TXT, 'rover.txt');
    expect(out.projectName).toBe('Obstacle-Avoiding Rover');
    expect(out.objective).toContain('avoids obstacles');

    const byTitle = new Map(out.records.map((r) => [r.title, r]));
    expect(byTitle.get('Objective')?.category).toBe('objective');
    expect(byTitle.get('ESP32')?.category).toBe('hardware');
    expect(byTitle.get('HC-SR04 ultrasonic sensor')?.category).toBe('hardware');
    expect(byTitle.get('Servo motor')?.category).toBe('hardware');
    expect(byTitle.get('Python')?.category).toBe('language');
    expect(byTitle.get('React')?.category).toBe('software');

    const milestones = out.records.filter((r) => r.category === 'milestone');
    expect(milestones.map((m) => m.date)).toContain('2026-03-15');
    expect(milestones.map((m) => m.date)).toContain('2 April 2026');

    // Every record is linked from the project, with evidence text.
    expect(out.relationships.length).toBe(out.records.length);
    for (const rel of out.relationships) {
      expect(rel.fromTitle).toBe('Obstacle-Avoiding Rover');
      expect(byTitle.has(rel.toTitle)).toBe(true);
      expect(rel.evidence.length).toBeGreaterThan(0);
    }
    expect(out.relationships.find((r) => r.toTitle === 'ESP32'))
      .toMatchObject({ label: 'uses', category: 'uses' });
  });

  it('preserves unclassified section content verbatim', () => {
    const out = localExtract(ROBOTICS_TXT, 'rover.txt');
    const diary = out.records.find((r) => r.title === 'Field Diary');
    expect(diary?.category).toBe('unclassified');
    expect(diary?.content).toContain('left wheel kept slipping on wet gravel');
    expect(diary?.content).toContain('rubber bands around the tyres');
  });

  it('preserves leftover paragraphs as unclassified when there are no sections', () => {
    const text = [
      'A quiet note about the workshop shelf and the jars of screws on it.',
      '',
      'Another paragraph that does not fit any known category at all, mentioning the smell of rain.',
    ].join('\n');
    const out = localExtract(text, 'shelf-notes.txt');
    const unclassified = out.records.filter((r) => r.category === 'unclassified');
    expect(unclassified.length).toBeGreaterThan(0);
    expect(unclassified.map((r) => r.content).join(' ')).toContain('smell of rain');
  });

  it('does not fabricate an objective or records for empty text', () => {
    const out = localExtract('', 'empty-project.txt');
    expect(out.projectName).toBe('Empty Project');
    expect(out.objective).toBe('');
    expect(out.records).toEqual([]);
    expect(out.relationships).toEqual([]);
  });

  it('output always passes validateAnalysis and respects caps', () => {
    const big = `# Big Project\n\n${'ESP32 Python React servo ultrasonic sensor. '.repeat(200)}\n\n## Notes\n${'x'.repeat(20_000)}`;
    const out = localExtract(big, 'big.txt');
    expect(out.records.length).toBeLessThanOrEqual(ANALYSIS_LIMITS.maxRecords);
    expect(out.relationships.length).toBeLessThanOrEqual(ANALYSIS_LIMITS.maxRelationships);
    expect(validateAnalysis(out)).not.toBeNull();
  });
});
