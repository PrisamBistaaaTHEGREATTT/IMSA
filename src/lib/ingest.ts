/**
 * IMSA V2 ingestion — deterministic, local-only extraction.
 *
 * Turns dropped files / pasted text into candidate records using keyword
 * rules, a technology dictionary and token-overlap matching against
 * existing records. Nothing here calls a network or an AI model, and
 * candidates are only ever derived from text that was actually present
 * in the input (or, for preserved-only files, from the filename/size
 * metadata, clearly labelled as such).
 *
 * This module is intentionally standalone (its own types) so it can be
 * integrated without coupling to the current Thought model.
 */

export type IngestKind =
  | 'text'
  | 'markdown'
  | 'json'
  | 'image'
  | 'pdf'
  | 'docx'
  | 'zip'
  | 'conversation'
  | 'unknown';

export interface ExtractedCandidate {
  title: string;
  body: string;
  recordType:
    | 'idea'
    | 'project'
    | 'technology'
    | 'experiment'
    | 'decision'
    | 'research'
    | 'document';
  category: string;
  tags: string[];
  /** 0..1 — rule-strength based, not a model probability. */
  confidence: number;
  duplicateOfId?: string;
  suggestedRelatedIds: string[];
  signal:
    | 'idea'
    | 'project'
    | 'technology'
    | 'decision'
    | 'problem'
    | 'solution'
    | 'experiment'
    | 'outcome'
    | 'note';
}

export interface IngestResult {
  kind: IngestKind;
  extractionStatus: 'extracted' | 'partial' | 'preserved-only';
  extractedText: string;
  candidates: ExtractedCandidate[];
  warnings: string[];
  /** Entry names for ZIP/DOCX, record titles for JSON backups, etc. */
  entries?: string[];
}

export interface ExistingRecordRef {
  id: string;
  title: string;
  body: string;
  tags: string[];
}

/** Hard upload cap: files larger than this are rejected with an error. */
export const MAX_INGEST_FILE_BYTES = 25 * 1024 * 1024;

const MAX_CANDIDATES = 40;
const MAX_TEXT_CHARS = 1_000_000;
const MAX_BODY_CHARS = 4_000;
const MAX_ZIP_ENTRIES = 500;
const MAX_ZIP_ENTRY_BYTES = 32 * 1024 * 1024;
const MAX_ZIP_TOTAL_BYTES = 128 * 1024 * 1024;
const MAX_ZIP_TEXT_ENTRIES = 50;
const DUPLICATE_THRESHOLD = 0.72;
const RELATED_THRESHOLD = 0.28;

/* ------------------------------------------------------------------ */
/* Technology dictionary                                               */
/* ------------------------------------------------------------------ */

interface TechDef {
  name: string;
  tag: string;
  pattern: RegExp;
}

function tech(name: string, tag: string, source: string): TechDef {
  return { name, tag, pattern: new RegExp(source, 'i') };
}

const TECHNOLOGIES: TechDef[] = [
  tech('React', 'react', String.raw`(?<![a-z0-9])react(?:\.js)?(?![a-z0-9])`),
  tech('TypeScript', 'typescript', String.raw`\btypescript\b`),
  tech('JavaScript', 'javascript', String.raw`\bjavascript\b`),
  tech('Three.js', 'three-js', String.raw`\bthree\.js\b|\bthreejs\b`),
  tech('WebGL', 'webgl', String.raw`\bwebgl2?\b`),
  tech('PostgreSQL', 'postgresql', String.raw`\bpostgres(?:ql)?\b`),
  tech('Supabase', 'supabase', String.raw`\bsupabase\b`),
  tech('SQLite', 'sqlite', String.raw`\bsqlite\b`),
  tech('MySQL', 'mysql', String.raw`\bmysql\b`),
  tech('MongoDB', 'mongodb', String.raw`\bmongodb\b`),
  tech('Firebase', 'firebase', String.raw`\bfirebase\b`),
  tech('Node.js', 'node-js', String.raw`\bnode\.js\b|\bnodejs\b`),
  tech('Vite', 'vite', String.raw`\bvite\b`),
  tech('Tailwind CSS', 'tailwind', String.raw`\btailwind(?:\s?css)?\b`),
  tech('Next.js', 'next-js', String.raw`\bnext\.js\b|\bnextjs\b`),
  tech('Vue', 'vue', String.raw`\bvue(?:\.js)?\b`),
  tech('Angular', 'angular', String.raw`\bangular\b`),
  tech('Svelte', 'svelte', String.raw`\bsvelte(?:kit)?\b`),
  tech('GraphQL', 'graphql', String.raw`\bgraphql\b`),
  tech('REST API', 'rest-api', String.raw`\brest(?:ful)?\s+api\b`),
  tech('WebSocket', 'websocket', String.raw`\bwebsockets?\b`),
  tech('Python', 'python', String.raw`\bpython\b`),
  tech('Rust', 'rust', String.raw`(?<![a-z0-9])rust(?![a-z0-9])`),
  tech('Java', 'java', String.raw`\bjava\b(?!script)`),
  tech('C++', 'cpp', String.raw`\bc\+\+\b`),
  tech('C#', 'csharp', String.raw`\bc#(?![a-z0-9])`),
  tech('Swift', 'swift', String.raw`\bswift(?:ui)?\b`),
  tech('Kotlin', 'kotlin', String.raw`\bkotlin\b`),
  tech('Flutter', 'flutter', String.raw`\bflutter\b`),
  tech('PHP', 'php', String.raw`\bphp\b`),
  tech('Ruby', 'ruby', String.raw`\bruby(?:\s+on\s+rails)?\b`),
  tech('HTML', 'html', String.raw`\bhtml5?\b`),
  tech('CSS', 'css', String.raw`\bcss3?\b`),
  tech('Docker', 'docker', String.raw`\bdocker\b`),
  tech('Kubernetes', 'kubernetes', String.raw`\bkubernetes\b|\bk8s\b`),
  tech('GitHub', 'github', String.raw`\bgithub\b`),
  tech('Cloudflare', 'cloudflare', String.raw`\bcloudflare\b`),
  tech('Vercel', 'vercel', String.raw`\bvercel\b`),
  tech('AWS', 'aws', String.raw`\baws\b|\bamazon\s+web\s+services\b`),
  tech('Linux', 'linux', String.raw`\blinux\b`),
  tech('Android', 'android', String.raw`\bandroid\b`),
  tech('iOS', 'ios', String.raw`\bios\b`),
  tech('ESP32', 'esp32', String.raw`\besp32\b`),
  tech('Arduino', 'arduino', String.raw`\barduino\b`),
  tech('Raspberry Pi', 'raspberry-pi', String.raw`\braspberry\s?pi\b`),
  tech('DHT11', 'dht11', String.raw`\bdht11\b|\bdht22\b`),
  tech('HC-SR04', 'hc-sr04', String.raw`\bhc-?sr04\b|\bultrasonic\s+sensor\b`),
  tech('Bluetooth', 'bluetooth', String.raw`\bbluetooth\b|\bble\b`),
  tech('LoRa', 'lora', String.raw`\blora(?:wan)?\b`),
  tech('MQTT', 'mqtt', String.raw`\bmqtt\b`),
  tech('GPS', 'gps', String.raw`\bgps\b`),
  tech('Sensors', 'sensors', String.raw`\bsensors?\b`),
  tech('Unity', 'unity', String.raw`\bunity(?:3d)?\b`),
  tech('Roblox', 'roblox', String.raw`\broblox\b`),
  tech('Unreal Engine', 'unreal', String.raw`\bunreal(?:\s+engine)?\b`),
  tech('OpenGL', 'opengl', String.raw`\bopengl\b`),
  tech('Vulkan', 'vulkan', String.raw`\bvulkan\b`),
  tech('Blender', 'blender', String.raw`\bblender\b`),
  tech('TensorFlow', 'tensorflow', String.raw`\btensorflow\b`),
  tech('PyTorch', 'pytorch', String.raw`\bpytorch\b`),
  tech('Machine Learning', 'machine-learning', String.raw`\bmachine\s+learning\b`),
  tech('LLM', 'llm', String.raw`\bllms?\b|\blarge\s+language\s+models?\b`),
];

