import { encodeText, EncodingLoss, textLineEnding } from "../core/encoding";
import type { ParkedDoc } from "./doc-list";
import type { FsHandle, Session } from "./session";

/** A picker can return an existing file. Rejecting its name must leave it untouched. */
export async function pickDestination(
  pick: () => Promise<FsHandle>,
  rejectName: (name: string) => boolean,
): Promise<FsHandle | null> {
  const handle = await pick();
  return rejectName(handle.name) ? null : handle;
}

/** Capture the revision before even an asynchronous binary export starts. */
export function captureSave(s: Session) {
  const revision = s.revision;
  const text = s.binary ? "" : s.editor!.getText();
  // Some structured editors regenerate LF-only text (e.g. Markdown). Keep the
  // on-disk convention while comparing edits against the editor's own string.
  let diskText = text;
  let encoding = s.encoding;
  let source: ArrayBuffer | undefined;
  return {
    text,
    textBytes(allowUtf8: () => boolean) {
      // Preserve even ambiguous byte sequences on an untouched file.
      if (s.srcBytes && text === s.lastSavedText && !s.dirty) return new Uint8Array(s.srcBytes);
      if (s.editorId !== "codemirror" && (s.lineEnding === "crlf" || s.lineEnding === "cr")
          && textLineEnding(text) === "lf") {
        diskText = text.replace(/\n/g, s.lineEnding === "crlf" ? "\r\n" : "\r");
      }
      let bytes: Uint8Array<ArrayBuffer>;
      try {
        bytes = encodeText(diskText, encoding);
      } catch (error) {
        if (!(error instanceof EncodingLoss)) throw error;
        if (!allowUtf8()) return null;
        encoding = { label: "utf-8", bom: encoding.bom };
        bytes = encodeText(diskText, encoding);
      }
      source = bytes.buffer;
      return bytes;
    },
    // An unavailable export must never become an empty archive entry.
    binaryBytes: () => s.editor!.getBytes?.(),
    // Compare with the bytes actually sent. Undo during a write can even leave
    // the old baseline on screen, which now counts as an unsaved change.
    // `on` is a newer session for the same document, when it was switched away and back meanwhile.
    finish(on: Session = s) {
      if (!s.binary) {
        on.lastSavedText = text;
        on.encoding = encoding;
        on.lineEnding = textLineEnding(diskText);
        if (source && on.srcBytes) on.srcBytes = source;
      }
      const edited = revision !== s.revision || (on !== s && (on.revision ?? 0) > 0);
      on.dirty = edited && (on.binary || on.editor!.getText() !== text);
    },
    /** The document was switched away during the write: its kept copy takes the save. */
    finishKept(doc: ParkedDoc) {
      if (!s.binary) {
        doc.savedText = text;
        doc.encoding = encoding;
        if (source && doc.srcBytes) doc.srcBytes = source;
      }
      doc.dirty = revision !== s.revision && (doc.binary || doc.text !== text);
    },
  };
}

/** A second Save during a slow write must never race the first write to disk. */
const pending = new WeakMap<Session, Promise<void>>();
export async function serializedSave(s: Session, write: () => Promise<void>): Promise<void> {
  const previous = pending.get(s);
  const next = previous ? previous.then(() => { if (s.dirty) return write(); }) : write();
  pending.set(s, next);
  try {
    await next;
  } finally {
    if (pending.get(s) === next) pending.delete(s);
  }
}

/** A save of this document is still writing. */
export function saveInFlight(s: Session): boolean {
  return pending.has(s);
}

/** An Android write that broke off after the file was truncated: put back from a copy, or left partial. */
export function brokenWrite(e: unknown): "restored" | "partial" | null {
  const code = (e as { code?: unknown } | null)?.code;
  return code === "restored" || code === "partial" ? code : null;
}

/** Why a write failed, in the words the person can act on. `canChooseAgain`: the next Save asks where. */
export function saveFailureKey(e: unknown, canChooseAgain: boolean): "notify.saveFailed" | "notify.saveNoSpace" | "notify.saveRefused" | "notify.saveFileGone" | "notify.saveFailedKept" | "notify.saveIncomplete" {
  const broken = brokenWrite(e);
  if (broken) return broken === "restored" ? "notify.saveFailedKept" : "notify.saveIncomplete";
  const name = (e as { name?: unknown } | null)?.name;
  if (name === "QuotaExceededError") return "notify.saveNoSpace";
  if (!canChooseAgain) return "notify.saveFailed";
  if (name === "NotAllowedError" || name === "NoModificationAllowedError") return "notify.saveRefused";
  if (name === "NotFoundError") return "notify.saveFileGone";
  return "notify.saveFailed";
}
