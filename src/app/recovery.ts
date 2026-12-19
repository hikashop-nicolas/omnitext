import type { DocSnapshot } from "../core/session-store";
import type { ParkedDoc } from "./doc-list";
import { isPrivate, type Session } from "./session";

// What crash recovery stores for a document: the one on screen, or one kept in Previous documents.

/**
 * The open document's recovery copy. Null when there is nothing to store (a file opened with its
 * password, an export that gave nothing); "reverted" when a deferred comparison finds the text
 * back at the saved version, so the caller clears the unsaved mark and drops the stored copy.
 */
export async function sessionSnapshot(s: Session, now = Date.now()): Promise<DocSnapshot | "reverted" | null> {
  if (!s.editor || isPrivate(s)) return null;
  const base = {
    id: s.id,
    uri: s.uri,
    filename: s.filename,
    formatId: s.formatId,
    encoding: s.encoding,
    updatedAt: now,
    nativeUri: s.nativeUri ?? null,
    nativeWritable: !!s.nativeWritable,
  };
  if (s.editor.recoveryEdits) {
    // Only the edits are stored; without a way back to the file they could not be put back.
    const edits = s.editor.recoveryEdits();
    const handle = typeof FileSystemFileHandle === "function" && s.fileHandle instanceof FileSystemFileHandle ? s.fileHandle : null;
    // Every edit undone: nothing to keep, and nothing unsaved.
    if (edits === null) return "reverted";
    if (!edits || (!handle && !s.nativeUri)) return null;
    return { ...base, text: "", binary: true, mime: s.mime, edits, fileHandle: handle };
  }
  if (!s.binary) {
    const text = s.editor.getText();
    // Edits are immediately dirty. A revert in a large tree clears the dot here, where the text is at hand.
    if (s.editor.deferTextComparison && s.touched && text === s.lastSavedText) return "reverted";
    return { ...base, text, lineEnding: s.lineEnding };
  }
  const bytes = await s.editor.getBytes?.();
  if (!bytes) return null;
  return { ...base, text: "", bytes, binary: true, mime: s.mime };
}

/** A kept document's recovery copy, or null when it has nothing unsaved to keep. */
export async function parkedSnapshot(doc: ParkedDoc, now = Date.now()): Promise<DocSnapshot | null> {
  // A file opened with its password never lands unlocked in storage.
  if (!doc.dirty || doc.private) return null;
  const base: DocSnapshot = {
    id: doc.id,
    uri: doc.uri,
    filename: doc.filename,
    formatId: doc.formatId,
    encoding: doc.encoding,
    updatedAt: now,
    nativeUri: doc.links.nativeUri ?? null,
    nativeWritable: !!doc.links.nativeWritable,
    text: doc.text ?? "",
    lineEnding: doc.lineEnding,
    parked: true,
  };
  if (!doc.binary) return base;
  if (!doc.content) return null;
  return { ...base, text: "", binary: true, mime: doc.mime, bytes: new Uint8Array(await doc.content.arrayBuffer()) };
}