interface TechHit {
  name: string;
  tag: string;
  index: number;
}

function detectTechnologies(text: string): TechHit[] {
  const hits: TechHit[] = [];
  for (const def of TECHNOLOGIES) {
    const match = def.pattern.exec(text);
    if (match) hits.push({ name: def.name, tag: def.tag, index: match.index });
  }
  return hits.sort((a, b) => a.index - b.index || a.name.localeCompare(b.name));
}

/* ------------------------------------------------------------------ */
/* Keyword tags + categories                                           */
/* ------------------------------------------------------------------ */

const KEYWORD_TAGS: Array<{ tag: string; pattern: RegExp }> = [
  { tag: 'climate', pattern: /\bclimate\b/i },
  { tag: 'glacier', pattern: /\bglaciers?\b|\bmelt(?:ing)?\b/i },
  { tag: 'weather', pattern: /\bweather\b|\bmonsoon\b|\brainfall\b/i },
  { tag: 'multiplayer', pattern: /\bmultiplayer\b|\blobby\b|\bmatchmaking\b/i },
  { tag: 'game', pattern: /\bgames?\b|\bgameplay\b|\bleaderboard\b/i },
  { tag: 'performance', pattern: /\bperformance\b|\blag(?:gy)?\b|\bfps\b|\blatency\b|\boptim\w+\b/i },
  { tag: 'database', pattern: /\bdatabase\b|\bschema\b|\bmigrations?\b|\bsql\b/i },
  { tag: 'authentication', pattern: /\bauth(?:entication|orization)?\b|\blogin\b|\bsign[- ]?in\b/i },
  { tag: 'security', pattern: /\bsecurity\b|\bencryption\b|\bvulnerabilit\w+\b/i },
  { tag: 'mobile', pattern: /\bmobile\b|\bsmartphone\b|\bphone\b/i },
  { tag: 'web', pattern: /\bwebsite\b|\bweb\s?app\b|\bbrowser\b|\bfrontend\b|\bbackend\b/i },
  { tag: 'ai', pattern: /\bartificial\s+intelligence\b|(?<![a-z])ai(?![a-z])/i },
  { tag: 'robotics', pattern: /\brobots?\b|\brover\b|\bservo\b|\bdrone\b/i },
  { tag: 'maps', pattern: /\bmaps?\b|\bgeospatial\b|\bgis\b/i },
  { tag: 'education', pattern: /\beducation\b|\bstudents?\b|\bschool\b|\blearning\b/i },
  { tag: 'health', pattern: /\bhealth\b|\bmedical\b|\bpatients?\b/i },
  { tag: 'finance', pattern: /\bfinance\b|\bbudget\b|\bpayments?\b|\bmoney\b/i },
  { tag: 'music', pattern: /\bmusic\b|\bsongs?\b|\baudio\b/i },
  { tag: 'video', pattern: /\bvideo\b|\banimation\b|\brendering\b/i },
  { tag: 'design', pattern: /\bui\b|\bux\b|\bdesign\b|\binterface\b/i },
  { tag: 'testing', pattern: /\btests?\b|\btesting\b|\bbenchmark\w*\b/i },
  { tag: 'deployment', pattern: /\bdeploy\w*\b|\bhosting\b|\bproduction\b/i },
  { tag: 'data', pattern: /\bdatasets?\b|\bdata\s+pipeline\b|\banalytics\b/i },
  { tag: 'api', pattern: /\bapis?\b|\bendpoints?\b/i },
  { tag: 'research', pattern: /\bresearch\b|\bstudy\b|\bpaper\b|\bfindings?\b/i },
  { tag: 'environment', pattern: /\benvironment\w*\b|\brivers?\b|\bflood\w*\b|\bhabitat\b/i },
];

const CATEGORY_RULES: Array<{ category: string; pattern: RegExp }> = [
  { category: 'Climate & Environment', pattern: /\bglaciers?\b|\bclimate\b|\bmelt(?:ing)?\b|\bmonsoon\b|\bflood\w*\b|\bhabitat\b|\bwildlife\b/i },
  { category: 'Hardware & Sensors', pattern: /\besp32\b|\barduino\b|\bsensors?\b|\braspberry\s?pi\b|\bservo\b|\brover\b|\bcircuit\b|\bdht11\b|\bhc-?sr04\b/i },
  { category: 'Games & 3D', pattern: /\bgames?\b|\broblox\b|\bunity\b|\bmultiplayer\b|\bleaderboard\b|\b3d\b|\bwebgl\b|\bthree\.js\b/i },
  { category: 'AI & Data', pattern: /\bmachine\s+learning\b|\bllms?\b|\bneural\b|\bdatasets?\b|\btensorflow\b|\bpytorch\b|\bartificial\s+intelligence\b/i },
  { category: 'Education', pattern: /\beducation\b|\bstudents?\b|\bschool\b|\bclassroom\b/i },
  { category: 'Health', pattern: /\bhealth\b|\bmedical\b|\bpatients?\b|\bclinic\w*\b/i },
  { category: 'Web & Software', pattern: /\breact\b|\btypescript\b|\bwebsite\b|\bweb\s?app\b|\bdashboard\b|\bdatabase\b|\bapi\b|\bfrontend\b|\bbackend\b|\bapp\b/i },
];

/* ------------------------------------------------------------------ */
/* Signal classification                                               */
/* ------------------------------------------------------------------ */

type Signal = ExtractedCandidate['signal'];
type RecordType = ExtractedCandidate['recordType'];

interface SignalRule {
  signal: Signal;
  patterns: Array<{ pattern: RegExp; weight: number }>;
}

function rule(signal: Signal, entries: Array<[string, number]>): SignalRule {
  return {
    signal,
    patterns: entries.map(([source, weight]) => ({
      pattern: new RegExp(source, 'gi'),
      weight,
    })),
  };
}

/** Ordered by tie-break priority: earlier rules win equal scores. */
const SIGNAL_RULES: SignalRule[] = [
  rule('decision', [
    [String.raw`\bdecided\b|\bdecision\b|\bfinal call\b|\bsettled on\b`, 2.5],
    [String.raw`\bwe will use\b|\bgoing with\b|\bchosen\b|\bchoose\b|\bselected\b|\bagreed\b|\badopt(?:ed|ing)?\b`, 2],
    [String.raw`\bshould use\b|\bwill go with\b`, 1],
  ]),
  rule('solution', [
    [String.raw`\bsolution\b|\bsolved\b|\bresolved\b|\bworkaround\b`, 2.5],
    [String.raw`\bfixed\b|\bfix(?:ing|es)?\b|\bpatched\b`, 2],
    [String.raw`\bapproach\s*:`, 1],
  ]),
  rule('problem', [
    [String.raw`\bproblem\b|\bblocker\b|\bdoesn'?t work\b|\bnot working\b|\bbroken\b`, 2.5],
    [String.raw`\bbug\b|\berror\b|\bcrash\w*\b|\bfail(?:s|ing|ure)?\b|\bbottleneck\b|\bstuck\b`, 2],
    [String.raw`\bissue\b|\blaggy\b|\blag\b|\brisk\b`, 1],
  ]),
  rule('experiment', [
    [String.raw`\bexperiment\w*\b|\bhypothesis\b|\ba\/b test\b`, 2.5],
    [String.raw`\btested\b|\bbenchmark\w*\b|\btrial\b|\bmeasured\b`, 2],
    [String.raw`\btesting\b|\bprototype\b`, 1],
  ]),
  rule('outcome', [
    [String.raw`\boutcome\b|\bshipped\b|\blaunched\b|\bachieved\b|\bdelivered\b`, 2.5],
    [String.raw`\bcompleted\b|\bimproved\b|\breduced\b|\bincreased\b|\bsuccess\w*\b|\bworks now\b`, 2],
    [String.raw`\bresults?\b`, 1],
  ]),
  rule('idea', [
    [String.raw`\bidea\b|\bwhat if\b|\bbrainstorm\w*\b`, 2.5],
    [String.raw`\bimagine\b|\bconcept\b|\bproposal\b|\bcould we\b|\bvision\b`, 1.5],
    [String.raw`\bmaybe we should\b`, 1],
  ]),
  rule('project', [
    [String.raw`\bproject\b|\bbuilding\b|\bdeveloping\b`, 2],
    [String.raw`\bdashboard\b|\bplatform\b|\bwebsite\b|\bweb\s?app\b`, 1.5],
    [String.raw`\bapp\b|\bgame\b|\bsystem\b|\btool\b|\bbuild\b`, 1],
  ]),
  rule('technology', [
    [String.raw`\btech stack\b|\bstack\b|\bframework\b|\blibrary\b|\barchitecture\b`, 2],
    [String.raw`\bdatabase\b|\bapi\b|\bbuilt with\b|\busing\b`, 1],
  ]),
];

