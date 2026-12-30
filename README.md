# IMSA — Iron Memory Spatial Agent

**Remember Everything. Connect Anything. Invent Beyond.**

IMSA is a local-first innovation headquarters: a permanent vault for ideas, a
project archive, a knowledge-ingestion engine, a brainstorming laboratory, a
retrieval intelligence that never invents memory, an execution tracker, and a
spatial 3D universe where every record is a node and every line is a real
stored relationship.

![Stack](https://img.shields.io/badge/React-TypeScript-8ab4ff) ![Three.js](https://img.shields.io/badge/Three.js-WebGL-f2c879) ![Tailwind](https://img.shields.io/badge/Tailwind-CSS-9fe8c1)

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
```

Production:

```bash
npm run build      # typechecks, then builds to dist/
npm run preview    # serve the production build locally
```

The packaged ZIP also contains a prebuilt `dist/` — serve that folder with any
static file server (for example `npx serve dist`) and open it in a browser.
Opening `dist/index.html` via `file://` is not supported by the module loader.

Quality gates:

```bash
npm test           # Vitest unit tests
npm run lint       # ESLint
npm run typecheck  # tsc --noEmit
```

## The nine sections

1. **Overview** — headquarters stats, lifecycle distribution, next actions,
   recently tended records.
2. **Innovation Vault** — every idea, technology, experiment, decision,
   research note and document. Original descriptions are preserved separately
   from edits; every edit keeps a version snapshot and history entry.
3. **Project Archive** — objective, problem, languages, frameworks, hardware,
   dependencies, architecture, specifications, source links, attachments,
   outcome, what worked/failed, lessons, future improvements and reusable
   components. Example chips (IVRA, Gesture Mouse, Wild Escape, Jensen Hover)
   only start blank entries for you to fill — IMSA never fabricates records.
4. **Brainstorming Laboratory** — pan/zoom canvas, movable/branching cards,
   visual connections, cluster labels, saved sessions with notes, convert
   cards or whole sessions into permanent ideas, plus the Idea Collision
   Engine (original concepts, reason, feasibility, challenges, suggested
   experiments — always labelled *generated hypothesis, not verified*).
5. **IMSA Intelligence** — deterministic structured/full-text retrieval over
   your stored records: what you built, completed projects, technologies used,
   recurring problems, unfinished work, shared components, improvement
   candidates, combinations, unexplored ideas. Answers link to supporting
   records and say so plainly when evidence is missing. Fully offline; the
   retrieval layer is isolated so embeddings/optional AI can be added later.
6. **Execution Tracker** — kanban across
   `CAPTURED → EXPLORING → VALIDATED → BUILDING → TESTING → COMPLETED`
   plus `PAUSED`/`ABANDONED`, drag-and-drop plus accessible status menus,
   tasks, milestones, next-action tracking, progress, history/experiment log
   and a project timeline. **Completed always requires your explicit
   confirmation** — IMSA never marks work done on its own.
7. **Spatial Universe** — the V1 Three.js universe, upgraded: distinct
   shape + colour per record type (idea icosahedron, project cube, technology
   octahedron, experiment tetrahedron, decision cone, research sphere,
   document torus, discovery dodecahedron, question ring), orbit/pan/zoom,
   select, double-click fly-to, connect mode with relationship labels,
   filter by type/status/category/search, keyword constellations with halos,
   and a list fallback when WebGL is unavailable. Lines are stored
   relationships only — never decorative.
8. **Knowledge Imports** — paste conversations/transcripts or import TXT,
   Markdown, JSON, images/screenshots, PDF, DOCX and ZIP project archives.
   Originals are preserved separately from extracted records; deterministic
   local extraction classifies ideas, projects, technologies, decisions,
   problems, solutions, experiments and outcomes, flags likely duplicates,
   suggests relationships, and queues everything for your approval before it
   becomes permanent. Provenance links every approved record back to its
   source. Imported code/ZIP contents are **never executed**.
9. **Settings and Backups** — portable JSON backup export/restore (records,
   relationships, preserved sources, import queue, brainstorm sessions,
   tasks, milestones, data-URL attachments), trash with restore/permanent
   delete, sample-universe restore, clear-all with confirmation.

Global search and quick capture are available everywhere
(keyboard: `/` search, `N` quick capture, `C` laboratory, `Esc` close).

## Data, migration and persistence

- **Local-first, offline-capable.** State lives in IndexedDB
  (`imsa-v2`/`kv`) with a localStorage fallback. No account, no Supabase and
  no AI API are required.
- **V1 migration is lossless.** A V1 universe in localStorage
  (`imsa.universe.v1`) migrates automatically: IDs, bodies (kept as the
  preserved original description), tags, intensity, dates, kinds and links
  are carried over. The V1 copy is left untouched as a rollback.
- **Validation + corruption recovery.** State is validated on load and save;
  broken records/links are dropped rather than crashing, unconfirmed
  "completed" records are downgraded, and corrupt payloads are quarantined
  under `imsa.v2.corrupt.<timestamp>` with a visible recovery message.
- **Safe deletion.** Deletes go to trash first; restore or delete forever
  from Settings and Backups.
- **Idea → project conversion** preserves identity, original description and
  full history.

## Import format limits (honest)

Extraction is deterministic and local — no OCR, no ML, no network:

- **TXT / Markdown / pasted conversations** — full text extraction and
  classification. Conversations with speaker turns are segmented by turn;
  text without turns falls back to document segmentation.
- **JSON** — record-like arrays/objects are mapped to candidates; IMSA
  backups restore exactly via Settings and Backups instead.
- **Images/screenshots** — preserved as source/attachment (data URL up to
  3 MB). No OCR is performed or claimed.
- **PDF** — best-effort extraction of embedded text (FlateDecode streams,
  `Tj`/`TJ` operators). Scanned/image PDFs and exotic encodings will be
  labelled `partial` or `preserved-only` rather than pretending.
- **DOCX** — text is read from `word/document.xml` inside the ZIP container
  (stored + deflate entries). Formatting, images and tracked changes are not
  reconstructed.
- **ZIP** — entries are listed and text-like entries extracted within size
  and entry-count caps, with path-traversal protection. Nothing is executed.
- Files over 25 MB are rejected with a clear message.

## Optional Supabase sync (designed, not live)

`supabase/schema.sql` contains a normalized, owner-scoped Row Level Security
schema (records, relationships, versions, sources, attachments, import
candidates, brainstorm sessions/cards/connections, tasks, milestones) ready
to run in a fresh Supabase project. It is **not** connected to the app: no
credentials ship with IMSA, and the app works fully without it. Never put a
service-role key in a browser bundle — anon key + RLS only.

## Architecture

- `src/lib/v2.ts` — domain model, validation, migration, lifecycle guard,
  search, intelligence retrieval, backup export/import, collision details.
- `src/lib/persistence.ts` — IndexedDB/localStorage load/save, V1 migration,
  corruption quarantine.
- `src/lib/ingest.ts` — deterministic extraction, duplicate/related
  detection, TXT/MD/JSON/conversation/image/PDF/DOCX/ZIP handling.
- `src/lib/adapter.ts` — record → spatial node mapping (shape/colour).
- `src/lib/keywords.ts`, `layout.ts`, `collision.ts` — V1 clustering,
  deterministic layout and collision engine, preserved.
- `src/three/UniverseScene.ts` — all Three.js rendering, isolated from React
  state behind a small API; shared per-type geometries, proper disposal,
  pixel-ratio caps for ordinary laptops.
- `src/components/Sections.tsx` — the nine sections, record form/detail,
  quick capture.
- `src/App.tsx` — shell: navigation, global search/capture, spatial section,
  completion-confirmation modal, toasts.
- `ARCHITECTURE.md` — implementation and migration plan.
- `supabase/schema.sql` — optional future sync schema.

## Tested / not tested

Tested for V2.0.0: 59 unit tests (migration, validation, lifecycle guard,
backup round-trip, intelligence/no-evidence, search ranking, ingestion
extraction/dedup, PDF/DOCX/ZIP/image handling, clustering, collisions,
storage), ESLint, TypeScript typecheck, production build, and a 20-check
headless-Chrome E2E against the production build covering all nine sections,
quick capture, vault/project create, import approval, brainstorm conversion,
intelligence answers, kanban completion confirmation, spatial canvas +
filtering, IndexedDB persistence, mobile viewport and console errors.

Not tested: real-device touch/feel and GPU performance on your hardware,
live Supabase (schema only), and extraction quality on arbitrary real-world
PDF/DOCX/ZIP files beyond the synthetic fixtures in the test suite.

## V3 — Universe-first redesign (2026-12-29)

Figma design: https://www.figma.com/design/JzgYGVnLV7HhGJupm7tL9f
(design system, Universe, Memories, Assistant, Dashboard, mobile frames;
tokens mirrored in `DESIGN.md`).

- **Landing is the Universe**: full-screen spatial memory field, minimal
  64px icon rail (bottom bar on mobile): Universe · Search · Memories ·
  Connections · Assistant · Dashboard · Settings.
- **Memories** folds in Vault, Projects, Tracker, Lab (brainstorming +
  collision) and Imports as sub-views. Dashboard is a quiet secondary
  summary. Trash/backup remain in Settings. No V2 feature was removed;
  IndexedDB persistence, V1 migration, version history and provenance
  are unchanged.
- **Assistant** adds Google Gemini as a modular provider
  (`src/lib/ai/provider.ts`) beside the deterministic offline engine,
  which remains the source of truth and the fallback.

### Gemini setup (server-side only)

Gemini runs through the Vercel serverless function `api/gemini.ts`.
The API key is **never** in frontend code or the built bundle.

1. Deploy to Vercel (framework preset: Vite; `vercel.json` is included).
2. In Vercel → Project → Settings → Environment Variables, add
   `GEMINI_API_KEY` (from Google AI Studio). Optionally set
   `GEMINI_MODEL` (default `gemini-3.5-flash-lite`).
3. Redeploy. Without the key, the Assistant states Gemini is not
   configured and answers with offline intelligence — nothing is faked.

Local full-stack dev: `npx vercel dev` with `GEMINI_API_KEY` in
`.env.local` (never commit it). Plain `npm run dev` serves the app with
the offline engine only.

## V4 — your universe, from your projects (4.1.0)

Live: https://imsa-five.vercel.app · Figma: https://www.figma.com/design/JzgYGVnLV7HhGJupm7tL9f (V4 page)

- **Empty first launch.** No sample or personal projects are preloaded. A new
  profile starts with "Your universe begins here." Existing V1–V3 data migrates
  intact into a private workspace named **MUSA**; new workspaces start empty
  and are fully isolated (separate IndexedDB keys, scoped reads/writes).
- **Universal import + Import Centre (4.1.0).** Import works identically in
  BOTH modes — Offline Mode analyses locally, Gemini Mode analyses via the
  Gemini API; mode never gates importing. The permanent **Import Centre**
  nav section holds import (drag-drop/multi-file/Start Import), import
  history (date/mode/status/errors, delete, re-import, retry) and imported
  projects (open/update/reanalyse/delete). Duplicate management is by
  content hash + project existence: identical ACTIVE content prompts
  update-vs-separate; content whose project was deleted always re-imports
  fresh. File inputs reset after every selection. Originals are preserved as source
  documents; the pipeline persists every stage
  (uploaded → validated → extracted → analysing → structured → validated-data →
  memories-saved → relationships-saved → universe-updated → completed),
  supports cancellation, duplicate detection by SHA-256 content hash, cached
  analysis, revised-version diffs (only changed sections re-analysed, manual
  edits preserved, conflicts flagged), and pending/resume when Gemini is
  unavailable — an upload is never lost.
- **Gemini understanding, with consent.** `POST /api/analyse` (server-side,
  `GEMINI_API_KEY` only in the deployment environment, model configurable via
  `GEMINI_MODEL`, default `gemini-3.5-flash-lite`) returns strictly validated
  structured JSON: objectives, technologies, languages, hardware, components,
  concepts, requirements, constraints, milestones, decisions, dependencies,
  people/entities, relationships with evidence + confidence, and unclassified
  leftovers preserved. The import dialog discloses free-tier data use and
  consent is required in Gemini Mode; Offline Mode never leaves the browser.
  Gemini failure preserves the file for retry — never a silent offline switch.
- **Graph engine.** Independent of Gemini (`src/lib/v4/graph.ts`): stable node/
  edge IDs, central project node per cluster, evidence-based edges,
  cross-project shared-technology/concept/component edges (confidence ≥ 0.6,
  inspect/dismiss/remove), persisted per workspace and rebuilt from saved
  records — never regenerated by AI on open.
- **Token optimisation.** Browsing/search/rendering make zero Gemini calls.
  Analysis runs once per new document; duplicates and unchanged revisions
  reuse cache; Q&A retrieves only relevant records first. Settings shows
  request/token usage (from API `usageMetadata` when provided), import
  history and pending jobs. No exact remaining Google quota is claimed —
  the API does not expose one.
- **Database.** Local multi-workspace isolation is what runs today.
  `supabase/schema.sql` contains the full V4 Postgres schema (workspaces,
  members, projects, source_documents, memories, nodes, edges, import_jobs,
  processing_history, ai_usage) with Row Level Security ownership policies —
  designed and reviewed, **not run live** (no Supabase credentials available).

Run with Gemini locally: `npx vercel dev` with `GEMINI_API_KEY` in `.env.local`
(never commit it). Without it, everything works offline.
