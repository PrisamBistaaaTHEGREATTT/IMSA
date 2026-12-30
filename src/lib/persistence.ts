import { STORAGE_KEY, validateUniverse } from './storage';
import { emptyState, migrateV1, validateState, type ImsaState } from './v2';

export const V2_LOCAL_KEY = 'imsa.state.v2';
const DB_NAME = 'imsa-v2';
const STORE = 'kv';
const STATE_KEY = 'state';

export interface LoadV2Result { state: ImsaState; source: 'indexeddb' | 'local' | 'migrated-v1' | 'seeded' | 'recovered'; error?: string }

function idbAvailable(): boolean {
  try { return typeof indexedDB !== 'undefined'; } catch { return false; }
}
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}
async function idbGet(): Promise<unknown> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(STATE_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally { db.close(); }
}
async function idbSet(value: unknown): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, STATE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'));
    });
  } finally { db.close(); }
}
function local(): Storage | null {
  try { return typeof window !== 'undefined' ? window.localStorage : null; } catch { return null; }
}
function quarantine(raw: string) {
  try { local()?.setItem(`imsa.v2.corrupt.${Date.now()}`, raw.slice(0, 200000)); } catch { /* best effort */ }
}

export async function loadState(): Promise<LoadV2Result> {
  if (idbAvailable()) {
    try {
      const raw = await idbGet();
      if (raw !== undefined && raw !== null) {
        try { return { state: validateState(raw), source: 'indexeddb' }; }
        catch (e) {
          quarantine(JSON.stringify(raw));
          return { state: emptyState(), source: 'recovered', error: `Saved V2 data was corrupted (${e instanceof Error ? e.message : 'unknown'}). A quarantine copy was kept and an empty universe started.` };
        }
      }
    } catch { /* fall through to local/migration */ }
  }
  const store = local();
  const v2raw = store?.getItem(V2_LOCAL_KEY);
  if (v2raw) {
    try { return { state: validateState(JSON.parse(v2raw)), source: 'local' }; }
    catch (e) {
      quarantine(v2raw);
      return { state: emptyState(), source: 'recovered', error: `Saved V2 data was corrupted (${e instanceof Error ? e.message : 'unknown'}). A quarantine copy was kept and an empty universe started.` };
    }
  }
  const v1raw = store?.getItem(STORAGE_KEY);
  if (v1raw) {
    try {
      const state = migrateV1(validateUniverse(JSON.parse(v1raw)));
      await saveState(state).catch(() => undefined);
      return { state, source: 'migrated-v1' };
    } catch { /* seed below */ }
  }
  const state = emptyState();
  await saveState(state).catch(() => undefined);
  return { state, source: 'seeded' };
}

export async function saveState(state: ImsaState): Promise<void> {
  const clean = validateState(state);
  if (idbAvailable()) {
    try { await idbSet(clean); return; } catch { /* fall back */ }
  }
  const store = local();
  if (!store) throw new Error('No local persistence available in this browser.');
  store.setItem(V2_LOCAL_KEY, JSON.stringify(clean));
}

export async function clearState(): Promise<void> {
  if (idbAvailable()) {
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(STATE_KEY);
        tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch { /* ignore */ }
  }
  local()?.removeItem(V2_LOCAL_KEY);
}
