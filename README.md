# IMSA — Iron Memory Spatial Agent

**Remember Everything. Connect Anything. Invent Beyond.**

[![CI](https://github.com/PrisamBistaaaTHEGREATTT/IMSA/actions/workflows/ci.yml/badge.svg)](https://github.com/PrisamBistaaaTHEGREATTT/IMSA/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Live demo](https://img.shields.io/badge/Live-imsa--five.vercel.app-blue)](https://imsa-five.vercel.app/)

IMSA is a local-first innovation workspace for capturing ideas, organizing projects, importing knowledge, exploring connections, and tracking execution. Its spatial universe represents stored records as nodes and their saved relationships as connections.

The application is designed to work offline. Its deterministic retrieval engine remains the source of truth, while Google Gemini can optionally provide assisted analysis through a server-side API.

> **Project status:** This README describes the V4 (4.1.0) feature set. Supabase synchronization is designed but is not currently connected to the application.

---

## Contents

- [Highlights](#highlights)
- [Technology stack](#technology-stack)
- [Getting started](#getting-started)
- [Available sections](#available-sections)
- [Knowledge import](#knowledge-import)
- [Offline and Gemini modes](#offline-and-gemini-modes)
- [Data, storage, and migration](#data-storage-and-migration)
- [Architecture](#architecture)
- [Testing and quality checks](#testing-and-quality-checks)
- [Deployment](#deployment)
- [Security and privacy](#security-and-privacy)
- [Known limitations](#known-limitations)
- [Roadmap and implementation status](#roadmap-and-implementation-status)
- [Contributing](#contributing)
- [License](#license)

---

## Highlights

- **Local-first by design:** Core functionality works without an account, cloud database, or AI API.
- **Spatial knowledge graph:** Explore projects, ideas, technologies, and other records in an interactive Three.js universe.
- **Universal project import:** Import supported documents and project archives in both Offline and Gemini modes.
- **Evidence-based retrieval:** Find information from saved records, with links to supporting material and clear indications when evidence is missing.
- **Project lifecycle tracking:** Manage work from initial capture through exploration, validation, building, testing, and completion.
- **Version history and provenance:** Preserve original descriptions, edits, source documents, and record history.
- **Optional Gemini assistance:** Use server-side Gemini analysis when configured and explicitly consented to.
- **Portable backups:** Export and restore application data using JSON backups.

---

## Technology stack

IMSA is built with:

| Technology | Role |
|---|---|
| React | Application interface |
| TypeScript | Application logic and type safety |
| Three.js | Interactive spatial universe |
| Tailwind CSS | Styling and interface layout |
| IndexedDB | Primary local persistence |
| localStorage | Persistence fallback and legacy migration |
| Vite | Development server and production build |
| Vitest | Unit testing |
| ESLint | Code-quality checks |
| Vercel Functions | Server-side Gemini API endpoint |
| Google Gemini | Optional AI-assisted analysis |
| Supabase | Future synchronization infrastructure; not currently connected |

---

## Getting started

### Prerequisites

Install a current Node.js release and npm before proceeding.

### 1. Install dependencies

```bash
npm install
```

### 2. Start the development server

```bash
npm run dev
```

Open the local URL printed by Vite. The default address is:

```text
http://localhost:5173
```

The standard Vite development command runs the application with the offline intelligence engine. For local development of the Gemini serverless endpoint, use the Vercel development command described in [Gemini configuration](#gemini-configuration).

### 3. Create a production build

```bash
npm run build
```

The production output is written to `dist/`.

### 4. Preview the production build

```bash
npm run preview
```

A packaged ZIP may also include a prebuilt `dist/` directory. Serve that directory using a static file server, for example:

```bash
npx serve dist
```

Do not open `dist/index.html` directly with a `file://` URL. The application's module loader requires a server.

---

## Available sections

The V4 interface is organized around the spatial universe. The navigation includes Universe, Search, Memories, Connections, Assistant, Dashboard, and Settings.

### 1. Universe

The main workspace is an interactive spatial field containing records and their stored relationships.

- Navigate the scene using orbit, pan, and zoom controls.
- Select nodes and move the camera to a node.
- Filter records by type, status, category, and search.
- Explore keyword-based constellations.
- Inspect stored relationships between records.
- Use a list fallback when WebGL is unavailable.

Node shapes and colours distinguish record types. Connections represent saved relationships; they are not decorative lines generated merely to fill the scene.

### 2. Memories

Memories brings together the main knowledge-management tools:

- **Innovation Vault:** Store ideas, technologies, experiments, decisions, research notes, and documents. Original descriptions are preserved separately from edits, with version snapshots and history.
- **Project Archive:** Keep project objectives, problems, languages, frameworks, hardware, dependencies, architecture, specifications, source links, attachments, outcomes, lessons, and future improvements.
- **Execution Tracker:** Track lifecycle status, tasks, milestones, progress, next actions, experiments, and project history.
- **Brainstorming Laboratory:** Create movable cards, branches, clusters, and visual connections on a pan-and-zoom canvas. Save sessions and convert cards or sessions into permanent records.
- **Idea Collision Engine:** Explore possible combinations of existing concepts. Generated suggestions are labelled as hypotheses and must not be treated as verified findings.
- **Knowledge Imports:** Review imported material and approve extracted records before they become permanent.

Example project labels may be provided as shortcuts for creating blank entries. They do not represent preloaded project data.

### 3. Connections

Explore relationships among records and projects. The graph engine uses stable node and edge identifiers and stores relationships as application data. Cross-project relationships can identify shared technologies, concepts, and components. Suggested relationships can be inspected, dismissed, or removed.

### 4. Assistant

The Assistant supports two analysis paths:

- **Offline intelligence:** Deterministic retrieval over locally stored records.
- **Gemini assistance:** Optional AI analysis through the configured server-side endpoint.

Offline intelligence remains available as the core retrieval system. Gemini is not required to use IMSA.

### 5. Dashboard

The Dashboard provides a secondary overview of workspace activity, record distribution, lifecycle status, and next actions. The Universe remains the primary landing experience.

### 6. Settings

Settings includes workspace-related configuration and data-management tools such as backup export and restore, trash management, and other application preferences.

---

## Knowledge import

The Import Centre is designed to import project information and documents in both Offline and Gemini modes. The selected mode determines how analysis is performed; it should not disable the import workflow.

### Supported formats

| Format | Processing behaviour |
|---|---|
| TXT | Extracts and classifies text locally in Offline mode. |
| Markdown | Extracts and classifies text locally in Offline mode. |
| Pasted conversations | Segments speaker turns where available; otherwise uses document segmentation. |
| JSON | Maps record-like arrays and objects to import candidates. IMSA backups should be restored through the backup restore workflow. |
| Images and screenshots | Preserves the source or attachment. No OCR is performed. |
| PDF | Best-effort extraction of embedded text. Scanned or unsupported PDFs may be marked partial or preserved-only. |
| DOCX | Reads text from `word/document.xml`. Full formatting, images, and tracked changes are not reconstructed. |
| ZIP | Lists archive entries and extracts supported text-like files within configured limits. Archive contents are never executed. |

### Import workflow

The import pipeline is designed to preserve source documents and record processing history. Its documented stages include:

1. Upload and validation
2. Extraction
3. Analysis
4. Structured output validation
5. Candidate and memory saving
6. Relationship saving
7. Universe update
8. Completion

The Import Centre also supports import history, retry, re-import, cancellation, duplicate detection, and pending jobs when Gemini is unavailable.

Imported candidates are reviewed before becoming permanent records. The pipeline can identify likely duplicates and suggest relationships. Source provenance links approved records back to their origin.

### Import limits

- Files larger than **25 MB** are rejected.
- Image and screenshot data URLs are limited to **3 MB**.
- PDF extraction is best-effort and does not guarantee complete extraction from scanned documents or unusual encodings.
- DOCX extraction focuses on document text rather than full document reconstruction.
- ZIP extraction is constrained by entry-count and size limits and includes path-traversal protection.
- Imported code and archive contents are not executed.

---

## Offline and Gemini modes

### Offline mode

Offline mode uses local deterministic processing and retrieval. It does not require a Gemini API key or send imported content to Gemini.

The retrieval engine searches stored records and returns answers linked to supporting records. If the available records do not support an answer, the system should communicate that evidence is missing rather than inventing project history.

### Gemini mode

Gemini is an optional provider for assisted document analysis. It is accessed through the server-side Vercel function:

```text
api/gemini.ts
```

The V4 import analysis endpoint is:

```text
POST /api/analyse
```

The endpoint is expected to return validated structured information, including project objectives, technologies, languages, hardware, components, concepts, requirements, constraints, milestones, decisions, dependencies, entities, and evidence-backed relationships. Unclassified information is preserved rather than silently discarded.

### Gemini configuration

1. Deploy the project to Vercel using the Vite framework preset. The repository includes `vercel.json`.
2. Open the project in the Vercel dashboard.
3. Navigate to **Settings → Environment Variables**.
4. Add the following environment variable:

   ```text
   GEMINI_API_KEY=your_api_key
   ```

5. Optionally configure the model:

   ```text
   GEMINI_MODEL=gemini-3.5-flash-lite
   ```

6. Redeploy the application so the environment variables are available to the serverless function.

The API key must remain on the server. Do not place it in frontend source code or expose it through a `VITE_` environment variable.

### Local Gemini development

For local development that requires the Vercel serverless functions, create a `.env.local` file:

```text
GEMINI_API_KEY=your_api_key
GEMINI_MODEL=gemini-3.5-flash-lite
```

Then run:

```bash
npx vercel dev
```

Keep `.env.local` out of version control. Plain `npm run dev` serves the frontend with offline intelligence only.

### Usage and token efficiency

By design:

- Browsing, searching, and rendering do not make Gemini calls.
- New-document analysis is performed once, with cached analysis reused for duplicates and unchanged revisions.
- Relevant records are retrieved before question answering.
- Revised documents can be processed using section-level differences, while manual edits are preserved and conflicts are flagged.
- Usage information may be displayed from API `usageMetadata` when available.

Google's API does not expose an exact remaining free-tier quota through this application. IMSA therefore does not claim to know the user's exact remaining quota.

Gemini Mode may send document content to Google's API. The import flow is intended to disclose this and require consent before analysis. Review Google's current terms and data policies before using sensitive material.

---

## Data, storage, and migration

### Local persistence

IMSA is local-first. Its documented storage uses:

- IndexedDB database: `imsa-v2`
- IndexedDB object store: `kv`
- localStorage fallback

Core functionality does not depend on Supabase or Gemini.

### Workspace isolation

A new installation starts with an empty workspace rather than preloaded sample or personal projects. Existing V1–V3 data is migrated into a private workspace named **MUSA**. New workspaces use separate IndexedDB keys and scoped reads and writes.

### Migration and recovery

The V1 migration preserves IDs, descriptions, tags, intensity, dates, record kinds, and links. The original V1 localStorage data is retained as a rollback copy.

State is validated during load and save. Invalid records and relationships can be dropped to prevent application crashes. Corrupt payloads are quarantined under timestamped keys and accompanied by a recovery message.

### Backups and deletion

Settings and Backups supports portable JSON export and restore. The documented backup scope includes records, relationships, preserved sources, import queue, brainstorming sessions, tasks, milestones, and data-URL attachments.

Deleted records are moved to trash first. They can be restored or permanently deleted from Settings.

---

## Architecture

Key files and modules:

| Path | Responsibility |
|---|---|
| `src/lib/v2.ts` | Domain model, validation, migration, lifecycle rules, search, retrieval, backup operations, and collision details |
| `src/lib/persistence.ts` | IndexedDB/localStorage persistence, V1 migration, and corruption quarantine |
| `src/lib/ingest.ts` | Local extraction and handling for TXT, Markdown, JSON, conversations, images, PDF, DOCX, and ZIP |
| `src/lib/adapter.ts` | Maps records to spatial node representations |
| `src/lib/keywords.ts` | Keyword processing and clustering support |
| `src/lib/layout.ts` | Deterministic spatial layout |
| `src/lib/collision.ts` | Idea collision logic |
| `src/three/UniverseScene.ts` | Three.js scene rendering, isolated from React state through a small API |
| `src/components/Sections.tsx` | Application sections, record forms/details, and quick capture |
| `src/components/V4.tsx` | V4 universe-first shell, Import Centre, and workspace UI |
| `src/lib/v4/` | V4 import pipeline, analysis validation, graph, projects, workspaces, and usage tracking |
| `src/lib/nav.ts` | Navigation model for the universe-first interface |
| `src/lib/mode.ts` | Offline/Gemini mode state and consent handling |
| `src/App.tsx` | Application shell, navigation, global search/capture, confirmation modal, and notifications |
| `src/lib/ai/provider.ts` | Modular AI provider integration |
| `api/gemini.ts` | Server-side Gemini function |
| `api/analyse.ts` | Server-side document-analysis endpoint (`POST /api/analyse`) |
| `supabase/schema.sql` | Planned Supabase database schema |
| `ARCHITECTURE.md` | Additional implementation and migration documentation |
| `DESIGN.md` | Design tokens and design-system documentation |

The Three.js scene uses shared per-type geometries, disposes of resources appropriately, and caps pixel ratio for ordinary laptop hardware.

---

## Testing and quality checks

Run the project's quality checks with:

```bash
npm test
npm run lint
npm run typecheck
npm run build
```

| Command | Purpose |
|---|---|
| `npm test` | Runs Vitest unit tests |
| `npm run lint` | Runs ESLint |
| `npm run typecheck` | Runs TypeScript with `tsc --noEmit` |
| `npm run build` | Type-checks and creates the production build |

### Current verification (4.1.0)

CI runs lint, typecheck, tests, and the production build on every push and
pull request. At the 4.1.0 release:

- 122 unit tests across 8 test files, covering migration, validation,
  lifecycle rules, backup round-trips, retrieval, search ranking, ingestion,
  deduplication, supported file handling, clustering, collisions, storage,
  mode handling, and the V4 import/analysis pipeline.
- ESLint (covering `src/` and `api/`), TypeScript type checking, and the
  production build all pass.
- A 21-check headless Chrome end-to-end run against the production build.
  End-to-end Gemini analysis was mocked in that run; the real
  `/api/analyse` and `/api/gemini` endpoints were verified live separately.

### Not covered by those reported tests

The following have not been tested:

- Real-device touch interaction and GPU performance on the user's hardware.
- A live Supabase integration.
- Extraction quality across arbitrary real-world PDF, DOCX, and ZIP files beyond the synthetic test fixtures.

Real-device GPU/touch behaviour and the exact import → delete → re-import
flow in a personal browser profile remain to be confirmed on user hardware.

---

## Deployment

The documented production deployment target is Vercel.

1. Push the project to a Git repository.
2. Import the repository into Vercel.
3. Select the Vite framework preset.
4. Configure `GEMINI_API_KEY` and, optionally, `GEMINI_MODEL` if Gemini functionality is required.
5. Deploy the application.

Without a Gemini key, the application is intended to remain usable through its offline intelligence engine.

### Live application

[Open IMSA](https://imsa-five.vercel.app/)

### Design reference

[Figma — IMSA design](https://www.figma.com/design/JzgYGVnLV7HhGJupm7tL9f)

---

## Security and privacy

- Keep Gemini credentials in server-side environment variables.
- Never commit `.env.local` or API credentials.
- Do not place a Supabase service-role key in browser code. If Supabase is connected in the future, use an appropriate client key with Row Level Security enabled.
- Imported ZIP and code contents are treated as data and are not executed.
- ZIP extraction includes path-traversal protection and configured size/entry limits.
- Gemini analysis can transmit document content to Google's API. Use the consent flow and avoid submitting sensitive information unless you have reviewed the applicable policies.
- Local-first storage means workspace data is held in the browser's local storage environment. Browser profile access, device access, and local data loss remain relevant security and availability considerations.

---

## Known limitations

1. **No live Supabase sync:** The SQL schema is provided, but the application is not currently connected to a Supabase project.
2. **No OCR:** Images, screenshots, and scanned PDFs are not converted into text by OCR.
3. **Best-effort document extraction:** PDF, DOCX, and ZIP extraction has format and size limitations.
4. **Gemini requires configuration:** AI-assisted analysis is unavailable until the server-side environment variable is configured and deployed.
5. **Browser-local persistence:** Local data is not automatically synchronized between devices.
6. **Hardware performance varies:** Real-world touch and GPU performance depends on the device and browser.

---

## Roadmap and implementation status

This section separates implemented functionality from infrastructure that is only prepared for future use.

| Area | Status described by the project |
|---|---|
| Local records and workspaces | Implemented |
| Offline retrieval and search | Implemented |
| Spatial universe and stored graph relationships | Implemented |
| Import Centre and supported file extraction | Implemented, subject to documented format limits |
| Gemini server-side analysis | Available when configured |
| Portable JSON backups | Implemented |
| V1–V3 migration | Implemented as documented |
| Supabase schema and RLS design | Prepared; not connected or run live |
| Cross-device cloud synchronization | Not currently available through Supabase |

Potential future work should build on the existing local-first data model without making cloud or AI services mandatory for core functionality.

---

## Contributing

Contributions, bug reports, and technical suggestions are welcome.

Before submitting a change:

1. Review the existing architecture and conventions.
2. Keep the offline experience functional.
3. Preserve source provenance and record history when changing import or editing flows.
4. Validate user-provided data and handle failures explicitly.
5. Avoid exposing API keys or other secrets in frontend code.
6. Run the test, lint, type-check, and build commands.
7. Document new limitations and configuration requirements.

For substantial changes, describe the problem, proposed solution, trade-offs, and how the change was tested.

---

## License

IMSA is released under the [MIT License](LICENSE). Copyright (c) 2026 MUSA.

---

**IMSA — Iron Memory Spatial Agent**  
*Remember Everything. Connect Anything. Invent Beyond.*