const LABEL_SIGNALS: Record<string, Signal> = {
  idea: 'idea',
  project: 'project',
  technology: 'technology',
  tech: 'technology',
  decision: 'decision',
  problem: 'problem',
  issue: 'problem',
  solution: 'solution',
  fix: 'solution',
  experiment: 'experiment',
  outcome: 'outcome',
  result: 'outcome',
  results: 'outcome',
  note: 'note',
  research: 'note',
};

function classifySignal(
  text: string,
  techCount: number,
): { signal: Signal; score: number; labelled: boolean } {
  const labelMatch = /^\s*(?:[-*>#\s]*)([a-z]+)\s*:/i.exec(text);
  const label = labelMatch?.[1]?.toLowerCase();
  if (label && label in LABEL_SIGNALS) {
    return { signal: LABEL_SIGNALS[label] as Signal, score: 3, labelled: true };
  }

  let best: Signal = 'note';
  let bestScore = 0;
  for (const signalRule of SIGNAL_RULES) {
    let score = 0;
    for (const { pattern, weight } of signalRule.patterns) {
      const matches = text.match(pattern);
      if (matches) score += weight * Math.min(matches.length, 2);
    }
    if (signalRule.signal === 'technology') {
      // Kept below a single strong signal keyword (e.g. "decided") so a
      // decision/problem about named tech still classifies as such.
      score += Math.min(techCount, 3) * 0.6;
    }
    if (score > bestScore) {
      bestScore = score;
      best = signalRule.signal;
    }
  }
  return { signal: best, score: bestScore, labelled: false };
}

function recordTypeForSignal(signal: Signal, text: string): RecordType {
  switch (signal) {
    case 'idea':
      return 'idea';
    case 'project':
      return 'project';
    case 'technology':
      return 'technology';
    case 'experiment':
      return 'experiment';
    case 'decision':
      return 'decision';
    case 'problem':
    case 'solution':
    case 'outcome':
      return 'research';
    case 'note':
      return /\bresearch\b|\bstudy\b|\bpaper\b|\bfindings?\b|\bquestion\b/i.test(text)
        ? 'research'
        : 'document';
  }
}

const RECORD_TYPE_LABELS: Record<RecordType, string> = {
  idea: 'Ideas',
  project: 'Projects',
  technology: 'Technology',
  experiment: 'Experiments',
  decision: 'Decisions',
  research: 'Research',
  document: 'Documents',
};

function categoryFor(text: string, recordType: RecordType): string {
  for (const { category, pattern } of CATEGORY_RULES) {
    if (pattern.test(text)) return category;
  }
  return RECORD_TYPE_LABELS[recordType];
}

/* ------------------------------------------------------------------ */
/* Tokenisation + overlap (duplicate / related detection)              */
/* ------------------------------------------------------------------ */

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were',
  'will', 'would', 'can', 'could', 'should', 'have', 'has', 'had', 'not',
  'but', 'all', 'any', 'our', 'your', 'their', 'they', 'them', 'then',
  'than', 'into', 'over', 'under', 'about', 'when', 'what', 'which', 'who',
  'how', 'why', 'its', 'it', 'is', 'in', 'on', 'of', 'to', 'a', 'an', 'we',
  'i', 'you', 'he', 'she', 'be', 'been', 'being', 'do', 'does', 'did',
  'use', 'using', 'used', 'make', 'made', 'get', 'one', 'two', 'also',
  'just', 'more', 'most', 'other', 'some', 'such', 'only', 'very', 'out',
]);

function stem(token: string): string {
  if (token.length > 5 && token.endsWith('ies')) return `${token.slice(0, -3)}y`;
  if (token.length > 6 && token.endsWith('ing')) return token.slice(0, -3);
  if (token.length > 5 && token.endsWith('ed')) return token.slice(0, -2);
  // Only sibilant plurals lose "es" (classes→class); plain plurals lose
  // just "s" so villages→village, lakes→lake, sensors→sensor.
  if (token.length > 4 && /(?:ses|xes|zes|ches|shes)$/.test(token)) {
    return token.slice(0, -2);
  }
  if (token.length > 3 && token.endsWith('s') && !token.endsWith('ss')) {
    return token.slice(0, -1);
  }
  return token;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9+#.]+/)
    .map((token) => token.replace(/^\.+|\.+$/g, ''))
    .filter((token) => token.length >= 2 && !STOPWORDS.has(token))
    .map(stem);
}

/**
 * Binary (set) cosine over stemmed tokens. Term-frequency cosine was
 * rejected here: repeated words (a title echoed in the body, "sensor"
 * mentioned five times) inflate the norm and bury genuine overlap.
 */
function tokenSet(text: string): Set<string> {
  return new Set(tokenize(text));
}

function setCosine(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  for (const token of smaller) {
    if (larger.has(token)) intersection += 1;
  }
  return intersection / Math.sqrt(a.size * b.size);
}

function normalizeTitle(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function matchExisting(
  title: string,
  body: string,
  tags: string[],
  existing: ExistingRecordRef[] | undefined,
): { duplicateOfId?: string; suggestedRelatedIds: string[] } {
  if (!existing || existing.length === 0) return { suggestedRelatedIds: [] };
  const candidateTokens = tokenSet(`${title} ${body} ${tags.join(' ')}`);
  const scored = existing
    .map((record) => {
      const exactTitle =
        normalizeTitle(title).length > 3 &&
        normalizeTitle(title) === normalizeTitle(record.title);
      const score = exactTitle
        ? 1
        : setCosine(
            candidateTokens,
            tokenSet(`${record.title} ${record.body} ${record.tags.join(' ')}`),
          );
      return { id: record.id, score };
    })
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));

  const duplicate = scored.find((entry) => entry.score >= DUPLICATE_THRESHOLD);
  const suggestedRelatedIds = scored
    .filter(
      (entry) =>
        entry.score >= RELATED_THRESHOLD &&
        entry.score < DUPLICATE_THRESHOLD &&
        entry.id !== duplicate?.id,
    )
    .slice(0, 5)
    .map((entry) => entry.id);

  return duplicate
    ? { duplicateOfId: duplicate.id, suggestedRelatedIds }
    : { suggestedRelatedIds };
}

/* ------------------------------------------------------------------ */
/* Candidate construction                                              */
/* ------------------------------------------------------------------ */

