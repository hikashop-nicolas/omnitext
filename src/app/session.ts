// The open document as the shell tracks it, and what survives a view switch.
import type { LineEnding } from "../core/encoding";
import type { EditorInstance, TextEncoding } from "../core/types";

/** A browser file handle (File System Access API). */
export interface FsHandle {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: Uint8Array): Promise<void>; close(): Promise<void> }>;
}

export interface ArchiveContext {
  archiveBlob: Blob; // the current archive as a Blob (materialized to bytes only on save-back)
  path: string; // this entry's path inside the archive
  parentName: string; // the archive's filename (for saving)
  parentHandle: FsHandle | null; // the archive's file handle, for in-place save on the web
}

export interface Session {
  id: string;
  uri: string | null;
  filename: string | null;
  formatId: string | null;
  encoding: TextEncoding;
  editor: EditorInstance | null;
  editorId: string | null;
  fileHandle: FsHandle | null;
  lastSavedText: string;
  dirty: boolean;
  binary: boolean;
  mime: string | null;
  readOnly: boolean;
  /** Nothing this surface holds belongs on paper: the app hides Print. */
  unprintable: boolean;
  /** The original .gz filename when opened from a gzip wrapper: Save re-compresses under it. */
  gzipName: string | null;
  /** Text documents: the original bytes, kept so "reopen with encoding" can re-decode. */
  srcBytes: ArrayBuffer | null;
  /** The on-disk Blob/File when the bytes were not loaded (large media/archives). */
  blob: Blob | null;
  /** Text documents: the dominant line ending in the opened file (shown in the status bar). */
  lineEnding?: LineEnding;
  /** Android: the picked document's content:// URI, and whether Save may write back to it. */
  nativeUri?: string | null;
  nativeWritable?: boolean;
  /** Set when this document is an entry opened from an archive: saving writes back into it. */
  archive?: ArchiveContext;
  /** The user agreed to save although the format drops part of the document (editor saveWarnings). */
  lossAccepted?: boolean;
}

/** Where an opened document saves back to, known before it mounts. */
export interface SessionLinks {
  archive?: ArchiveContext;
  nativeUri?: string | null;
  nativeWritable?: boolean;
}

/** What a view switch keeps from the outgoing session: every carried field is listed here. */
export interface SessionCarry extends SessionLinks {
  id: string;
  lossAccepted?: boolean;
  gzipName: string | null;
  srcBytes: ArrayBuffer | null;
  blob: Blob | null;
  dirty: boolean;
  /** The on-disk baseline of a text document. */
  lastSavedText: string;
  /** Unsaved edits that live in the editor, not in its text (a sheet read from an export). */
  editsOutsideText: boolean;
}

/** Read what a view switch keeps, before anything awaits. */
export function carryOver(s: Session): SessionCarry {
  return {
    id: s.id,
    archive: s.archive,
    nativeUri: s.nativeUri ?? null,
    nativeWritable: !!s.nativeWritable,
    lossAccepted: s.lossAccepted,
    gzipName: s.gzipName,
    srcBytes: s.srcBytes,
    blob: s.blob,
    dirty: s.dirty,
    lastSavedText: s.lastSavedText,
    editsOutsideText: s.dirty && !!s.editor?.saveConverts?.(),
  };
}

/** Unsaved after a switch? Binaries keep the flag; text is compared with the on-disk baseline. */
export function dirtyAfterSwitch(c: SessionCarry, binary: boolean, text: string): boolean {
  return binary ? c.dirty : c.editsOutsideText || text !== c.lastSavedText;
}
