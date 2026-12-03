// The last versions of each vault before a save replaced them, still encrypted.
const DB = "omnitext-vault-backups";
const STORE = "files";
const KEEP = 5;

export interface Backup {
  id?: number;
  name: string;
  at: number;
  bytes: Uint8Array;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const r = f(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(r ? r.result : undefined);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function listBackups(name: string): Promise<Backup[]> {
  return ((await run<Backup[]>("readonly", (s) => s.getAll())) ?? []).filter((b) => b.name === name).sort((a, b) => b.at - a.at);
}

export async function addBackup(name: string, bytes: Uint8Array): Promise<void> {
  const had = await listBackups(name);
  if (had[0] && had[0].bytes.length === bytes.length && had[0].bytes.every((x, i) => x === bytes[i])) return;
  await run("readwrite", (s) => {
    s.add({ name, at: Date.now(), bytes });
    for (const b of had.slice(KEEP - 1)) s.delete(b.id!);
  });
}