function cleanInline(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleFromText(text: string, heading?: string): string {
  if (heading) {
    const cleaned = cleanInline(heading).replace(/[:#]+$/, '').trim();
    if (cleaned) return truncateTitle(cleaned);
  }
  let source = text.trim().replace(/^[-*>#\s]+/, '');
  // Drop a leading classification label ("Idea: …", "Decision: …").
  source = source.replace(
    /^(idea|project|technology|tech|decision|problem|issue|solution|fix|experiment|outcome|results?|note|research)\s*:\s*/i,
    '',
  );
  const firstLine = source.split('\n')[0] ?? '';
  const sentence = /^[^.!?]{3,}?[.!?](?=\s|$)/.exec(firstLine)?.[0] ?? firstLine;
  const cleaned = cleanInline(sentence).replace(/[.!?]+$/, '').trim();
  return truncateTitle(cleaned || 'Untitled extract');
}

function truncateTitle(title: string): string {
  if (title.length <= 80) return title;
  const cut = title.slice(0, 80);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trim();
}

function extractTags(text: string, techHits: TechHit[]): string[] {
  const tags: string[] = [];
  const push = (tag: string) => {
    const normalized = tag.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (normalized && !tags.includes(normalized)) tags.push(normalized);
  };

  for (const hit of techHits) push(hit.tag);
  for (const { tag, pattern } of KEYWORD_TAGS) {
    if (pattern.test(text)) push(tag);
  }
  // Explicit hashtags and a "tags: a, b" line, taken verbatim from the text.
  for (const match of text.matchAll(/(?<![a-z0-9])#([a-z][a-z0-9-]{1,30})/gi)) {
    if (match[1]) push(match[1]);
  }
  const tagsLine = /^\s*tags?\s*:\s*(.+)$/im.exec(text);
  if (tagsLine?.[1]) {
    for (const part of tagsLine[1].split(/[,;]/)) push(part.trim());
  }
  return tags.slice(0, 8);
}

interface Segment {
  text: string;
  heading?: string;
  speaker?: string;
}

function buildCandidate(
  segment: Segment,
  existing: ExistingRecordRef[] | undefined,
  overrides?: {
    title?: string;
    body?: string;
    recordType?: RecordType;
    tags?: string[];
    confidence?: number;
  },
): ExtractedCandidate {
  const rawText = segment.heading ? `${segment.heading}\n${segment.text}` : segment.text;
  const techHits = detectTechnologies(rawText);
  const { signal, score, labelled } = classifySignal(segment.text, techHits.length);
  const recordType = overrides?.recordType ?? recordTypeForSignal(signal, rawText);
  const title = overrides?.title ?? titleFromText(segment.text, segment.heading);
  const body = (overrides?.body ?? segment.text).trim().slice(0, MAX_BODY_CHARS);
  const tags = overrides?.tags ?? extractTags(rawText, techHits);

  let confidence = 0.42 + Math.min(score, 4) * 0.09;
  if (labelled) confidence += 0.08;
  if (segment.heading) confidence += 0.05;
  if (techHits.length > 0) confidence += 0.04;
  if (body.length >= 120) confidence += 0.05;
  if (signal === 'note') confidence = Math.min(confidence, 0.58);
  confidence = Math.round(Math.min(0.95, Math.max(0.3, confidence)) * 100) / 100;

  const { duplicateOfId, suggestedRelatedIds } = matchExisting(title, body, tags, existing);

  return {
    title,
    body,
    recordType,
    category: categoryFor(rawText, recordType),
    tags,
    confidence: overrides?.confidence ?? confidence,
    ...(duplicateOfId ? { duplicateOfId } : {}),
    suggestedRelatedIds,
    signal,
  };
}

function capCandidates(
  candidates: ExtractedCandidate[],
  warnings: string[],
): ExtractedCandidate[] {
  if (candidates.length <= MAX_CANDIDATES) return candidates;
  warnings.push(
    `Capped at ${MAX_CANDIDATES} candidates (${candidates.length} segments found); ` +
      'the strongest-signal segments were kept.',
  );
  return candidates
    .map((candidate, index) => ({ candidate, index }))
    .sort(
      (a, b) =>
        b.candidate.confidence - a.candidate.confidence || a.index - b.index,
    )
    .slice(0, MAX_CANDIDATES)
    .sort((a, b) => a.index - b.index)
    .map(({ candidate }) => candidate);
}

/* ------------------------------------------------------------------ */
/* Segmentation: headings / paragraphs / bullets / conversation turns  */
/* ------------------------------------------------------------------ */

const KNOWN_SPEAKERS = new Set([
  'user', 'human', 'assistant', 'ai', 'muse', 'system', 'chatgpt', 'model',
]);
const NON_SPEAKER_LABELS = new Set([
  ...Object.keys(LABEL_SIGNALS),
  'warning', 'example', 'title', 'tags', 'tag', 'category', 'status',
  'date', 'author', 'summary', 'description', 'name', 'type', 'kind',
  'http', 'https', 'www', 'step', 'phase', 'chapter', 'section', 'part',
]);

interface TurnStart {
  speaker: string;
  rest: string;
}

function matchTurnStart(line: string): TurnStart | null {
  const headingTurn = /^#{1,6}\s*(user|human|assistant|ai|muse|system)\s*:?\s*$/i.exec(line);
  if (headingTurn?.[1]) return { speaker: headingTurn[1].toLowerCase(), rest: '' };

  const match =
    /^\s*(?:\*\*)?([A-Za-z][A-Za-z0-9 ]{0,28}?)(?:\*\*)?\s*:\s+(.*)$/.exec(line);
  if (!match?.[1]) return null;
  const speaker = match[1].trim().toLowerCase();
  if (NON_SPEAKER_LABELS.has(speaker)) return null;
  const isKnown = KNOWN_SPEAKERS.has(speaker) || /^speaker\s*\d+$/.test(speaker);
  // Unknown single-word labels only count when they look like a name
  // (capitalised in the source) — decided by the caller via counts.
  if (!isKnown && !/^[A-Z]/.test(match[1].trim())) return null;
  return { speaker, rest: match[2] ?? '' };
}

function detectConversation(lines: string[]): boolean {
  const speakers = new Map<string, number>();
  let knownTurns = 0;
  let totalTurns = 0;
  for (const line of lines) {
    const turn = matchTurnStart(line);
    if (!turn) continue;
    totalTurns += 1;
    speakers.set(turn.speaker, (speakers.get(turn.speaker) ?? 0) + 1);
    if (KNOWN_SPEAKERS.has(turn.speaker)) knownTurns += 1;
  }
  if (knownTurns >= 2) return true;
  // Named-speaker transcripts (Alice: / Bob:) need several alternating turns.
  return totalTurns >= 4 && speakers.size >= 2;
}

function segmentConversation(lines: string[], warnings: string[]): Segment[] {
  const segments: Segment[] = [];
  const preamble: string[] = [];
  let current: { speaker: string; lines: string[] } | null = null;
  let systemTurns = 0;

  const flush = () => {
    if (!current) return;
    const text = current.lines.join('\n').trim();
    if (current.speaker === 'system') {
      systemTurns += 1;
    } else if (text) {
      segments.push({ text, speaker: current.speaker });
    }
    current = null;
  };

  for (const line of lines) {
    const turn = matchTurnStart(line);
    if (turn) {
      flush();
      current = { speaker: turn.speaker, lines: turn.rest ? [turn.rest] : [] };
    } else if (current) {
      current.lines.push(line);
    } else if (line.trim()) {
      preamble.push(line);
    }
  }
  flush();

  // Pasted text labelled "conversation" but without speaker turns is still
  // knowledge: fall back to document segmentation instead of dropping it.
  if (segments.length === 0) return segmentDocument(lines);
  const preambleText = preamble.join('\n').trim();
  if (preambleText.length >= 20) segments.unshift({ text: preambleText });

  if (systemTurns > 0) {
    warnings.push('System turns were not turned into candidates.');
  }
  // Drop trivial turns ("ok", "thanks") when substantive ones exist.
  const substantive = segments.filter((segment) => segment.text.length >= 20);
  return substantive.length > 0 ? substantive : segments;
}

function segmentDocument(lines: string[]): Segment[] {
  const segments: Segment[] = [];
  let heading: string | undefined;
  let paragraph: string[] = [];
  let bullets: string[] = [];
  let inFence = false;

  const flushParagraph = () => {
    const text = paragraph.join('\n').trim();
    paragraph = [];
    if (!text) return;
    segments.push({ text, ...(heading ? { heading } : {}) });
    heading = undefined;
  };

  const flushBullets = () => {
    if (bullets.length === 0) return;
    const items = bullets;
    bullets = [];
    const substantial = items.filter((item) => item.length >= 60);
    if (items.length > 1 && substantial.length === items.length) {
      for (const item of items) {
        segments.push({ text: item, ...(heading ? { heading } : {}) });
        heading = undefined;
      }
    } else {
      segments.push({
        text: items.map((item) => `- ${item}`).join('\n'),
        ...(heading ? { heading } : {}),
      });
      heading = undefined;
    }
  };

  const flushAll = () => {
    flushParagraph();
    flushBullets();
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\r$/, '');
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      paragraph.push(line);
      continue;
    }
    const headingMatch = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (headingMatch?.[1]) {
      flushAll();
      heading = headingMatch[1].trim();
      continue;
    }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flushAll();
      continue;
    }
    const bulletMatch = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.+)$/.exec(line);
    if (bulletMatch?.[1]) {
      flushParagraph();
      bullets.push(bulletMatch[1].trim());
      continue;
    }
    if (line.trim() === '') {
      flushAll();
      continue;
    }
    flushBullets();
    const cleaned = line.replace(/^\s*>\s?/, '').trim();
    // Table rows: keep cell text, drop separator rows.
    if (/^\|?[\s:|-]+\|?$/.test(cleaned) && cleaned.includes('-')) continue;
    paragraph.push(cleaned.replace(/^\||\|$/g, '').replace(/\s*\|\s*/g, ' · '));
  }
  flushAll();

  // A heading with no body still yields a segment via its paragraph;
  // a trailing bare heading is kept as its own note if nothing else exists.
  if (segments.length === 0 && heading) {
    segments.push({ text: heading });
  }
  return segments;
}

/* ------------------------------------------------------------------ */
/* extractFromText                                                     */
/* ------------------------------------------------------------------ */

export function extractFromText(
  text: string,
  opts?: { sourceName?: string; existing?: ExistingRecordRef[]; kind?: IngestKind },
): IngestResult {
  const warnings: string[] = [];
  let working = text ?? '';
  if (working.length > MAX_TEXT_CHARS) {
    working = working.slice(0, MAX_TEXT_CHARS);
    warnings.push(`Text truncated to ${MAX_TEXT_CHARS.toLocaleString()} characters for extraction.`);
  }

  if (opts?.kind === 'json') {
    const jsonResult = extractFromJson(working, opts.existing);
    if (jsonResult) return jsonResult;
    warnings.push('Input was labelled JSON but did not parse; treated as plain text.');
  }

  const lines = working.split('\n');
  const isConversation =
    opts?.kind === 'conversation' ||
    ((opts?.kind === undefined || opts.kind === 'text') && detectConversation(lines));

  const segments = isConversation
    ? segmentConversation(lines, warnings)
    : segmentDocument(lines);

  // Dedupe identical segments, drop fragments when real segments exist.
  const seen = new Set<string>();
  const unique = segments.filter((segment) => {
    const key = segment.text.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const substantive = unique.filter((segment) => segment.text.trim().length >= 12);
  const kept = substantive.length > 0 ? substantive : unique;

  let candidates = kept.map((segment) => buildCandidate(segment, opts?.existing));
  candidates = capCandidates(candidates, warnings);

  const kind: IngestKind = isConversation
    ? 'conversation'
    : (opts?.kind ?? 'text');

  if (candidates.length === 0) {
    warnings.push('No extractable text was found.');
    return {
      kind,
      extractionStatus: 'preserved-only',
      extractedText: working.trim(),
      candidates,
      warnings,
    };
  }

  return {
    kind,
    extractionStatus: 'extracted',
    extractedText: working.trim(),
    candidates,
    warnings,
  };
}

/* ------------------------------------------------------------------ */
/* JSON                                                                */
/* ------------------------------------------------------------------ */

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function stringField(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

const RECORD_TYPE_ALIASES: Record<string, RecordType> = {
  idea: 'idea',
  project: 'project',
  technology: 'technology',
  experiment: 'experiment',
  decision: 'decision',
  research: 'research',
  document: 'document',
  discovery: 'research',
  question: 'research',
  thought: 'idea',
  note: 'document',
};

function extractFromJson(
  text: string,
  existing: ExistingRecordRef[] | undefined,
): IngestResult | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }

  const warnings: string[] = [];

  // IMSA-backup-like shapes: { thoughts|records|items|nodes: [...] } or a
  // bare array of record-like objects.
  const root = asRecord(parsed);
  let records: unknown[] | null = null;
  let linksCount = 0;
  if (Array.isArray(parsed)) {
    records = parsed;
  } else if (root) {
    for (const key of ['thoughts', 'records', 'items', 'nodes', 'entries']) {
      if (Array.isArray(root[key])) {
        records = root[key] as unknown[];
        break;
      }
    }
    if (Array.isArray(root.links)) linksCount = root.links.length;
  }

  const recordLike = (records ?? []).filter((entry) => {
    const record = asRecord(entry);
    return record !== null && stringField(record, ['title', 'name']) !== '';
  });

  if (records && recordLike.length > 0 && recordLike.length >= records.length / 2) {
    const entries: string[] = [];
    const textBlocks: string[] = [];
    const candidates: ExtractedCandidate[] = [];

    for (const entry of recordLike) {
      const record = asRecord(entry) as Record<string, unknown>;
      const title = stringField(record, ['title', 'name']);
      const body =
        stringField(record, ['body', 'content', 'description', 'text', 'notes']) || title;
      const kindValue = stringField(record, ['kind', 'type', 'recordType']).toLowerCase();
      const tagsValue = record.tags;
      const tags = Array.isArray(tagsValue)
        ? tagsValue.filter((tag): tag is string => typeof tag === 'string')
        : undefined;
      entries.push(title);
      textBlocks.push(`${title}\n${body}`);
      candidates.push(
        buildCandidate({ text: body, heading: title }, existing, {
          title,
          body,
          ...(RECORD_TYPE_ALIASES[kindValue]
            ? { recordType: RECORD_TYPE_ALIASES[kindValue] }
            : {}),
          ...(tags && tags.length > 0 ? { tags: tags.slice(0, 8) } : {}),
          confidence: 0.9,
        }),
      );
    }

    if (linksCount > 0) {
      warnings.push(
        `Backup contains ${linksCount} link${linksCount === 1 ? '' : 's'}; links are summarised here, not imported as candidates.`,
      );
    }
    if (recordLike.length < records.length) {
      warnings.push(
        `${records.length - recordLike.length} entr${records.length - recordLike.length === 1 ? 'y' : 'ies'} had no title and were skipped.`,
      );
    }

    return {
      kind: 'json',
      extractionStatus: 'extracted',
      extractedText: textBlocks.join('\n\n'),
      candidates: capCandidates(candidates, warnings),
      warnings,
      entries,
    };
  }

  // Generic JSON: collect meaningful string values with their keys.
  const lines: string[] = [];
  const entries: string[] = [];
  if (root) entries.push(...Object.keys(root));
  else if (Array.isArray(parsed)) entries.push(`${parsed.length} array items`);

  const collect = (value: unknown, key: string, depth: number): void => {
    if (lines.length >= 500 || depth > 12) return;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      const skipKey = /^(id|uuid|createdat|updatedat|url|href|src)$/i.test(key);
      const looksLikeId =
        /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(trimmed) ||
        /^\d{4}-\d{2}-\d{2}T/.test(trimmed) ||
        /^https?:\/\/\S+$/.test(trimmed);
      if (!skipKey && !looksLikeId && trimmed.length >= 3) {
        lines.push(key && !/^\d+$/.test(key) ? `${key}: ${trimmed}` : trimmed);
      }
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, index) => collect(item, String(index), depth + 1));
      return;
    }
    const record = asRecord(value);
    if (record) {
      for (const [childKey, childValue] of Object.entries(record)) {
        collect(childValue, childKey, depth + 1);
      }
    }
  };
  collect(parsed, '', 0);

  if (lines.length === 0) {
    return {
      kind: 'json',
      extractionStatus: 'preserved-only',
      extractedText: '',
      candidates: [],
      warnings: ['JSON parsed but contained no meaningful text values.'],
      entries,
    };
  }

  const inner = extractFromText(lines.join('\n\n'), { existing, kind: 'text' });
  return {
    kind: 'json',
    extractionStatus: 'extracted',
    extractedText: lines.join('\n'),
    candidates: inner.candidates,
    warnings: [...warnings, ...inner.warnings],
    entries,
  };
}

