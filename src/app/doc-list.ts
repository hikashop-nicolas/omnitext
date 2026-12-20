// Documents kept this session besides the one on screen ("Previous documents").
// They are serialised, not kept as live editors: a parked PDF or slide engine would
// hold its wasm heap for nothing, which a phone cannot afford.
import type { LineEnding } from "../core/encoding";
import type { TextEncoding, ViewPosition } from "../core/types";
import type { FsHandle, NavSnapshot, SessionLinks } from "./session";

export interface ParkedDoc {
  /** The session id, kept so the recovery copy and autosave stay with the document. */
  id: string;
  filename: string | null;
  formatId: string | null;
  editorId: string | null;
  encoding: TextEncoding;
  uri: string | null;
  fileHandle: FsHandle | null;
  mime: string | null;
  gzipName: string | null;
  srcBytes: ArrayBuffer | null;
  links: SessionLinks;
  lossAccepted?: boolean;
  binary: boolean;
  /** Text documents: the editor's text, and the on-disk baseline it is compared with. */
  text?: string;
  savedText?: string;
  /** The file's line ending: the editor's text may have only LF. */
  lineEnding?: LineEnding;
  /** Binary documents: the bytes to reopen (edited ones included); a Blob so the browser may page it out. */
  content?: Blob | null;
  /** A streamed source (media, archives): reopened from the Blob as before. */
  stream?: Blob | null;
  dirty: boolean;
  /** The archive trail behind an entry, so Back still works after a switch. */
  nav: NavSnapshot[];
  /** Settles once the content is serialised (a binary export can take a moment). */
  ready: Promise<void>;
  parkedAt: number;
  /** Opened with its password: never written to storage while kept. */
  private?: boolean;
  /** Where the reader was (the editor's own position), to come back there on a switch. */
  place?: ViewPosition | null;
}

/** Most documents kept at once. Unsaved ones are never dropped to honour it. */
export const MAX_PARKED = 8;

export class DocList {
  private items: ParkedDoc[] = [];
  private listeners = new Set<() => void>();

  /** Newest first. */
  list(): readonly ParkedDoc[] {
    return this.items;
  }

  get size(): number {
    return this.items.length;
  }

  has(id: string): boolean {
    return this.items.some((d) => d.id === id);
  }

  get(id: string): ParkedDoc | undefined {
    return this.items.find((d) => d.id === id);
  }

  hasDirty(): boolean {
    return this.items.some((d) => d.dirty);
  }

  /** Keep a document; returns the clean ones dropped to stay within the cap. */
  add(doc: ParkedDoc, max = MAX_PARKED): ParkedDoc[] {
    this.items = [doc, ...this.items.filter((d) => d.id !== doc.id)];
    const dropped: ParkedDoc[] = [];
    for (let i = this.items.length - 1; i >= 0 && this.items.length > max; i--) {
      const d = this.items[i]!;
      if (d.dirty) continue;
      this.items.splice(i, 1);
      dropped.push(d);
    }
    this.changed();
    return dropped;
  }

  /** Remove and return a document (switching to it, or closing it). */
  take(id: string): ParkedDoc | undefined {
    const doc = this.get(id);
    if (!doc) return undefined;
    this.items = this.items.filter((d) => d.id !== id);
    this.changed();
    return doc;
  }

  /** A kept copy of this Android document with unsaved changes: reopening it brings that copy back. */
  dirtyCopy(nativeUri: string | null | undefined): ParkedDoc | undefined {
    return nativeUri ? this.items.find((d) => d.dirty && d.links.nativeUri === nativeUri) : undefined;
  }

  /** Drop clean copies of a document that is being opened afresh (same Android document). */
  dropCleanCopies(nativeUri: string | null | undefined): ParkedDoc[] {
    if (!nativeUri) return [];
    const gone = this.items.filter((d) => !d.dirty && d.links.nativeUri === nativeUri);
    if (gone.length) {
      this.items = this.items.filter((d) => !gone.includes(d));
      this.changed();
    }
    return gone;
  }

  onChange(fn: () => void): void {
    this.listeners.add(fn);
  }

  changed(): void {
    for (const fn of this.listeners) fn();
  }
}

/** Nothing worth keeping: an untitled document nobody has touched. */
export function worthKeeping(s: { filename: string | null; dirty: boolean }): boolean {
  return s.filename !== null || s.dirty;
}
