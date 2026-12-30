import { describe, expect, it } from 'vitest';
import {
  extractFromText,
  ingestFile,
  readZipEntries,
  MAX_INGEST_FILE_BYTES,
  type ExistingRecordRef,
} from './ingest';

/* ------------------------------------------------------------------ */
/* Test helpers: fake File, minimal ZIP builder, stream compression    */
/* ------------------------------------------------------------------ */

function makeFile(name: string, content: string | Uint8Array | ArrayBuffer, type?: string) {
  const bytes =
    typeof content === 'string'
      ? new TextEncoder().encode(content)
      : content instanceof Uint8Array
        ? content
        : new Uint8Array(content);
  return {
    name,
    type,
    size: bytes.byteLength,
    arrayBuffer: async () => bytes.slice().buffer as ArrayBuffer,
    text: async () => new TextDecoder().decode(bytes),
  };
}

async function compressBytes(
  data: Uint8Array,
  format: 'deflate' | 'deflate-raw',
): Promise<Uint8Array> {
  const stream = new CompressionStream(format);
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  const writing = (async () => {
    await writer.write(new Uint8Array(data));
    await writer.close();
  })();
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  await writing;
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] as number) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipEntrySpec {
  name: string;
  data: string | Uint8Array;
  method?: 0 | 8;
}

async function buildZip(specs: ZipEntrySpec[]): Promise<ArrayBuffer> {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const spec of specs) {
    const nameBytes = encoder.encode(spec.name);
    const raw = typeof spec.data === 'string' ? encoder.encode(spec.data) : spec.data;
    const method = spec.method ?? 0;
    const stored = method === 8 ? await compressBytes(raw, 'deflate-raw') : raw;
    const crc = crc32(raw);

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(8, method, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, stored.byteLength, true);
    local.setUint32(22, raw.byteLength, true);
    local.setUint16(26, nameBytes.byteLength, true);
    localParts.push(new Uint8Array(local.buffer), nameBytes, stored);

    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(10, method, true);
    central.setUint32(16, crc, true);
    central.setUint32(20, stored.byteLength, true);
    central.setUint32(24, raw.byteLength, true);
    central.setUint16(28, nameBytes.byteLength, true);
    central.setUint32(42, offset, true);
    centralParts.push(new Uint8Array(central.buffer), nameBytes);

    offset += 30 + nameBytes.byteLength + stored.byteLength;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.byteLength, 0);
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(8, specs.length, true);
  eocd.setUint16(10, specs.length, true);
  eocd.setUint32(12, centralSize, true);
  eocd.setUint32(16, offset, true);

  const all = [...localParts, ...centralParts, new Uint8Array(eocd.buffer)];
  const total = all.reduce((sum, part) => sum + part.byteLength, 0);
  const out = new Uint8Array(total);
  let position = 0;
  for (const part of all) {
    out.set(part, position);
    position += part.byteLength;
  }
  return out.buffer as ArrayBuffer;
}

/* ------------------------------------------------------------------ */
/* extractFromText: classification                                     */
/* ------------------------------------------------------------------ */