/* ------------------------------------------------------------------ */
/* ZIP reader (stored + deflate-raw, traversal-safe, capped)           */
/* ------------------------------------------------------------------ */

async function inflateBytes(
  data: Uint8Array,
  format: 'deflate' | 'deflate-raw',
  maxBytes: number,
): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream is not available in this environment.');
  }
  const stream = new DecompressionStream(format);
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();

  let writeError: unknown = null;
  const writing = (async () => {
    try {
      await writer.write(new Uint8Array(data));
      await writer.close();
    } catch (error) {
      writeError = error;
    }
  })();

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new Error(`Decompressed data exceeds the ${maxBytes}-byte safety cap.`);
        }
        chunks.push(value);
      }
    }
  } finally {
    await writing;
  }
  if (writeError && total === 0) {
    throw writeError instanceof Error ? writeError : new Error('Inflate failed.');
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function isSafeZipName(name: string): boolean {
  if (!name || name.includes('\0')) return false;
  const normalized = name.replace(/\\/g, '/');
  if (normalized.startsWith('/')) return false;
  if (/^[a-zA-Z]:/.test(normalized)) return false;
  return !normalized.split('/').some((segment) => segment === '..');
}

/**
 * Minimal ZIP reader. Supports stored (0) and deflate (8) entries.
 * Directory entries and traversal-unsafe names (`../`, absolute paths,
 * drive letters) are filtered out. Throws on corrupt archives,
 * unsupported features (ZIP64, encryption, other codecs) and when the
 * entry/size safety caps are exceeded. Never executes entry content.
 */
export async function readZipEntries(
  data: ArrayBuffer,
): Promise<Array<{ name: string; data: Uint8Array }>> {
  const bytes = new Uint8Array(data);
  const view = new DataView(data);
  if (bytes.byteLength < 22) throw new Error('Not a ZIP file (too small).');

  // Locate the End Of Central Directory record (scan from the end,
  // allowing for a trailing archive comment).
  let eocd = -1;
  const scanStart = Math.max(0, bytes.byteLength - (22 + 65_535));
  for (let i = bytes.byteLength - 22; i >= scanStart; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) throw new Error('Not a ZIP file (no end-of-central-directory).');

  const totalEntries = view.getUint16(eocd + 10, true);
  const centralSize = view.getUint32(eocd + 12, true);
  const centralOffset = view.getUint32(eocd + 16, true);
  if (totalEntries === 0xffff || centralOffset === 0xffffffff) {
    throw new Error('ZIP64 archives are not supported.');
  }
  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(
      `ZIP contains ${totalEntries} entries, over the ${MAX_ZIP_ENTRIES}-entry safety cap.`,
    );
  }
  if (centralOffset + centralSize > bytes.byteLength) {
    throw new Error('Corrupt ZIP file (central directory out of bounds).');
  }

  const decoder = new TextDecoder('utf-8');
  const entries: Array<{ name: string; data: Uint8Array }> = [];
  let totalUncompressed = 0;
  let offset = centralOffset;

  for (let index = 0; index < totalEntries; index += 1) {
    if (offset + 46 > bytes.byteLength || view.getUint32(offset, true) !== 0x02014b50) {
      throw new Error('Corrupt ZIP file (bad central directory entry).');
    }
    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const uncompressedSize = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    offset += 46 + nameLength + extraLength + commentLength;

    if (name.endsWith('/') || name.endsWith('\\')) continue; // directory
    if (!isSafeZipName(name)) continue; // traversal / absolute — filtered
    if (flags & 0x1) throw new Error(`ZIP entry "${name}" is encrypted; not supported.`);
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new Error('ZIP64 archives are not supported.');
    }
    if (uncompressedSize > MAX_ZIP_ENTRY_BYTES) {
      throw new Error(
        `ZIP entry "${name}" is ${uncompressedSize} bytes uncompressed, over the per-entry safety cap.`,
      );
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_ZIP_TOTAL_BYTES) {
      throw new Error('ZIP uncompressed size exceeds the total safety cap.');
    }

    // Local header: name/extra lengths may differ from the central copy.
    if (localOffset + 30 > bytes.byteLength || view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error(`Corrupt ZIP file (bad local header for "${name}").`);
    }
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.byteLength) {
      throw new Error(`Corrupt ZIP file (entry "${name}" out of bounds).`);
    }
    const compressed = bytes.subarray(dataStart, dataEnd);

    let entryData: Uint8Array;
    if (method === 0) {
      entryData = new Uint8Array(compressed);
    } else if (method === 8) {
      entryData = await inflateBytes(compressed, 'deflate-raw', MAX_ZIP_ENTRY_BYTES);
    } else {
      throw new Error(`ZIP entry "${name}" uses unsupported compression method ${method}.`);
    }
    if (uncompressedSize > 0 && entryData.byteLength !== uncompressedSize) {
      throw new Error(`Corrupt ZIP file (entry "${name}" size mismatch).`);
    }
    entries.push({ name: name.replace(/\\/g, '/'), data: entryData });
  }

  return entries;
}

