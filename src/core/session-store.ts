import { isQuotaError, staleSessionIds } from "./retention";
import type { LineEnding } from "./encoding";
import type { TextEncoding } from "./types";

// Crash-recovery + autosave store. The browser store is a CACHE, not the durable copy
// (the durable copy is the user's file on disk). We snapshot the raw editor text on
// every change so a crash or a serialize-throw never loses edits.

export interface DocSnapshot {
  id: string;
  uri: string | null;
  filename: string | null;
  formatId: string | null;
  text: string;
  encoding: TextEncoding;
  /** Text documents: the file's line ending, which the editor's text may have lost. */
  lineEnding?: LineEnding;
  updatedAt: number;
  /** Binary documents: the exported bytes (text is "" then). IndexedDB stores them natively. */
  bytes?: Uint8Array;
  binary?: boolean;
  mime?: string | null;
  /** Android: the picked document this work belongs to, so recovered work still saves back to it. */
  nativeUri?: string | null;
  nativeWritable?: boolean;
  /** Kept in the Previous documents list, not on screen: listed again after a restart. */
  parked?: boolean;
  /** A file too large to store: its edits only, put back over the file when it is reopened. */
  edits?: unknown;
  /** The browser's handle to that file. */
  fileHandle?: FileSystemFileHandle | null;
}

const DB_NAME = "omnitext";
const STORE = "documents";
const LAST_KEY = "omnitext:lastSessionId";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export class SessionStore {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private db(): Promise<IDBDatabase> {
    return (this.dbPromise ??= openDb());
  }

  /** A parked document is saved with asLatest false: crash recovery must not put it on screen. */
  async save(snap: DocSnapshot, asLatest = true): Promise<void> {
    const db = await this.db();
    try {
      await tx(db, "readwrite", (s) => s.put(snap));
    } catch (e) {
      // Storage full: shed old crash-recovery snapshots and retry once. The
      // caller surfaces the failure if even that is not enough.
      if (!isQuotaError(e)) throw e;
      await this.prune(snap.id, 0); // age 0 = everything but the current session
      await tx(db, "readwrite", (s) => s.put(snap));
    }
    if (!asLatest) return;
    try {
      localStorage.setItem(LAST_KEY, snap.id);
    } catch {
      /* localStorage may be unavailable in private mode; ignore */
    }
  }

  /** Delete crash-recovery snapshots that are old or beyond the newest few.
      Cheap and idempotent; runs once at boot and again under quota pressure. */
  async prune(keepId: string | null = null, maxAgeMs?: number): Promise<void> {
    const db = await this.db();
    const all = await tx<DocSnapshot[]>(db, "readonly", (s) => s.getAll());
    const ids = staleSessionIds(
      all.map((d) => ({ id: d.id, updatedAt: d.updatedAt })),
      Date.now(),
      keepId,
      maxAgeMs,
    );
    for (const id of ids) await tx(db, "readwrite", (s) => s.delete(id));
  }

  /** Forget a document entirely, so a reload does not bring it back. */
  async remove(id: string): Promise<void> {
    const db = await this.db();
    await tx(db, "readwrite", (s) => s.delete(id));
  }

  async get(id: string): Promise<DocSnapshot | undefined> {
    const db = await this.db();
    return tx<DocSnapshot | undefined>(db, "readonly", (s) => s.get(id));
  }

  /** Unsaved edits to a large file of this name and size, kept until the file is opened again. */
  async pendingEdits(filename: string, size: number): Promise<DocSnapshot | undefined> {
    const db = await this.db();
    const all = await tx<DocSnapshot[]>(db, "readonly", (s) => s.getAll());
    return all
      .filter((d) => d.edits && d.filename === filename && (d.edits as { size?: number }).size === size)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];
  }

  /** The parked documents a previous run left unsaved. */
  async parked(): Promise<DocSnapshot[]> {
    const db = await this.db();
    return (await tx<DocSnapshot[]>(db, "readonly", (s) => s.getAll())).filter((d) => d.parked);
  }

  async loadLatest(): Promise<DocSnapshot | undefined> {
    let id: string | null = null;
    try {
      id = localStorage.getItem(LAST_KEY);
    } catch {
      /* ignore */
    }
    // The pointer can lag: Android's WebView writes localStorage seconds after IndexedDB, so an
    // app killed just after hiding keeps the snapshot but not its id. The newer of the two wins.
    const db = await this.db();
    const all = await tx<DocSnapshot[]>(db, "readonly", (s) => s.getAll());
    const pointed = id ? all.find((d) => d.id === id) : undefined;
    const newest = all.filter((d) => !d.parked).sort((a, b) => b.updatedAt - a.updatedAt)[0];
    return newest && (!pointed || newest.updatedAt > pointed.updatedAt) ? newest : pointed;
  }

  /** Best-effort: ask the browser to keep our storage from being evicted. */
  static async requestPersistent(): Promise<boolean> {
    if (navigator.storage?.persist) {
      try {
        return await navigator.storage.persist();
      } catch {
        return false;
      }
    }
    return false;
  }
}
