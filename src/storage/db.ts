/** Minimal IndexedDB wrapper with an in-memory fallback (tests / odd browsers). */

const DB_NAME = 'pv-sim';
const DB_VERSION = 1;
const STORES = ['weather', 'projects'] as const;
export type StoreName = (typeof STORES)[number];

const memory = new Map<string, Map<string, unknown>>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
  }
  return dbPromise;
}

function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | undefined): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise<T | undefined>((resolve) => {
        if (!db) {
          resolve(undefined);
          return;
        }
        try {
          const t = db.transaction(store, mode);
          const req = fn(t.objectStore(store));
          if (!req) {
            resolve(undefined);
            return;
          }
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(undefined);
        } catch {
          resolve(undefined);
        }
      }),
  );
}

export async function storePut(store: StoreName, value: { key: string } & Record<string, unknown>): Promise<void> {
  const db = await openDb();
  if (!db) {
    if (!memory.has(store)) memory.set(store, new Map());
    memory.get(store)!.set(value.key, value);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(store, 'readwrite');
    t.oncomplete = () => resolve();
    // Covers request errors and a full disk quota alike.
    t.onabort = () => reject(new Error(`browser storage refused the data (${t.error?.name ?? 'unknown error'})`));
    t.objectStore(store).put(value);
  });
}

export async function storeGet<T>(store: StoreName, key: string): Promise<T | undefined> {
  const db = await openDb();
  if (!db) return memory.get(store)?.get(key) as T | undefined;
  return tx<T>(store, 'readonly', (s) => s.get(key) as IDBRequest<T>);
}

export async function storeGetAll<T>(store: StoreName): Promise<T[]> {
  const db = await openDb();
  if (!db) return [...(memory.get(store)?.values() ?? [])] as T[];
  const result = await tx<T[]>(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>);
  return result ?? [];
}

export async function storeDelete(store: StoreName, key: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    memory.get(store)?.delete(key);
    return;
  }
  await new Promise<void>((resolve) => {
    try {
      const t = db.transaction(store, 'readwrite');
      t.objectStore(store).delete(key);
      t.oncomplete = () => resolve();
      t.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/** Test hook: clear the in-memory fallback stores. */
export function clearMemoryStoresForTests(): void {
  memory.clear();
}
