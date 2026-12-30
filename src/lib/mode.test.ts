import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MODE, MODE_STORAGE_KEY, canImport, loadMode, parseMode, saveMode,
} from './mode';

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
  };
}

describe('app mode state', () => {
  it('defaults to offline so first launch shows Import', () => {
    expect(DEFAULT_MODE).toBe('offline');
    expect(loadMode(fakeStorage())).toBe('offline');
    expect(loadMode(null)).toBe('offline');
  });

  it('parses only the two valid modes', () => {
    expect(parseMode('offline')).toBe('offline');
    expect(parseMode('gemini')).toBe('gemini');
    expect(parseMode('Gemini')).toBe('offline');
    expect(parseMode('')).toBe('offline');
    expect(parseMode(null)).toBe('offline');
    expect(parseMode(undefined)).toBe('offline');
    expect(parseMode(42)).toBe('offline');
  });

  it('persists and restores the mode across refresh', () => {
    const storage = fakeStorage();
    saveMode('gemini', storage);
    expect(storage.map.get(MODE_STORAGE_KEY)).toBe('gemini');
    expect(loadMode(storage)).toBe('gemini');
    saveMode('offline', storage);
    expect(loadMode(storage)).toBe('offline');
  });

  it('survives broken storage without throwing', () => {
    const broken = {
      getItem: () => { throw new Error('denied'); },
      setItem: () => { throw new Error('denied'); },
    };
    expect(loadMode(broken)).toBe('offline');
    expect(() => saveMode('gemini', broken)).not.toThrow();
  });

  it('allows import in BOTH modes (mode selects analysis engine only)', () => {
    expect(canImport('offline')).toBe(true);
    expect(canImport('gemini')).toBe(true);
  });
});