/* ------------------------------------------------------------------ */
/* PDF basic text extraction                                           */
/* ------------------------------------------------------------------ */

function decodeLatin1(bytes: Uint8Array): string {
  let out = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return out;
}

function decodePdfHex(hex: string): string {
  const clean = hex.replace(/\s+/g, '');
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  const bytes = new Uint8Array(padded.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(padded.slice(i * 2, i * 2 + 2), 16);
  }
  const isUtf16Be =
    (bytes[0] === 0xfe && bytes[1] === 0xff) ||
    (bytes.length >= 4 && bytes[0] === 0 && bytes[2] === 0);
  if (isUtf16Be) {
    let out = '';
    for (let i = bytes[0] === 0xfe ? 2 : 0; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode(((bytes[i] as number) << 8) | (bytes[i + 1] as number));
    }
    return out;
  }
  return decodeLatin1(bytes);
}

/** Parse a literal PDF string starting at `start` (the opening paren). */
function parsePdfLiteral(content: string, start: number): { value: string; end: number } {
  let depth = 1;
  let i = start + 1;
  let value = '';
  while (i < content.length && depth > 0) {
    const char = content[i] as string;
    if (char === '\\') {
      const next = content[i + 1] ?? '';
      const escapes: Record<string, string> = {
        n: '\n', r: '\r', t: '\t', b: '\b', f: '\f',
        '(': '(', ')': ')', '\\': '\\',
      };
      if (next in escapes) {
        value += escapes[next];
        i += 2;
      } else if (/[0-7]/.test(next)) {
        let octal = next;
        let j = i + 2;
        while (octal.length < 3 && j < content.length && /[0-7]/.test(content[j] as string)) {
          octal += content[j];
          j += 1;
        }
        value += String.fromCharCode(parseInt(octal, 8));
        i = j;
      } else if (next === '\n' || next === '\r') {
        i += next === '\r' && content[i + 2] === '\n' ? 3 : 2;
      } else {
        value += next;
        i += 2;
      }
    } else if (char === '(') {
      depth += 1;
      value += char;
      i += 1;
    } else if (char === ')') {
      depth -= 1;
      if (depth > 0) value += char;
      i += 1;
    } else {
      value += char;
      i += 1;
    }
  }
  return { value, end: i };
}

type PdfOperand =
  | { type: 'string'; value: string }
  | { type: 'array'; parts: Array<string | number> }
  | { type: 'other' };

