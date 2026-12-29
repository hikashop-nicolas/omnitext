// The Workspace tools and editors reach the open document through.
import { decodeBytes } from "../core/encoding";
import type { Workspace } from "../core/types";
import { t } from "../i18n";
import { carryOver, isPrivate, type ArchiveContext, type FsHandle, type MountOpts, type NavSnapshot, type SessionLinks } from "./session";
import { archiveSiblings, type SiblingLink } from "./siblings";
import { state } from "./state";

/** The shell operations the workspace is built on. */
export interface Shell {
  mountDoc(opts: MountOpts): Promise<boolean>;
  openBuffer(buffer: ArrayBuffer, filename: string, scheme: string, handle: FsHandle | null, mime?: string, gzipName?: string | null, links?: SessionLinks): Promise<boolean>;
  /** Opens a file read from disk (a large archive entry unpacked to a temporary file). */
  openLocalFile(file: File, scheme: string, handle: FsHandle | null, links?: SessionLinks): Promise<boolean>;
  changeEditor(editorId: string, opts: { remember?: boolean }): Promise<void>;
  confirmDiscard(): boolean;
  print(): void;
  exportFile(name: string, bytes: Uint8Array): void;
  /** Drop a document's crash-recovery copy. */
  forget(sessionId: string): Promise<void>;
  /** Remember the archive an entry was opened from, for the Back button. */
  pushNav(snapshot: NavSnapshot): void;
  updateUI(): void;
  setStatus(msg: string): void;
  scheduleAutosave(): void;
}

export function createWorkspace(shell: Shell): Workspace {
  return {
    getActiveDocument() {
      const s = state.session;
      if (!s?.editor) return null;
      return {
        sessionId: s.id,
        key: s.uri ?? s.id,
        uri: s.uri,
        filename: s.filename,
        formatId: s.formatId,
        text: s.binary ? "" : s.editor.getText(),
        binary: s.binary,
        readOnly: s.readOnly,
        secret: !!s.secret || isPrivate(s),
        dirty: !!s.dirty,
        editorId: s.editorId ?? null,
      };
    },
    activeCollabBinding() {
      return state.session?.editor?.collab?.() ?? null;
    },
    async useEditor(editorId: string) {
      await shell.changeEditor(editorId, { remember: false });
    },
    closeActive() {
      // Deleting the crash-recovery snapshot is the part that makes this a close rather
      // than a hide: without it a reload brings the document straight back.
      const id = state.session?.id;
      void (async () => {
        if (id) await shell.forget(id).catch(() => undefined);
        await shell.mountDoc({ text: "", filename: null, encoding: { label: "utf-8", bom: false } });
      })();
    },
    async getActiveBytes() {
      const s = state.session;
      if (!s?.editor || !s.binary) return null;
      return (await s.editor.getBytes?.()) ?? null;
    },
    async getCollabBase() {
      const s = state.session;
      if (!s?.editor || !s.binary) return null;
      return (await s.editor.collabBase?.()) ?? (await s.editor.getBytes?.()) ?? null;
    },
    openActiveAsText() {
      if (!state.session?.editor || !state.session.binary) return;
      void (async () => {
        const bytes = (await state.session?.editor?.getBytes?.()) ?? null;
        const s = state.session;
        if (!bytes || !s) return;
        const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        const decoded = decodeBytes(buf);
        const mounted = await shell.mountDoc({
          text: decoded.text,
          filename: s.filename,
          encoding: decoded.encoding,
          uri: s.uri,
          fileHandle: s.fileHandle,
          gzipName: s.gzipName,
          srcBytes: buf,
          links: carryOver(s),
        });
        if (mounted && decoded.lossyOnSave) shell.setStatus(t("status.encodingUtf8"));
      })();
    },
    getActiveState() {
      return state.session?.editor?.getState?.() ?? null;
    },
    countActiveStateChanges(snap) {
      return state.session?.editor?.countStateChanges?.(snap) ?? null;
    },
    setActiveState(snap) {
      const s = state.session;
      if (!s?.editor?.setState || !snap) return;
      // Restore happens in place (the editor re-renders the pristine doc and replays the edits);
      // mark dirty since the restored state differs from what is on disk.
      s.editor.setState(snap);
      s.dirty = true;
      shell.updateUI();
    },
    setActiveBytes(bytes) {
      const s = state.session;
      if (!s?.editor || !s.binary) return;
      // Remount from the restored bytes: unsaved, since they differ from what is on disk.
      void shell.mountDoc({
        bytes,
        binary: true,
        filename: s.filename,
        encoding: s.encoding,
        uri: s.uri,
        fileHandle: s.fileHandle,
        formatId: s.formatId,
        editorId: s.editorId,
      }).then(() => {
        if (!state.session?.editor) return;
        state.session.dirty = true;
        shell.updateUI();
      });
    },
    setActiveText(text) {
      const s = state.session;
      if (!s?.editor) return;
      const prevSaved = s.lastSavedText; // keep the on-disk baseline so restore is dirty
      void shell.mountDoc({
        text,
        filename: s.filename,
        encoding: s.encoding,
        uri: s.uri,
        fileHandle: s.fileHandle,
        formatId: s.formatId,
        editorId: s.editorId,
      }).then(() => {
        const now = state.session;
        if (!now?.editor) return;
        now.lastSavedText = prevSaved;
        now.dirty = now.editor.getText() !== prevSaved;
        shell.updateUI();
        shell.scheduleAutosave();
      });
    },
    openFile(name, bytes, mime, archivePath, archiveLock, entries) {
      // An archive entry remembers its archive: Save writes back into it, Back returns to it.
      void (async () => {
        let archive: ArchiveContext | undefined;
        let siblings: SiblingLink | undefined;
        const s = state.session;
        if (archivePath && s?.editor && s.binary) {
          // Prefer the streaming source; an in-memory (nested) archive has only its bytes.
          const archiveBlob = s.blob ?? new Blob([((await s.editor.getBytes?.()) ?? new Uint8Array()) as BlobPart]);
          archive = {
            archiveBlob,
            path: archivePath,
            parentName: s.filename ?? "archive",
            parentHandle: s.fileHandle,
            ...(s.nativeUri ? { parentNativeUri: s.nativeUri, parentNativeWritable: !!s.nativeWritable } : {}),
            ...(archiveLock ? { lock: archiveLock } : {}),
          };
          shell.pushNav({ binary: true, blob: archiveBlob, filename: s.filename, formatId: s.formatId, encoding: s.encoding, fileHandle: s.fileHandle });
          if (entries) siblings = archiveSiblings(entries.names, entries.read, archivePath, entries.open);
        }
        const links = archive ? { archive, ...(siblings ? { siblings } : {}) } : undefined;
        if (bytes instanceof Uint8Array) {
          const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
          await shell.openBuffer(buf, name, "archive", null, mime, null, links);
        } else await shell.openLocalFile(bytes instanceof File ? bytes : new File([bytes], name, mime ? { type: mime } : {}), "archive", null, links);
      })();
    },
    // An editor produced a derived document (e.g. sheetedit's CSV-to-XLSX conversion).
    openDerived(name, bytes, mime) {
      if (!name || !bytes || !shell.confirmDiscard()) return;
      const copy = bytes.slice();
      void shell.openBuffer(copy.buffer as ArrayBuffer, name, "upload", null, mime);
    },
    print: () => shell.print(),
    // A queue plays one file after another inside one document: the title is the one playing.
    setTitle(title) {
      if (!title || !state.session) return;
      state.session.filename = title;
      shell.updateUI();
    },
    exportFile: (name, bytes) => shell.exportFile(name, bytes),
  };
}
