import type { StoredPosition } from "./recent-files";
import type { ViewPosition } from "./types";

// Remembers where the reader is in a file opened from disk and puts them back there when the
// same file opens again. The editor says what a position is (getPosition / setPosition); this
// decides when to save it and whether an old one still applies.

const SAMPLE = 64 * 1024;

/** Size plus a hash of the first and last 64 KB: cheap, and changes when the file does. */
export async function fingerprint(file: Blob): Promise<string> {
  const head = new Uint8Array(await file.slice(0, SAMPLE).arrayBuffer());
  const tail = file.size > SAMPLE ? new Uint8Array(await file.slice(Math.max(SAMPLE, file.size - SAMPLE)).arrayBuffer()) : new Uint8Array(0);
  let h = 0x811c9dc5; // FNV-1a
  for (const part of [head, tail]) {
    for (const b of part) h = Math.imul(h ^ b, 0x01000193);
  }
  return `${file.size}:${(h >>> 0).toString(16)}`;
}

/** The stored position to restore in `editorId` for a file with fingerprint `fp`, or null. */
export function positionToRestore(stored: StoredPosition | undefined, editorId: string, fp: string): ViewPosition | null {
  if (!stored || stored.fp !== fp || stored.editor !== editorId) return null;
  return stored.at && typeof stored.at === "object" ? stored.at : null;
}

/** What is on screen now, as the tracker needs it. */
export interface CurrentView {
  sessionId: string;
  editorId: string;
  getPosition?(): ViewPosition | null;
}

export interface TrackerDeps<Id> {
  current(): CurrentView | null;
  /** The stored position of file `id`, whose content now has fingerprint `fp`. */
  load(id: Id, fp: string): Promise<StoredPosition | undefined>;
  save(id: Id, pos: StoredPosition): Promise<void>;
  /** Milliseconds between saves while the reader moves. */
  delay?: number;
  now?(): number;
}

/** Follows one document at a time: the latest file opened from disk. */
export class PositionTracker<Id> {
  private doc: { sessionId: string; id: Id; fp: string; last: string } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private deps: TrackerDeps<Id>) {}

  /** The document on screen came from file `id`: returns the position to restore, if any. */
  async track(sessionId: string, id: Id, fp: string): Promise<ViewPosition | null> {
    this.flush();
    const stored = await this.deps.load(id, fp);
    const cur = this.deps.current();
    if (!cur || cur.sessionId !== sessionId) return null; // another document opened meanwhile
    this.doc = { sessionId, id, fp, last: stored && stored.fp === fp ? JSON.stringify(stored.at) : "" };
    return positionToRestore(stored, cur.editorId, fp);
  }

  /** The reader moved (scrolled, turned a page): save soon, at most once per delay. */
  poke(): void {
    if (!this.doc || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, this.deps.delay ?? 1000);
  }

  /** Save now (leaving the document, the app going to the background). */
  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const doc = this.doc;
    const cur = this.deps.current();
    if (!doc) return;
    if (!cur || cur.sessionId !== doc.sessionId) {
      this.doc = null; // that document is gone; its last save stands
      return;
    }
    let at: ViewPosition | null = null;
    try {
      at = cur.getPosition?.() ?? null;
    } catch {
      at = null;
    }
    if (!at) return;
    const json = JSON.stringify(at);
    if (json === doc.last) return;
    doc.last = json;
    void this.deps.save(doc.id, { editor: cur.editorId, at, fp: doc.fp, savedAt: this.deps.now?.() ?? Date.now() });
  }

  /** The document was saved over its file: positions now belong to the new content. */
  contentSaved(sessionId: string, fp: string): void {
    if (this.doc?.sessionId !== sessionId) return;
    this.doc.fp = fp;
    this.doc.last = "";
    this.flush();
  }
}
