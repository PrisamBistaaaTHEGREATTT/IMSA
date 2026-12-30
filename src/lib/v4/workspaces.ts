/**
 * V4 workspace persistence.
 *
 * Layout: IndexedDB database `imsa-v4`, store `kv`, one key per workspace
 * (`imsa.v4.workspace.<id>`) plus a registry key (`imsa.v4.registry`).
 * localStorage is the fallback when IndexedDB is unavailable, and an
 * in-memory map is the last resort (tests / non-browser). A storage adapter
 * can be injected everywhere, which is how tests get full isolation.
 *
 * Isolation rules enforced here:
 *  - a workspace's data is only ever read/written under its own key;
 *  - stored data whose embedded workspace id does not match the key is
 *    rejected (tamper guard);
 *  - once a registry exists, unknown workspace ids cannot be loaded/saved;
 *  - validateWorkspaceData drops rows belonging to another workspace.
 */
import { validateState, type KnowledgeRecord } from '../v2';
import { STORAGE_KEY } from '../storage';
import { V2_LOCAL_KEY } from '../persistence';
import { newId } from '../../types';
import {
  emptyWorkspaceData, validateRegistry, validateWorkspaceData,
  type V4WorkspaceData, type Workspace, type WorkspaceRegistry,
} from './types';

export const REGISTRY_KEY = 'imsa.v4.registry';
export const workspaceKey = (id: string): string => `imsa.v4.workspace.${id}`;
/** Adapter key the default adapter resolves against the legacy V2 database. */
export const LEGACY_IDB_KEY = 'legacy.imsa-v2.state';

export interface StorageAdapter {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

/** In-memory adapter (tests, SSR, no-storage environments). Values are
 *  JSON-cloned so callers cannot mutate stored state by reference. */
export function createMemoryStorageAdapter(
  initial: Record<string, unknown> = {},
): StorageAdapter {
  const map = new Map<string, unknown>(
    Object.entries(initial).map(([k, v]) => [k, structuredCloneSafe(v)]),
  );
  return {
    async get(key) {
      return map.has(key) ? structuredCloneSafe(map.get(key)) : undefined;
    },
    async set(key, value) { map.set(key, structuredCloneSafe(value)); },
    async delete(key) { map.delete(key); },
    async keys() { return [...map.keys()]; },
  };
}
function structuredCloneSafe<T>(v: T): T {
  return v === undefined ? v : JSON.parse(JSON.stringify(v)) as T;
}

/* ------------------------------------------------------------------ */
/* Default adapter: IndexedDB `imsa-v4` -> localStorage -> memory      */
/* ------------------------------------------------------------------ */

const DB_NAME = 'imsa-v4';
const LEGACY_DB_NAME = 'imsa-v2';
const STORE = 'kv';
const memoryFallback = createMemoryStorageAdapter();

function idbAvailable(): boolean {
  try { return typeof indexedDB !== 'undefined'; } catch { return false; }
}
function local(): Storage | null {
  try { return typeof window !== 'undefined' ? window.localStorage : null; }
  catch { return null; }
}
function openDb(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}
async function idbOp<T>(
  dbName: string, mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb(dbName);
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB aborted'));
    });
  } finally { db.close(); }
}

