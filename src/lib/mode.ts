/**
 * App-level mode: the single source of truth for Offline vs Gemini.
 *
 * Mode determines HOW imported content is analysed and which Assistant
 * engine answers — never WHETHER importing is permitted:
 * - `offline`: TXT imports are analysed by the local extractor in this
 *   browser; the Assistant uses deterministic offline intelligence.
 * - `gemini`: TXT imports are analysed by Gemini via POST /api/analyse
 *   (server-side key, consent required); the Assistant talks to Gemini
 *   via /api/gemini.
 *
 * Import controls are rendered and functional in BOTH modes.
 * Persisted in localStorage so a refresh keeps the chosen mode.
 */
export type AppMode = 'offline' | 'gemini';

export const MODE_STORAGE_KEY = 'imsa-app-mode-v1';
export const DEFAULT_MODE: AppMode = 'offline';

export function parseMode(value: unknown): AppMode {
  return value === 'gemini' || value === 'offline' ? value : DEFAULT_MODE;
}

/** Import is universal: available in every mode. Kept as an explicit
 *  helper so call sites read as a policy check, not a mode gate. */
export function canImport(_mode: AppMode): boolean {
  return true;
}

/** Human label for the analysis engine the mode selects. */
export function analysisEngineLabel(mode: AppMode): string {
  return mode === 'gemini' ? 'Analysing with Gemini' : 'Analysing locally';
}

export function modeLabel(mode: AppMode): string {
  return mode === 'gemini' ? 'Gemini Mode' : 'Offline Mode';
}

interface ModeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): ModeStorage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadMode(storage: ModeStorage | null = defaultStorage()): AppMode {
  try {
    return parseMode(storage?.getItem(MODE_STORAGE_KEY));
  } catch {
    return DEFAULT_MODE;
  }
}

export function saveMode(mode: AppMode, storage: ModeStorage | null = defaultStorage()): void {
  try {
    storage?.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    /* storage unavailable (private mode etc.) — mode still applies in-memory */
  }
}