function parsePdfContentStream(content: string): string {
  let out = '';
  const operands: PdfOperand[] = [];
  let i = 0;

  const lastString = (): string => {
    for (let j = operands.length - 1; j >= 0; j -= 1) {
      const operand = operands[j];
      if (operand?.type === 'string') return operand.value;
    }
    return '';
  };

  while (i < content.length) {
    const char = content[i] as string;
    if (char === '%') {
      const newline = content.indexOf('\n', i);
      i = newline === -1 ? content.length : newline + 1;
      continue;
    }
    if (/\s/.test(char)) {
      i += 1;
      continue;
    }
    if (char === '(') {
      const { value, end } = parsePdfLiteral(content, i);
      operands.push({ type: 'string', value });
      i = end;
      continue;
    }
    if (char === '<' && content[i + 1] !== '<') {
      const close = content.indexOf('>', i);
      if (close === -1) break;
      operands.push({ type: 'string', value: decodePdfHex(content.slice(i + 1, close)) });
      i = close + 1;
      continue;
    }
    if (char === '[') {
      const parts: Array<string | number> = [];
      i += 1;
      while (i < content.length && content[i] !== ']') {
        const inner = content[i] as string;
        if (inner === '(') {
          const { value, end } = parsePdfLiteral(content, i);
          parts.push(value);
          i = end;
        } else if (inner === '<' && content[i + 1] !== '<') {
          const close = content.indexOf('>', i);
          if (close === -1) break;
          parts.push(decodePdfHex(content.slice(i + 1, close)));
          i = close + 1;
        } else if (/[-0-9.]/.test(inner)) {
          const numberMatch = /^-?\d+(?:\.\d+)?/.exec(content.slice(i));
          if (numberMatch) {
            parts.push(parseFloat(numberMatch[0]));
            i += numberMatch[0].length;
          } else {
            i += 1;
          }
        } else {
          i += 1;
        }
      }
      i += 1; // consume ']'
      operands.push({ type: 'array', parts });
      continue;
    }
    if (char === '/' || char === '<' || char === '>') {
      // Name or dictionary delimiters: skip the token.
      const token = /^[^\s[\]()<>/%]+/.exec(content.slice(i + 1));
      i += 1 + (token ? token[0].length : 0);
      operands.push({ type: 'other' });
      continue;
    }
    const word = /^[^\s[\]()<>/%]+/.exec(content.slice(i))?.[0];
    if (!word) {
      i += 1;
      continue;
    }
    i += word.length;
    if (/^-?\d+(?:\.\d+)?$/.test(word)) {
      operands.push({ type: 'other' });
      continue;
    }
    // Operator: act on the operands gathered so far, then clear them.
    switch (word) {
      case 'Tj':
        out += lastString();
        break;
      case "'":
      case '"':
        out += `\n${lastString()}`;
        break;
      case 'TJ': {
        const array = [...operands].reverse().find((operand) => operand.type === 'array');
        if (array?.type === 'array') {
          for (const part of array.parts) {
            if (typeof part === 'string') out += part;
            else if (part < -250) out += ' ';
          }
        }
        break;
      }
      case 'Td':
      case 'TD':
      case 'T*':
      case 'ET':
        out += '\n';
        break;
      default:
        break;
    }
    operands.length = 0;
  }
  return out;
}

async function extractPdfText(
  data: ArrayBuffer,
): Promise<{ text: string; warnings: string[] }> {
  const bytes = new Uint8Array(data);
  const latin = decodeLatin1(bytes);
  const warnings: string[] = [];
  const streamTexts: string[] = [];
  let failedStreams = 0;

  const streamPattern = /stream(\r\n|\r|\n)/g;
  let match: RegExpExecArray | null;
  let streamCount = 0;
  while ((match = streamPattern.exec(latin)) !== null && streamCount < 200) {
    streamCount += 1;
    const dataStart = match.index + match[0].length;
    const dataEnd = latin.indexOf('endstream', dataStart);
    if (dataEnd === -1) break;
    const dictionary = latin.slice(Math.max(0, match.index - 1024), match.index);
    let streamBytes = bytes.subarray(dataStart, dataEnd);
    // Trim the EOL that precedes `endstream`.
    if (streamBytes.length >= 2 && streamBytes[streamBytes.length - 2] === 0x0d && streamBytes[streamBytes.length - 1] === 0x0a) {
      streamBytes = streamBytes.subarray(0, streamBytes.length - 2);
    } else if (streamBytes.length >= 1 && (streamBytes[streamBytes.length - 1] === 0x0a || streamBytes[streamBytes.length - 1] === 0x0d)) {
      streamBytes = streamBytes.subarray(0, streamBytes.length - 1);
    }

    let content: string | null = null;
    if (/\/FlateDecode\b/.test(dictionary)) {
      try {
        content = decodeLatin1(await inflateBytes(streamBytes, 'deflate', MAX_ZIP_ENTRY_BYTES));
      } catch {
        try {
          content = decodeLatin1(await inflateBytes(streamBytes, 'deflate-raw', MAX_ZIP_ENTRY_BYTES));
        } catch {
          failedStreams += 1;
        }
      }
    } else if (!/\/(?:DCTDecode|JPXDecode|CCITTFaxDecode|JBIG2Decode)\b/.test(dictionary)) {
      content = decodeLatin1(streamBytes);
    }

    if (content && /\b(?:Tj|TJ)\b|'\s|"\s/.test(content)) {
      const text = parsePdfContentStream(content).trim();
      if (text) streamTexts.push(text);
    }
    streamPattern.lastIndex = dataEnd + 'endstream'.length;
  }

  if (failedStreams > 0) {
    warnings.push(`${failedStreams} compressed PDF stream(s) could not be decoded.`);
  }

  let text = streamTexts
    .join('\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line, index, lines) => line !== '' || (index > 0 && lines[index - 1] !== ''))
    .join('\n')
    .trim();

  if (!text) {
    // Fall back to the document title metadata, clearly labelled.
    const titleMatch = /\/Title\s*(\((?:\\.|[^()\\])*\)|<[0-9a-fA-F\s]+>)/.exec(latin);
    if (titleMatch?.[1]) {
      const raw = titleMatch[1];
      const title = raw.startsWith('(')
        ? parsePdfLiteral(raw, 0).value.trim()
        : decodePdfHex(raw.slice(1, -1)).trim();
      if (title) {
        text = title;
        warnings.push('Only the PDF title metadata could be read; body text was not extracted.');
      }
    }
  }

  return { text, warnings };
}

/* ------------------------------------------------------------------ */
/* DOCX                                                                */
/* ------------------------------------------------------------------ */

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&');
}

function docxXmlToText(xml: string): string {
  const prepared = xml
    .replace(/<w:tab[^>]*\/>/g, '<w:t> </w:t>')
    .replace(/<w:br[^>]*\/>/g, '<w:t>\n</w:t>');
  let out = '';
  const tokenPattern = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<\/w:p>/g;
  let match: RegExpExecArray | null;
  while ((match = tokenPattern.exec(prepared)) !== null) {
    if (match[0] === '</w:p>') out += '\n\n';
    else if (match[1] !== undefined) out += decodeXmlEntities(match[1]);
  }
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

/* ------------------------------------------------------------------ */
/* ingestFile                                                          */
/* ------------------------------------------------------------------ */

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
}

function detectKind(name: string, type: string | undefined): IngestKind {
  const ext = extensionOf(name);
  const mime = (type ?? '').toLowerCase();
  if (['md', 'markdown', 'mdx'].includes(ext) || mime === 'text/markdown') return 'markdown';
  if (ext === 'json' || mime === 'application/json') return 'json';
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf';
  if (
    ext === 'docx' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx';
  }
  if (ext === 'zip' || mime === 'application/zip' || mime === 'application/x-zip-compressed') {
    return 'zip';
  }
  if (
    ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp', 'tiff'].includes(ext) ||
    mime.startsWith('image/')
  ) {
    return 'image';
  }
  if (
    ['txt', 'text', 'log', 'csv', 'tsv'].includes(ext) ||
    mime.startsWith('text/')
  ) {
    return 'text';
  }
  return 'unknown';
}