export const defaultStorageAdapter: StorageAdapter = {
  async get(key) {
    if (key === LEGACY_IDB_KEY) {
      if (!idbAvailable()) return undefined;
      try { return await idbOp(LEGACY_DB_NAME, 'readonly', (s) => s.get('state')); }
      catch { return undefined; }
    }
    if (idbAvailable()) {
      try {
        const value = await idbOp(DB_NAME, 'readonly', (s) => s.get(key));
        if (value !== undefined) return value;
      } catch { /* fall through */ }
    }
    const raw = local()?.getItem(key);
    if (raw !== null && raw !== undefined) {
      try { return JSON.parse(raw); } catch { return raw; }
    }
    return memoryFallback.get(key);
  },
  async set(key, value) {
    if (idbAvailable()) {
      try { await idbOp(DB_NAME, 'readwrite', (s) => s.put(value, key)); return; }
      catch { /* fall through */ }
    }
    const store = local();
    if (store) { store.setItem(key, JSON.stringify(value)); return; }
    await memoryFallback.set(key, value);
  },
  async delete(key) {
    if (idbAvailable()) {
      try { await idbOp(DB_NAME, 'readwrite', (s) => s.delete(key)); } catch { /* */ }
    }
    try { local()?.removeItem(key); } catch { /* */ }
    await memoryFallback.delete(key);
  },
  async keys() {
    const keys = new Set<string>(await memoryFallback.keys());
    if (idbAvailable()) {
      try {
        const all = await idbOp(DB_NAME, 'readonly', (s) => s.getAllKeys());
        for (const k of all) if (typeof k === 'string') keys.add(k);
      } catch { /* */ }
    }
    const store = local();
    if (store) {
      for (let i = 0; i < store.length; i += 1) {
        const k = store.key(i);
        if (k?.startsWith('imsa.v4.')) keys.add(k);
      }
    }
    return [...keys];
  },
};

/* ------------------------------------------------------------------ */
/* Registry + workspace CRUD                                           */
/* ------------------------------------------------------------------ */

export async function loadRegistry(
  adapter: StorageAdapter = defaultStorageAdapter,
): Promise<WorkspaceRegistry | null> {
  return validateRegistry(await adapter.get(REGISTRY_KEY));
}

export async function saveRegistry(
  registry: WorkspaceRegistry,
  adapter: StorageAdapter = defaultStorageAdapter,
): Promise<WorkspaceRegistry> {
  const clean = validateRegistry(registry);
  if (!clean) throw new Error('Refusing to save an empty/invalid workspace registry.');
  await adapter.set(REGISTRY_KEY, clean);
  return clean;
}

export async function loadWorkspaceData(
  id: string,
  adapter: StorageAdapter = defaultStorageAdapter,
): Promise<V4WorkspaceData | null> {
  const registry = await loadRegistry(adapter);
  if (registry && !registry.workspaces.some((w) => w.id === id)) return null;
  const data = validateWorkspaceData(await adapter.get(workspaceKey(id)));
  // Tamper guard: payload must claim the workspace it was stored under.
  if (!data || data.workspace.id !== id) return null;
  return data;
}

export async function saveWorkspaceData(
  data: V4WorkspaceData,
  adapter: StorageAdapter = defaultStorageAdapter,
): Promise<V4WorkspaceData> {
  const clean = validateWorkspaceData(data);
  if (!clean) throw new Error('Refusing to save invalid workspace data.');
  const registry = await loadRegistry(adapter);
  if (registry && !registry.workspaces.some((w) => w.id === clean.workspace.id)) {
    throw new Error(`Workspace ${clean.workspace.id} is not in the registry.`);
  }
  await adapter.set(workspaceKey(clean.workspace.id), clean);
  return clean;
}

export interface CreateWorkspaceResult {
  workspace: Workspace;
  data: V4WorkspaceData;
  registry: WorkspaceRegistry;
}

export async function createWorkspace(
  name: string,
  adapter: StorageAdapter = defaultStorageAdapter,
  opts: { private?: boolean } = {},
): Promise<CreateWorkspaceResult> {
  const workspace: Workspace = {
    id: newId('ws'),
    name: name.trim() || 'Untitled Workspace',
    createdAt: new Date().toISOString(),
    private: opts.private || undefined,
  };
  const existing = await loadRegistry(adapter);
  const registry = await saveRegistry({
    workspaces: [...(existing?.workspaces ?? []), workspace],
    activeId: workspace.id,
  }, adapter);
  const data = emptyWorkspaceData(workspace);
  await saveWorkspaceData(data, adapter);
  return { workspace, data, registry };
}

