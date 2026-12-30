# Changelog

All notable changes to IMSA are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- GitHub repository with CI (lint, typecheck, tests, build on every push and
  pull request), Dependabot, issue/PR templates, `CONTRIBUTING.md`,
  `SECURITY.md`, and an MIT license.
- Auto-deploy: pushes to `main` deploy to production on Vercel.

### Changed
- Lint now covers the serverless API (`api/`) as well as `src/`.
- Stronger `.gitignore` (`.vercel/`, `coverage/`, `.env.*` with an
  `.env.example` exception) and a pinned Node.js version (`.nvmrc`, `engines`).

## [4.1.0] - 2026-12-29

### Added
- Universal Import Centre in both Offline and Gemini modes: the selected mode
  decides how analysis happens, never whether import is allowed. Deleted files
  re-import fresh; identical active content prompts update-vs-separate; a
  Gemini failure preserves the file and job for retry with no silent offline
  switch.
- Server-side Gemini analysis (`POST /api/analyse`, `api/gemini.ts`) with the
  API key held only in Vercel environment variables, evidence-backed
  relationships, and a free-tier data-use consent disclosure.
- Universe-first minimalist interface (Universe, Projects, Search, Memories,
  Assistant, Settings, permanent Import Centre) with an empty first launch —
  "Your universe begins here." — and no preloaded or fabricated projects.
- Local workspace isolation: existing data migrates into a private workspace;
  new workspaces start empty.

### Notes
- Supabase schema and Row Level Security design are included
  (`supabase/schema.sql`) but not connected or run live; multi-user behaviour
  is local workspace isolation, not cloud accounts.
- Verified at release: 122/122 unit tests, 21/21 headless-Chrome end-to-end
  checks, live `/api/analyse` and `/api/gemini` responding. End-to-end Gemini
  analysis was mocked in tests; the real endpoint was verified separately.

## Earlier versions

V1–V4 (2026-12-29) built the spatial universe, record lifecycle, Innovation
Vault, Project Archive, Execution Tracker, Brainstorming Laboratory, Idea
Collision Engine, offline evidence-based retrieval, document ingestion, and
the Figma-designed interface. Detailed history for those iterations is in
`ARCHITECTURE.md` and `DESIGN.md`.
