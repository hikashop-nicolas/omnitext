// The open document as the shell tracks it, and what survives a view switch.
import type { LineEnding } from "../core/encoding";
import type { ArchiveLock } from "../core/sevenzip";
import type { EditorInstance, TextEncoding } from "../core/types";
import type { SiblingLink } from "./siblings";

/** A browser file handle (File System Access API). */
export interface FsHandle {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: Uint8Array | Blob): Promise<void>; close(): Promise<void> }>;
}

export interface ArchiveContext {
  archiveBlob: Blob; // the current archive as a Blob (materialized to bytes only on save-back)
  path: string; // this entry's path inside the archive
  parentName: string; // the archive's filename (for saving)
  parentHandle: FsHandle | null; // the archive's file handle, for in-place save on the web
  lock?: ArchiveLock; // a password-protected archive: read and written back with its password
  /** Android: the archive's own document, and whether it was opened with a write grant. */
  parentNativeUri?: string | null;
  parentNativeWritable?: boolean;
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
  /** Holds secrets (a password vault). */
  secret?: boolean;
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
  /** Opened with its password: kept out of recovery copies and history, locked again on save. */
  lock?: FileLock;
  /** The archive or file set it came from, for stepping to the previous / next file. */
  siblings?: SiblingLink;
  /** The user agreed to save although the format drops part of the document (editor saveWarnings). */
  lossAccepted?: boolean;
  /** Binary documents: the bytes the editor was mounted with, reused when it is parked unedited. */
  srcBinary?: Uint8Array | null;
  /** The editor reported a change since mount (saved or not): parking must export its bytes. */
  touched?: boolean;
  /** Content changes since this editor mounted, including remote edits. */
  revision?: number;
}

/** A file opened with its password: saving locks it again with the same one. */
export interface FileLock {
  relock(plain: Uint8Array): Promise<Uint8Array>;
}

/** Where an opened document saves back to, known before it mounts. */
export interface SessionLinks {
  archive?: ArchiveContext;
  nativeUri?: string | null;
  nativeWritable?: boolean;
  lock?: FileLock;
  siblings?: SiblingLink;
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
    lock: s.lock,
    siblings: s.siblings,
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

/** What mountDoc is asked to show. */
export interface MountOpts {
  text?: string;
  bytes?: Uint8Array | null;
  /** On-disk source for streaming binary viewers (archive), when bytes weren't loaded. */
  blob?: Blob | null;
  binary?: boolean;
  filename: string | null;
  encoding: TextEncoding;
  uri?: string | null;
  fileHandle?: FsHandle | null;
  formatId?: string | null;
  editorId?: string | null;
  mime?: string | null;
  gzipName?: string | null;
  srcBytes?: ArrayBuffer | null;
  recovered?: boolean;
  /** New document the user asked for. A blank plain text one is otherwise indistinguishable
      from the boot state, and the start screen comes straight back over it. */
  created?: boolean;
  /** Internal: this mount is already the safe fallback after a mount failure. */
  fallbackMount?: boolean;
  /** Internal: why the fallback was needed (the format that failed and its error). */
  readFailure?: { format: string; message: string };
  /** A view switch within the same document (keeps other editors alive for undo): what it keeps. */
  carry?: SessionCarry;
  /** Where the document saves back to (archive entry, Android document). */
  links?: SessionLinks;
  /** The session id to restore under (crash recovery). */
  sessionId?: string;
  /** Crash recovery of a file too large to hold: the edits to put back over it (see EditorInstance.recoveryEdits). */
  restoreEdits?: unknown;
  /** Opens as unsaved work. */
  startDirty?: boolean;
  /** Text documents: the on-disk baseline, when it differs from the text shown (a parked document). */
  savedText?: string;
  /** The file's line ending, when the text given has lost it (an editor that writes LF). */
  lineEnding?: LineEnding;
  /** Per-document editor options chosen at creation (e.g. richdoc pagination). */
  docOptions?: { paginated?: boolean };
  /** Remount even when a cached editor of the same id could be reused (theme change). */
  forceFresh?: boolean;
}

/** An archive the user drilled into, for the Back button. */
export interface NavSnapshot {
  binary: boolean;
  bytes?: Uint8Array;
  /** The archive's on-disk source, when it was opened by streaming (no full bytes). */
  blob?: Blob;
  text?: string;
  filename: string | null;
  formatId: string | null;
  mime?: string;
  encoding: TextEncoding;
  fileHandle: FsHandle | null;
}

/** Opened with a password: no copy of it goes to storage or to the version history. */
export function isPrivate(s: { lock?: FileLock; archive?: ArchiveContext; editor?: EditorInstance | null }): boolean {
  return !!s.lock || !!s.archive?.lock || !!s.editor?.unlockedWithPassword?.();
}