export async function setActiveWorkspace(
  id: string,
  adapter: StorageAdapter = defaultStorageAdapter,
): Promise<WorkspaceRegistry> {
  const registry = await loadRegistry(adapter);
  if (!registry || !registry.workspaces.some((w) => w.id === id)) {
    throw new Error(`Unknown workspace ${id}.`);
  }
  return saveRegistry({ ...registry, activeId: id }, adapter);
}

/** Delete a workspace's data and registry entry. If it was the last one, a
 *  fresh empty "My Universe" replaces it so the app always has a home. */
export async function deleteWorkspace(
  id: string,
  adapter: StorageAdapter = defaultStorageAdapter,
): Promise<WorkspaceRegistry> {
  const registry = await loadRegistry(adapter);
  await adapter.delete(workspaceKey(id));
  const remaining = (registry?.workspaces ?? []).filter((w) => w.id !== id);
  if (!remaining.length) {
    const created = await createWorkspace('My Universe', adapter);
    return created.registry;
  }
  return saveRegistry({
    workspaces: remaining,
    activeId: registry?.activeId === id ? remaining[0].id : (registry?.activeId ?? remaining[0].id),
  }, adapter);
}

/* ------------------------------------------------------------------ */
/* Legacy migration                                                    */
/* ------------------------------------------------------------------ */

export interface MigrateLegacyResult {
  registry: WorkspaceRegistry;
  migrated: boolean;
  workspace: Workspace;
  data: V4WorkspaceData;
}

function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return undefined; }
}

/**
 * First-run bootstrap.
 *  - Registry already exists -> return it untouched (migrated: false).
 *  - Legacy V2/V1 data exists (IndexedDB `imsa-v2`, localStorage
 *    `imsa.state.v2`, or the V1 `imsa.universe.v1` key) -> it is migrated
 *    INTACT into a private workspace named "MUSA", even if every record is
 *    a seeded sample. Nothing is deleted or filtered here.
 *  - No legacy data -> one empty workspace named "My Universe" (no seed).
 */
export async function migrateLegacy(
  adapter: StorageAdapter = defaultStorageAdapter,
): Promise<MigrateLegacyResult> {
  const existing = await loadRegistry(adapter);
  if (existing) {
    const workspace = existing.workspaces.find((w) => w.id === existing.activeId)
      ?? existing.workspaces[0];
    const data = await loadWorkspaceData(workspace.id, adapter)
      ?? emptyWorkspaceData(workspace);
    return { registry: existing, migrated: false, workspace, data };
  }

  let legacyState: ReturnType<typeof validateState> | null = null;
  for (const key of [LEGACY_IDB_KEY, V2_LOCAL_KEY, STORAGE_KEY]) {
    const raw = parseMaybeJson(await adapter.get(key));
    if (raw === undefined || raw === null) continue;
    try { legacyState = validateState(raw); break; }
    catch { /* corrupt legacy copy: leave it in place, try the next source */ }
  }

  if (legacyState) {
    const workspace: Workspace = {
      id: newId('ws'), name: 'MUSA',
      createdAt: new Date().toISOString(), private: true,
    };
    const registry = await saveRegistry(
      { workspaces: [workspace], activeId: workspace.id }, adapter,
    );
    const data: V4WorkspaceData = { ...emptyWorkspaceData(workspace), state: legacyState };
    await saveWorkspaceData(data, adapter);
    return { registry, migrated: true, workspace, data };
  }

  const created = await createWorkspace('My Universe', adapter);
  return { ...created, migrated: false };
}

/**
 * Scoped record lookup: returns the record only when the caller is asking
 * inside the workspace the data actually belongs to. A tampered/mismatched
 * workspace id yields null, never another workspace's record.
 */
export function getRecordScoped(
  data: V4WorkspaceData, workspaceId: string, recordId: string,
): KnowledgeRecord | null {
  if (data.workspace.id !== workspaceId) return null;
  return data.state.records.find((r) => r.id === recordId) ?? null;
}
