// Local Data Vault: keeps the user's records in this browser's IndexedDB.
// Nothing here uses the network. Saving and loading are visible to the
// DataShadow network monitor, which shows that they make zero requests.
//
// Honest limit: IndexedDB is persistence, not encryption. Any script running on
// this same origin could read it. DataShadow's job is to control what LEAVES
// the device; protecting the device itself is the browser's and OS's job.

const DB_NAME = "datashadow-vault";
const STORE = "records";

export interface VaultEntry {
  data: Record<string, unknown>;
  savedAt: number;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => {
      db.close();
      resolve(req.result as T);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export const vault = {
  name: DB_NAME,
  load: (key: string) => run<VaultEntry | undefined>("readonly", (s) => s.get(key)),
  save: (key: string, data: Record<string, unknown>) => run<IDBValidKey>("readwrite", (s) => s.put({ data, savedAt: Date.now() } satisfies VaultEntry, key)),
  remove: (key: string) => run<undefined>("readwrite", (s) => s.delete(key)),
  clearAll: () => run<undefined>("readwrite", (s) => s.clear()),
};

/** Number of individual records (rows in lists, plus single fields) for display. */
export function countRecords(data: Record<string, unknown>): number {
  return Object.values(data).reduce<number>((n, v) => n + (Array.isArray(v) ? v.length : 1), 0);
}