function preservedOnlyResult(
  kind: IngestKind,
  fileName: string,
  size: number,
  reason: string,
  existing: ExistingRecordRef[] | undefined,
  extraWarnings: string[] = [],
  entries?: string[],
): IngestResult {
  const title = fileName;
  const body = `${reason} File: ${fileName} (${formatBytes(size)}).`;
  const ext = extensionOf(fileName);
  const tags = [kind === 'image' ? 'image' : 'document', ...(ext ? [ext] : [])];
  const { duplicateOfId, suggestedRelatedIds } = matchExisting(title, body, tags, existing);
  return {
    kind,
    extractionStatus: 'preserved-only',
    extractedText: '',
    candidates: [
      {
        title,
        body,
        recordType: 'document',
        category: kind === 'image' ? 'Media' : 'Documents',
        tags,
        confidence: 0.5,
        ...(duplicateOfId ? { duplicateOfId } : {}),
        suggestedRelatedIds,
        signal: 'note',
      },
    ],
    warnings: [reason, ...extraWarnings],
    ...(entries ? { entries } : {}),
  };
}

export async function ingestFile(
  file: {
    name: string;
    type?: string;
    size: number;
    arrayBuffer(): Promise<ArrayBuffer>;
    text(): Promise<string>;
  },
  existing?: ExistingRecordRef[],
): Promise<IngestResult> {
  if (file.size > MAX_INGEST_FILE_BYTES) {
    throw new Error(
      `File "${file.name}" is ${formatBytes(file.size)}, over the ${formatBytes(MAX_INGEST_FILE_BYTES)} ingest limit.`,
    );
  }

  const kind = detectKind(file.name, file.type);
  const ext = extensionOf(file.name);

  switch (kind) {
    case 'text':
    case 'markdown': {
      const text = await file.text();
      if (ext === 'csv' || ext === 'tsv') {
        const delimiter = ext === 'tsv' ? '\t' : ',';
        const header = (text.split('\n')[0] ?? '')
          .split(delimiter)
          .map((cell) => cell.trim().replace(/^"|"$/g, ''))
          .filter(Boolean);
        const result = preservedOnlyResult(
          'text',
          file.name,
          file.size,
          'Spreadsheet text preserved as-is; rows were not turned into individual records.',
          existing,
          [],
          header,
        );
        return { ...result, extractionStatus: 'partial', extractedText: text.slice(0, MAX_TEXT_CHARS) };
      }
      return extractFromText(text, { sourceName: file.name, existing, kind });
    }

    case 'json': {
      const text = await file.text();
      const result = extractFromJson(text, existing);
      if (result) return result;
      const fallback = extractFromText(text, { sourceName: file.name, existing, kind: 'text' });
      return {
        ...fallback,
        kind: 'json',
        extractionStatus: 'partial',
        warnings: ['File did not parse as JSON; treated as plain text.', ...fallback.warnings],
      };
    }

    case 'image':
      return preservedOnlyResult(
        'image',
        file.name,
        file.size,
        'Image preserved as-is. No OCR was performed, so no text was extracted from it.',
        existing,
      );

    case 'pdf': {
      const data = await file.arrayBuffer();
      if (data.byteLength > MAX_INGEST_FILE_BYTES) {
        throw new Error(`File "${file.name}" exceeds the ingest size limit.`);
      }
      const { text, warnings } = await extractPdfText(data);
      if (text.trim().length < 20) {
        return preservedOnlyResult(
          'pdf',
          file.name,
          file.size,
          'PDF preserved as-is. No embedded text could be extracted (it may be scanned images); no OCR was performed.',
          existing,
          warnings,
        );
      }
      const inner = extractFromText(text, { sourceName: file.name, existing, kind: 'pdf' });
      return {
        ...inner,
        kind: 'pdf',
        extractionStatus: 'partial',
        warnings: [
          'Basic PDF text extraction: layout, columns, tables and scanned pages may be missing or out of order.',
          ...warnings,
          ...inner.warnings,
        ],
      };
    }

    case 'docx': {
      const data = await file.arrayBuffer();
      if (data.byteLength > MAX_INGEST_FILE_BYTES) {
        throw new Error(`File "${file.name}" exceeds the ingest size limit.`);
      }
      let zipEntries: Array<{ name: string; data: Uint8Array }>;
      try {
        zipEntries = await readZipEntries(data);
      } catch (error) {
        return preservedOnlyResult(
          'docx',
          file.name,
          file.size,
          `DOCX preserved as-is; it could not be opened (${error instanceof Error ? error.message : 'unknown error'}).`,
          existing,
        );
      }
      const entryNames = zipEntries.map((entry) => entry.name);
      const documentEntry = zipEntries.find((entry) => entry.name === 'word/document.xml');
      if (!documentEntry) {
        return preservedOnlyResult(
          'docx',
          file.name,
          file.size,
          'DOCX preserved as-is; word/document.xml was not found inside it.',
          existing,
          [],
          entryNames,
        );
      }
      const xml = new TextDecoder('utf-8').decode(documentEntry.data);
      const text = docxXmlToText(xml);
      if (!text) {
        return preservedOnlyResult(
          'docx',
          file.name,
          file.size,
          'DOCX preserved as-is; its document contained no readable text.',
          existing,
          [],
          entryNames,
        );
      }
      const inner = extractFromText(text, { sourceName: file.name, existing, kind: 'docx' });
      return { ...inner, kind: 'docx', entries: entryNames };
    }

    case 'zip': {
      const data = await file.arrayBuffer();
      if (data.byteLength > MAX_INGEST_FILE_BYTES) {
        throw new Error(`File "${file.name}" exceeds the ingest size limit.`);
      }
      let zipEntries: Array<{ name: string; data: Uint8Array }>;
      try {
        zipEntries = await readZipEntries(data);
      } catch (error) {
        return preservedOnlyResult(
          'zip',
          file.name,
          file.size,
          `ZIP preserved as-is; it could not be opened (${error instanceof Error ? error.message : 'unknown error'}).`,
          existing,
        );
      }

      const entryNames = zipEntries.map((entry) => entry.name);
      const warnings: string[] = [];
      const candidates: ExtractedCandidate[] = [];
      const textBlocks: string[] = [];
      let skipped = 0;
      let textEntryCount = 0;
      const decoder = new TextDecoder('utf-8');

      for (const entry of zipEntries) {
        const entryExt = extensionOf(entry.name);
        const isTextEntry = ['txt', 'md', 'markdown', 'json', 'csv', 'log'].includes(entryExt);
        if (!isTextEntry) {
          skipped += 1;
          continue;
        }
        if (textEntryCount >= MAX_ZIP_TEXT_ENTRIES) {
          skipped += 1;
          continue;
        }
        textEntryCount += 1;
        const entryText = decoder.decode(entry.data);
        textBlocks.push(`--- ${entry.name} ---\n${entryText.slice(0, 100_000)}`);
        if (entryExt === 'json') {
          const jsonResult = extractFromJson(entryText, existing);
          if (jsonResult) {
            candidates.push(...jsonResult.candidates);
            warnings.push(...jsonResult.warnings.map((warning) => `${entry.name}: ${warning}`));
            continue;
          }
        }
        const inner = extractFromText(entryText, {
          sourceName: entry.name,
          existing,
          kind: entryExt === 'md' || entryExt === 'markdown' ? 'markdown' : 'text',
        });
        candidates.push(...inner.candidates);
      }

      if (skipped > 0) {
        warnings.push(
          `${skipped} ZIP entr${skipped === 1 ? 'y was' : 'ies were'} not text-extracted ` +
            '(binary, nested archives/documents, or over the text-entry cap). Nothing was executed.',
        );
      }

      if (textEntryCount === 0) {
        return preservedOnlyResult(
          'zip',
          file.name,
          file.size,
          'ZIP preserved as-is; it contained no text, Markdown or JSON entries to extract.',
          existing,
          warnings,
          entryNames,
        );
      }

      return {
        kind: 'zip',
        extractionStatus: skipped > 0 ? 'partial' : 'extracted',
        extractedText: textBlocks.join('\n\n').slice(0, MAX_TEXT_CHARS),
        candidates: capCandidates(candidates, warnings),
        warnings,
        entries: entryNames,
      };
    }

    default:
      return preservedOnlyResult(
        'unknown',
        file.name,
        file.size,
        'Unsupported file type preserved as-is; no text was extracted.',
        existing,
      );
  }
}
