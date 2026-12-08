/**
 * Tiny IndexedDB helper (no libraries). Photos live only on this phone.
 * public/sw.js opens the same database to drop shared photos into "inbox",
 * so keep DB_NAME, DB_VERSION and the store names in sync with that file.
 */
export const DB_NAME = 'catalog';
export const DB_VERSION = 1;
export type StoreName = 'groups' | 'photos' | 'inbox';
const STORES: readonly StoreName[] = ['groups', 'photos', 'inbox'];

export const hasDb = typeof indexedDB !== 'undefined';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getAll<T>(store: StoreName): Promise<T[]> {
  if (!hasDb) return [];
  const db = await openDb();
  return done(db.transaction(store).objectStore(store).getAll() as IDBRequest<T[]>);
}

export async function put<T>(store: StoreName, value: T): Promise<void> {
  if (!hasDb) return;
  const db = await openDb();
  await done(db.transaction(store, 'readwrite').objectStore(store).put(value));
}

export async function remove(store: StoreName, id: string): Promise<void> {
  if (!hasDb) return;
  const db = await openDb();
  await done(db.transaction(store, 'readwrite').objectStore(store).delete(id));
}