describe('extractFromText classification', () => {
  const cases: Array<{
    text: string;
    signal: string;
    recordType: string;
  }> = [
    {
      text: 'Idea: what if the dashboard showed glacier melt as a living river of light for every village?',
      signal: 'idea',
      recordType: 'idea',
    },
    {
      text: 'We are building a dashboard platform for glacier villages with live maps and warnings.',
      signal: 'project',
      recordType: 'project',
    },
    {
      text: 'The stack uses React, TypeScript and Three.js with WebGL rendering for the universe view.',
      signal: 'technology',
      recordType: 'technology',
    },
    {
      text: 'We decided to use PostgreSQL through Supabase for storage instead of local files.',
      signal: 'decision',
      recordType: 'decision',
    },
    {
      text: 'The sensor keeps failing, the Bluetooth connection is broken and uploads crash every night.',
      signal: 'problem',
      recordType: 'research',
    },
    {
      text: 'We fixed the lag by caching map tiles; the solution resolved the rendering bottleneck.',
      signal: 'solution',
      recordType: 'research',
    },
    {
      text: 'Experiment: we tested the DHT11 sensor against a reference probe and measured the drift.',
      signal: 'experiment',
      recordType: 'experiment',
    },
    {
      text: 'We shipped the update and launched it to villages; warning latency improved a lot.',
      signal: 'outcome',
      recordType: 'research',
    },
    {
      text: 'The river was high this morning and the sky stayed clear over the village all day.',
      signal: 'note',
      recordType: 'document',
    },
  ];

  it.each(cases)('classifies "$signal" from keywords', ({ text, signal, recordType }) => {
    const result = extractFromText(text);
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]?.signal).toBe(signal);
    expect(result.candidates[0]?.recordType).toBe(recordType);
    expect(result.candidates[0]?.confidence).toBeGreaterThan(0);
    expect(result.candidates[0]?.confidence).toBeLessThanOrEqual(1);
    expect(result.extractionStatus).toBe('extracted');
  });

  it('detects technologies as tags in order of appearance', () => {
    const result = extractFromText(
      'The ESP32 reads a DHT11 over Bluetooth and sends data to a React dashboard backed by PostgreSQL.',
    );
    const tags = result.candidates[0]?.tags ?? [];
    expect(tags).toContain('esp32');
    expect(tags).toContain('dht11');
    expect(tags).toContain('bluetooth');
    expect(tags).toContain('react');
    expect(tags).toContain('postgresql');
    expect(tags.indexOf('esp32')).toBeLessThan(tags.indexOf('react'));
  });

  it('recognises the wider technology dictionary', () => {
    const result = extractFromText(
      'Notes on Python, Unity, Roblox, Arduino, WebGL, TypeScript and Supabase tooling choices.',
    );
    const tags = result.candidates[0]?.tags ?? [];
    for (const expected of ['python', 'unity', 'roblox', 'arduino', 'webgl', 'typescript', 'supabase']) {
      expect(tags).toContain(expected);
    }
  });

  it('keeps explicit hashtags and tags lines', () => {
    const result = extractFromText(
      'A field note about monsoon sensors in the valley. #fieldwork\ntags: himalaya, pilot',
    );
    const tags = result.candidates[0]?.tags ?? [];
    expect(tags).toContain('fieldwork');
    expect(tags).toContain('himalaya');
    expect(tags).toContain('pilot');
  });

  it('returns preserved-only with no candidates for empty text', () => {
    const result = extractFromText('   \n\n  ');
    expect(result.candidates).toHaveLength(0);
    expect(result.extractionStatus).toBe('preserved-only');
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it('caps candidates at 40 with a warning', () => {
    const paragraphs = Array.from(
      { length: 60 },
      (_, i) =>
        `Idea number ${i}: what if village ${i} had a solar sensor station reporting river levels every hour?`,
    );
    const result = extractFromText(paragraphs.join('\n\n'));
    expect(result.candidates).toHaveLength(40);
    expect(result.warnings.some((warning) => warning.includes('Capped at 40'))).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Segmentation                                                        */
/* ------------------------------------------------------------------ */

describe('segmentation', () => {
  it('splits markdown headings and uses them as titles', () => {
    const markdown = [
      '# Glacier Dashboard',
      '',
      'We are building a dashboard platform for glacier villages with live sensor maps.',
      '',
      '## Storage decision',
      '',
      'We decided to use PostgreSQL through Supabase for all sensor readings.',
    ].join('\n');
    const result = extractFromText(markdown, { kind: 'markdown' });
    expect(result.kind).toBe('markdown');
    expect(result.candidates).toHaveLength(2);
    expect(result.candidates[0]?.title).toBe('Glacier Dashboard');
    expect(result.candidates[0]?.signal).toBe('project');
    expect(result.candidates[1]?.title).toBe('Storage decision');
    expect(result.candidates[1]?.signal).toBe('decision');
  });

  it('splits substantial bullets into separate candidates', () => {
    const markdown = [
      '- Idea: what if every village school had a weather station feeding the public dashboard?',
      '- Problem: the ESP32 sensor keeps failing whenever the Bluetooth link drops at night.',
      '- We shipped the first warning system and latency improved for downstream villages.',
    ].join('\n');
    const result = extractFromText(markdown, { kind: 'markdown' });
    expect(result.candidates).toHaveLength(3);
    expect(result.candidates.map((candidate) => candidate.signal)).toEqual([
      'idea',
      'problem',
      'outcome',
    ]);
  });

  it('groups short bullets into one candidate', () => {
    const result = extractFromText('- buy cables\n- charge batteries\n- pack the rover kit', {
      kind: 'markdown',
    });
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]?.body).toContain('buy cables');
  });

  it('detects conversation turns and skips system/trivial turns', () => {
    const chat = [
      'System: You are a helpful assistant with a long hidden prompt here.',
      'User: Idea: what if we built a glacier sensor dashboard for villages downstream?',
      'Assistant: That could work well with an ESP32 and a DHT11 sensor reporting every hour.',
      'User: ok',
      'Assistant: We decided to use Supabase and PostgreSQL for storing the sensor readings.',
    ].join('\n');
    const result = extractFromText(chat);
    expect(result.kind).toBe('conversation');
    expect(result.candidates).toHaveLength(3);
    expect(result.candidates[0]?.signal).toBe('idea');
    expect(result.candidates[2]?.signal).toBe('decision');
    expect(result.warnings.some((warning) => warning.includes('System turns'))).toBe(true);
    expect(result.candidates.some((candidate) => candidate.body.includes('hidden prompt'))).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* Duplicate / related detection                                       */
/* ------------------------------------------------------------------ */

describe('duplicate and related detection', () => {
  const existing: ExistingRecordRef[] = [
    {
      id: 'dup-1',
      title: 'Glacier melt sensor dashboard',
      body: 'ESP32 and DHT11 sensors warn villages about flood risk from Himalayan glacier lakes.',
      tags: ['esp32', 'sensors'],
    },
    {
      id: 'rel-1',
      title: 'Village flood warnings',
      body: 'Community warning systems for Himalayan rivers and monsoon floods.',
      tags: ['climate'],
    },
    {
      id: 'far-1',
      title: 'Pasta recipes',
      body: 'Tomato basil garlic and olive oil for a simple weeknight dinner.',
      tags: ['food'],
    },
  ];

  it('flags a very similar record as duplicate and a moderate one as related', () => {
    const result = extractFromText(
      'Glacier melt sensor dashboard using ESP32 and DHT11 sensors to warn villages about flood risk from Himalayan lakes.',
      { existing },
    );
    const candidate = result.candidates[0];
    expect(candidate?.duplicateOfId).toBe('dup-1');
    expect(candidate?.suggestedRelatedIds).toContain('rel-1');
    expect(candidate?.suggestedRelatedIds).not.toContain('dup-1');
    expect(candidate?.suggestedRelatedIds).not.toContain('far-1');
  });

  it('leaves unrelated text without duplicate or related ids', () => {
    const result = extractFromText(
      'Notes on orbital mechanics, docking windows and spacecraft communication delays.',
      { existing },
    );
    expect(result.candidates[0]?.duplicateOfId).toBeUndefined();
    expect(result.candidates[0]?.suggestedRelatedIds).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* JSON                                                                */
/* ------------------------------------------------------------------ */

describe('JSON ingest', () => {
  it('summarises an IMSA-style backup into entries and candidates', async () => {
    const backup = JSON.stringify({
      thoughts: [
        {
          id: 'a',
          title: 'Glacier Dashboard',
          body: 'Building a dashboard for glacier villages with ESP32 sensors.',
          kind: 'project',
          tags: ['esp32', 'climate'],
        },
        {
          id: 'b',
          title: 'Melt rate finding',
          body: 'Melt accelerated after warm nights in the valley.',
          kind: 'discovery',
          tags: ['glacier'],
        },
      ],
      links: [{ id: 'l1', sourceId: 'a', targetId: 'b', label: 'informs' }],
    });
    const result = await ingestFile(makeFile('imsa-backup.json', backup, 'application/json'));
    expect(result.kind).toBe('json');
    expect(result.extractionStatus).toBe('extracted');
    expect(result.entries).toEqual(['Glacier Dashboard', 'Melt rate finding']);
    expect(result.candidates).toHaveLength(2);
    expect(result.candidates[0]?.recordType).toBe('project');
    expect(result.candidates[0]?.tags).toEqual(['esp32', 'climate']);
    expect(result.candidates[1]?.recordType).toBe('research');
    expect(result.warnings.some((warning) => warning.includes('1 link'))).toBe(true);
  });

  it('extracts strings from generic JSON', async () => {
    const generic = JSON.stringify({
      name: 'River Watch',
      description: 'Idea: what if villages shared river level sensors on one public map?',
      stack: ['React', 'TypeScript', 'Supabase'],
      id: '123e4567-e89b-12d3-a456-426614174000',
    });
    const result = await ingestFile(makeFile('config.json', generic));
    expect(result.kind).toBe('json');
    expect(result.entries).toContain('description');
    expect(result.extractedText).toContain('River Watch');
    expect(result.extractedText).not.toContain('123e4567');
    expect(result.candidates.length).toBeGreaterThan(0);
  });

  it('falls back to partial text extraction for invalid JSON', async () => {
    const result = await ingestFile(
      makeFile('broken.json', '{not json — but a note about building a sensor dashboard platform'),
    );
    expect(result.kind).toBe('json');
    expect(result.extractionStatus).toBe('partial');
    expect(result.candidates.length).toBeGreaterThan(0);
    expect(result.warnings.some((warning) => warning.includes('did not parse'))).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* ZIP                                                                 */
/* ------------------------------------------------------------------ */

describe('readZipEntries', () => {
  it('round-trips stored entries and filters traversal/absolute names', async () => {
    const zip = await buildZip([
      { name: 'notes.md', data: '# Hello\n\nSensor notes.' },
      { name: 'data/info.txt', data: 'nested text' },
      { name: '../evil.txt', data: 'must not appear' },
      { name: '/absolute.txt', data: 'must not appear either' },
      { name: 'folder/', data: '' },
    ]);
    const entries = await readZipEntries(zip);
    expect(entries.map((entry) => entry.name)).toEqual(['notes.md', 'data/info.txt']);
    expect(new TextDecoder().decode(entries[0]?.data)).toContain('Sensor notes.');
    expect(new TextDecoder().decode(entries[1]?.data)).toBe('nested text');
  });

  it('round-trips a deflate-compressed entry', async () => {
    const payload = 'Glacier sensor readings '.repeat(50);
    const zip = await buildZip([{ name: 'readings.txt', data: payload, method: 8 }]);
    const entries = await readZipEntries(zip);
    expect(entries).toHaveLength(1);
    expect(new TextDecoder().decode(entries[0]?.data)).toBe(payload);
  });

  it('rejects non-ZIP data and archives over the entry cap', async () => {
    await expect(
      readZipEntries(new TextEncoder().encode('definitely not a zip file at all').buffer as ArrayBuffer),
    ).rejects.toThrow(/Not a ZIP/);

    const many = Array.from({ length: 501 }, (_, i) => ({
      name: `entry-${i}.txt`,
      data: 'x',
    }));
    const zip = await buildZip(many);
    await expect(readZipEntries(zip)).rejects.toThrow(/safety cap/);
  });
});

describe('ZIP ingest', () => {
  it('extracts text entries, lists entries and reports skipped binaries as partial', async () => {
    const zip = await buildZip([
      {
        name: 'notes.md',
        data: '# River Watch\n\nWe are building a dashboard platform for river villages with live warnings.',
      },
      { name: 'photo.png', data: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) },
      { name: '../evil.txt', data: 'traversal attempt' },
    ]);
    const result = await ingestFile(makeFile('project.zip', zip, 'application/zip'));
    expect(result.kind).toBe('zip');
    expect(result.extractionStatus).toBe('partial');
    expect(result.entries).toEqual(['notes.md', 'photo.png']);
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]?.title).toBe('River Watch');
    expect(result.extractedText).not.toContain('traversal attempt');
    expect(result.warnings.some((warning) => warning.includes('not text-extracted'))).toBe(true);
  });

  it('preserves a corrupt ZIP instead of throwing', async () => {
    const result = await ingestFile(makeFile('broken.zip', 'PK not really a zip archive......'));
    expect(result.kind).toBe('zip');
    expect(result.extractionStatus).toBe('preserved-only');
    expect(result.candidates[0]?.title).toBe('broken.zip');
  });
});

/* ------------------------------------------------------------------ */
/* DOCX                                                                */
/* ------------------------------------------------------------------ */

describe('DOCX ingest', () => {
  it('extracts paragraphs from word/document.xml inside a DOCX-like zip', async () => {
    const documentXml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>',
      '<w:p><w:r><w:t>Glacier Sensor Project</w:t></w:r></w:p>',
      '<w:p><w:r><w:t>We decided to use an ESP32 with a DHT11 sensor for melt &amp; humidity readings.</w:t></w:r></w:p>',
      '</w:body></w:document>',
    ].join('');
    const zip = await buildZip([
      { name: '[Content_Types].xml', data: '<Types/>' },
      { name: 'word/document.xml', data: documentXml, method: 8 },
    ]);
    const result = await ingestFile(
      makeFile(
        'glacier.docx',
        zip,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ),
    );
    expect(result.kind).toBe('docx');
    expect(result.extractionStatus).toBe('extracted');
    expect(result.entries).toContain('word/document.xml');
    expect(result.extractedText).toContain('Glacier Sensor Project');
    expect(result.extractedText).toContain('melt & humidity');
    expect(result.candidates.some((candidate) => candidate.signal === 'decision')).toBe(true);
  });

  it('preserves a DOCX without document.xml', async () => {
    const zip = await buildZip([{ name: 'readme.txt', data: 'no document here' }]);
    const result = await ingestFile(makeFile('empty.docx', zip));
    expect(result.extractionStatus).toBe('preserved-only');
    expect(result.candidates[0]?.title).toBe('empty.docx');
    expect(result.warnings.some((warning) => warning.includes('document.xml'))).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* PDF                                                                 */
/* ------------------------------------------------------------------ */

function buildPdf(streamContent: string, extraDict = ''): string {
  return [
    '%PDF-1.4',
    '1 0 obj << /Type /Catalog >> endobj',
    `2 0 obj << /Length ${streamContent.length} ${extraDict} >>`,
    'stream',
    streamContent,
    'endstream',
    'endobj',
    '%%EOF',
  ].join('\n');
}

describe('PDF ingest', () => {
  it('extracts uncompressed Tj/TJ text and labels the result partial', async () => {
    const content = [
      'BT /F1 24 Tf 100 700 Td (Glacier Sensor Dashboard) Tj ET',
      'BT /F1 12 Tf 100 660 Td [(We decided to use) 120 ( ESP32 sensors)] TJ ET',
    ].join('\n');
    const result = await ingestFile(makeFile('notes.pdf', buildPdf(content), 'application/pdf'));
    expect(result.kind).toBe('pdf');
    expect(result.extractionStatus).toBe('partial');
    expect(result.extractedText).toContain('Glacier Sensor Dashboard');
    expect(result.extractedText).toContain('We decided to use ESP32 sensors');
    expect(result.candidates.length).toBeGreaterThan(0);
    expect(result.warnings.some((warning) => warning.includes('Basic PDF'))).toBe(true);
  });

  it('extracts FlateDecode stream text', async () => {
    const content =
      'BT /F1 12 Tf 100 700 Td (Experiment: measured melt rates doubled after warm nights) Tj ET';
    const compressed = await compressBytes(new TextEncoder().encode(content), 'deflate');
    const header = new TextEncoder().encode(
      `%PDF-1.4\n2 0 obj << /Length ${compressed.byteLength} /Filter /FlateDecode >>\nstream\n`,
    );
    const footer = new TextEncoder().encode('\nendstream\nendobj\n%%EOF');
    const pdf = new Uint8Array(header.byteLength + compressed.byteLength + footer.byteLength);
    pdf.set(header, 0);
    pdf.set(compressed, header.byteLength);
    pdf.set(footer, header.byteLength + compressed.byteLength);

    const result = await ingestFile(makeFile('flate.pdf', pdf, 'application/pdf'));
    expect(result.extractionStatus).toBe('partial');
    expect(result.extractedText).toContain('measured melt rates doubled');
  });

  it('preserves a textless PDF without claiming OCR', async () => {
    const result = await ingestFile(
      makeFile('scan.pdf', '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF'),
    );
    expect(result.kind).toBe('pdf');
    expect(result.extractionStatus).toBe('preserved-only');
    expect(result.extractedText).toBe('');
    expect(result.candidates[0]?.title).toBe('scan.pdf');
    expect(result.candidates[0]?.recordType).toBe('document');
    expect(result.warnings.some((warning) => warning.includes('no OCR'))).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Images, unknown types, size limit, plain files                      */
/* ------------------------------------------------------------------ */

describe('preserved-only and plain files', () => {
  it('preserves images with a document candidate and no OCR claim', async () => {
    const result = await ingestFile(
      makeFile('glacier-photo.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47]), 'image/png'),
    );
    expect(result.kind).toBe('image');
    expect(result.extractionStatus).toBe('preserved-only');
    expect(result.extractedText).toBe('');
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]?.title).toBe('glacier-photo.png');
    expect(result.candidates[0]?.recordType).toBe('document');
    expect(result.candidates[0]?.category).toBe('Media');
    expect(result.warnings.some((warning) => warning.includes('No OCR'))).toBe(true);
  });

  it('preserves unknown binary types', async () => {
    const result = await ingestFile(makeFile('firmware.bin', new Uint8Array([1, 2, 3])));
    expect(result.kind).toBe('unknown');
    expect(result.extractionStatus).toBe('preserved-only');
    expect(result.candidates[0]?.title).toBe('firmware.bin');
  });

  it('rejects files over the 25 MB limit with a clear error', async () => {
    const oversized = {
      name: 'huge.zip',
      type: 'application/zip',
      size: MAX_INGEST_FILE_BYTES + 1,
      arrayBuffer: async () => new ArrayBuffer(0),
      text: async () => '',
    };
    await expect(ingestFile(oversized)).rejects.toThrow(/ingest limit/);
  });

  it('ingests markdown and conversation text files with the right kind', async () => {
    const markdown = await ingestFile(
      makeFile('notes.md', '# Plan\n\nWe are building a sensor dashboard platform for villages.'),
    );
    expect(markdown.kind).toBe('markdown');
    expect(markdown.candidates[0]?.title).toBe('Plan');

    const chat = await ingestFile(
      makeFile(
        'chat.txt',
        'User: Idea: what if villages shared one river sensor map?\nAssistant: We decided to use React and Supabase for the first version.',
        'text/plain',
      ),
    );
    expect(chat.kind).toBe('conversation');
    expect(chat.candidates).toHaveLength(2);
  });

  it('preserves CSV rows as partial text with header entries', async () => {
    const result = await ingestFile(
      makeFile('readings.csv', 'timestamp,temperature,humidity\n2026-12-29,11,60\n'),
    );
    expect(result.kind).toBe('text');
    expect(result.extractionStatus).toBe('partial');
    expect(result.entries).toEqual(['timestamp', 'temperature', 'humidity']);
    expect(result.extractedText).toContain('temperature');
  });
});


describe('conversation without speaker turns', () => {
  it('still extracts candidates instead of dropping pasted text', () => {
    const r = extractFromText(
      'Idea: build a gesture mouse with an ESP32 and MPU6050. Problem: desk space is limited. Solution: use hand tilt for cursor control. We decided to use Bluetooth HID. Experiment: tested latency at 12ms.',
      { kind: 'conversation', existing: [] },
    );
    expect(r.candidates.length).toBeGreaterThan(0);
    expect(r.extractionStatus).toBe('extracted');
  });
});
