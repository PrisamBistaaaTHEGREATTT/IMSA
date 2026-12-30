# Contributing to IMSA

Thanks for your interest in IMSA — Iron Memory Spatial Agent. Bug reports,
feature requests, and pull requests are welcome.

## Ground rules

IMSA is local-first. Any change must keep these true:

- Core functionality works offline, with no account, cloud database, or AI API.
- Gemini stays optional, server-side, and explicitly consented to. Never put an
  API key in frontend code or a `VITE_` variable.
- Import and edit flows preserve originals, source provenance, and record
  history. Imported content is data — it is never executed.
- Intelligence links supporting records and never fabricates memories.
- No fake-functional buttons: every advertised interaction must work.

## Development setup

Requires Node.js 22 (see `.nvmrc`) and npm.

```bash
npm install
npm run dev        # frontend with the offline engine
npx vercel dev     # only if you need the Gemini serverless endpoints locally
```

For local Gemini development, create `.env.local` with `GEMINI_API_KEY` (and
optionally `GEMINI_MODEL`). It is git-ignored — keep it that way.

## Before opening a pull request

Run the same checks CI runs:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

- Keep changes focused; describe the problem, the solution, and how you tested.
- Add or update tests for behaviour changes, especially import, migration,
  retrieval, and persistence logic.
- Update the README and `CHANGELOG.md` when behaviour or configuration changes.
- Validate user-provided data at the boundary and handle failures explicitly —
  no silent fallbacks that hide data loss.

## Reporting bugs and requesting features

Use the issue templates. For bugs, include steps to reproduce, your browser,
and whether you were in Offline or Gemini mode. IMSA data lives in your
browser, so redact private workspace content from screenshots and logs.

For security issues, see [SECURITY.md](SECURITY.md) instead of opening a
public issue.
