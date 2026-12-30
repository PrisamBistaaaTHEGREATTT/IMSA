# Security Policy

## Supported versions

Only the latest release on `main` (currently 4.1.x) receives security fixes.

## Reporting a vulnerability

Please do not open a public issue for security problems. Use GitHub's private
vulnerability reporting for this repository
(**Security → Report a vulnerability**) so the report stays private until a
fix is available.

Include what you found, how to reproduce it, and the impact you believe it
has. You should receive an acknowledgement within a few days.

## Security model notes

- IMSA is local-first: workspace data is stored in the browser
  (IndexedDB/localStorage). Anyone with access to the browser profile or
  device can read it — that is a known limitation, not a vulnerability.
- The Gemini API key lives only in server-side environment variables
  (`GEMINI_API_KEY` on Vercel, or `.env.local` for local development). A key
  found in frontend code, a committed file, or a build artifact is a
  vulnerability — report it privately.
- Imported files (TXT, Markdown, JSON, PDF, DOCX, ZIP, images) are treated as
  data and never executed. ZIP extraction has path-traversal protection and
  size/entry limits; bypasses of those are in scope.
- In Gemini mode, document content is sent to Google's API after consent.
  Review Google's terms before analysing sensitive material.
