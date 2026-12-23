import { gzipAsync } from "../core/zip";
import { archiveLocks } from "../core/archive-locks";
import { NoDocumentCreatorError, type PickedDocument } from "../core/platform";
import type { NewRecent } from "../core/recent-files";
import type { EventBus } from "../core/types";
import type { ParkedDoc } from "./doc-list";
import { archiveDestination, entryBytes, usableExport, withEntry } from "./archive-save";
import { brokenWrite, captureSave, pickDestination, saveFailureKey, serializedSave } from "./save";
import type { ArchiveContext, FsHandle, NavSnapshot, Session, SessionLinks } from "./session";

/** What saving needs from the app and the platform, passed in so it can be tested on its own. */
export interface SaveDeps {
  /** The document on screen now: every await is followed by a check that it is still the one. */
  session(): Session | null;
  navTop(): NavSnapshot | undefined;
  diskChanges: {
    beforeSave(s: Session): Promise<"save" | "copy" | "cancel">;
    note(s: Session): Promise<unknown>;
  };
  docList: { get(id: string): ParkedDoc | undefined; changed(): void };
  store: { remove(id: string): Promise<unknown> };
  events: Pick<EventBus, "emit" | "runHook">;
  isNative(): boolean;
  /** The browser save picker, bound to the window, when there is one. */
  savePicker(): ((opts?: { suggestedName?: string }) => Promise<FsHandle>) | undefined;
  prompt(message: string, value: string): string | null;
  confirm(message: string): boolean;
  chooseBetween(title: string, body: string, first: string, second: string, cancel?: string): Promise<"first" | "second" | null>;
  refuseWrongType(s: Session, name: string): boolean;
  suggestedName(): string;
  saveNative(s: Session, bytes: Uint8Array | Blob, name: string, inPlace: boolean): Promise<boolean>;
  officeHistoryBytes(s: Session, bytes?: Uint8Array | null): Uint8Array | undefined;
  reopenDocumentNative(uri: string): Promise<PickedDocument | null>;
  createDocumentNative(name: string, mime: string): Promise<PickedDocument | null>;
  saveBytesNative(bytes: Uint8Array | Blob, name: string): Promise<boolean>;
  writeDocumentNative(uri: string, bytes: Uint8Array | Blob): Promise<void>;
  deleteDocumentNative(uri: string): Promise<void>;
  downloadBytes(bytes: Uint8Array | Blob, name: string): void;
  rememberRecent(entry: NewRecent): Promise<void>;
  openBuffer(buffer: ArrayBuffer, filename: string, scheme: string, handle: FsHandle | null, mime?: string, gzipName?: string | null, links?: SessionLinks): Promise<boolean>;
  fingerprint(content: Blob): Promise<string>;
  contentSaved(sessionId: string, fp: string): void;
  scheduleAutosave(): void;
  updateUI(): void;
  setStatus(message: string): void;
  error(message: string): void;
  t(key: string, vars?: Record<string, string>): string;
}

export function saveFlow(deps: SaveDeps) {
  async function saveFile(): Promise<void> {
    // The session this save is for, whatever opens while it awaits.
    const s = deps.session();
    if (!s?.editor) return;
    await serializedSave(s, () => writeSession(s));
  }

  async function writeSession(s: Session): Promise<void> {
    if (s !== deps.session() || !s.editor) return;
    const convert = s.editor.saveConverts?.() ?? null;
    if (convert) {
      await saveConverted(convert);
      return;
    }
    const loss = await askLossySave(s);
    if (loss === "cancel" || s !== deps.session()) return;
    // A copy goes to a new file the person picks; the original is not written.
    let asCopy = loss === "copy";
    if (s.archive) {
      await saveIntoArchive(s.archive);
      return;
    }
    // A vault merges what changed on disk itself (takeDisk below).
    if (!asCopy && !s.editor.takeDisk) {
      const changed = await deps.diskChanges.beforeSave(s);
      if (changed === "cancel" || s !== deps.session()) return;
      asCopy = changed === "copy";
    }

    // A browser writes back only to a file it handed us a handle for. Without one (uploaded,
    // shared, or newly created) ask where to put it, and keep the handle so later saves write
    // there. Asked before the document is serialized, because the picker needs the click and
    // serializing a large document can outlast it.
    let chosen: FsHandle | null = null;
    if (!deps.isNative() && (asCopy || !s.fileHandle?.createWritable) && deps.savePicker()) {
      try {
        chosen = await pickDestination(
          () => deps.savePicker()!({ suggestedName: s.filename || deps.suggestedName() }),
          (name) => deps.refuseWrongType(s, name),
        );
        if (!chosen) return;
      } catch (e) {
        if ((e as DOMException)?.name === "AbortError") return; // dismissed: not a save
        console.error("save-as picker failed, falling back to a download", e);
      }
      if (s !== deps.session()) return;
    }

    // Serializing the document (getBytes / getText / encodeText / gzip) and writing it out
    // both run under one try: an editor whose export throws must surface an error, not fail
    // silently and leave the user re-clicking Save on a document that never gets written.
    let snapshot: ReturnType<typeof captureSave>;
    let historyBytes: Uint8Array | undefined;
    try {
      let bytes: Uint8Array | Blob;
      let rewritten: File | null = null;
      // A vault that changed on disk meanwhile (a synced folder) is merged, never written over.
      const onDisk = async (): Promise<Uint8Array | null> => {
        if (asCopy) return null;
        const file = deps.isNative() ? (s.nativeUri && s.nativeWritable ? (await deps.reopenDocumentNative(s.nativeUri))?.file : undefined) : chosen ? undefined : await s.fileHandle?.getFile();
        return file ? new Uint8Array(await file.arrayBuffer()) : null;
      };
      await s.editor.commitPending?.();
      if (s.editor.takeDisk) {
        const disk = await onDisk();
        if (disk?.length && !(await s.editor.takeDisk(disk))) return;
      }
      if (s !== deps.session()) return;
      snapshot = captureSave(s);
      if (s.binary && s.editor.getBlob) {
        // Too large to hold: the file's unchanged parts and the edits, written out as they are read.
        bytes = await s.editor.getBlob();
      } else if (s.binary) {
        const b = await snapshot.binaryBytes();
        if (!usableExport(b, true)) {
          deps.error(deps.t("notify.cannotSave"));
          return;
        }
        historyBytes = deps.officeHistoryBytes(s, b);
        bytes = s.lock ? await s.lock.relock(b) : b;
      } else {
        const savedText = snapshot.text;
        const ctx = await deps.events.runHook("beforeSave", {
          sessionId: s.id,
          text: savedText,
          cancel: false,
        });
        if (ctx.cancel) return;
        const encoded = snapshot.textBytes(() => confirmUtf8(s.encoding.label));
        if (!encoded) return;
        bytes = encoded;
      }

      // A document that never had a name: ask for one (with the format's extension), so a
      // new DOCX/XLSX/PDF doesn't download binary bytes as "untitled.txt".
      // Both save sheets ask for the name themselves, so the prompt is for neither.
      const inPlace = !asCopy && !!(s.nativeUri && s.nativeWritable);
      const willAskNatively = (deps.isNative() && !inPlace) || !!chosen;
      if (!s.filename) {
        if (willAskNatively) {
          s.filename = deps.suggestedName();
        } else {
          const input = deps.prompt(deps.t("app.saveAsPrompt"), deps.suggestedName());
          if (input === null) return; // cancelled: don't save
          if (deps.refuseWrongType(s, input.trim())) return;
          s.filename = input.trim() || deps.suggestedName();
        }
        deps.updateUI();
      }
      let name = s.filename;
      if (s.gzipName) {
        // Opened from a gzip wrapper: write back compressed, under the original .gz name.
        bytes = bytes instanceof Blob ? await new Response(bytes.stream().pipeThrough(new CompressionStream("gzip"))).blob() : await gzipAsync(bytes);
        name = s.gzipName;
      }
      const handle = asCopy ? null : s.fileHandle;
      if (deps.isNative()) {
        // A document opened with a write grant is saved in place. Anything else (a new
        // document, a read-only provider, a file manager that granted only reading) asks
        // where to put it, and saves in place from then on.
        if (!(await deps.saveNative(s, bytes, name, inPlace))) return;
      } else if (chosen || handle?.createWritable) {
        const target = chosen ?? handle!;
        const w = await target.createWritable();
        await w.write(bytes);
        await w.close();
        // Written over in place: the editor's snapshot of the old file can no longer be read.
        if (!chosen && s.editor.savedBlob) {
          rewritten = await handle!.getFile();
          s.editor.savedBlob(rewritten);
        }
        if (chosen) {
          s.fileHandle = chosen as unknown as FsHandle;
          s.filename = chosen.name;
          void deps.rememberRecent({ kind: "handle", name: chosen.name, handle: chosen });
        }
      } else {
        deps.downloadBytes(bytes, name);
      }
      // Saved somewhere the editor reads nothing back from: it notes this version as the saved one.
      if (s.editor.savedBlob && !rewritten) s.editor.savedBlob(null);
      if (s.editor.savedToDisk && bytes instanceof Uint8Array) {
        const back = deps.isNative() ? await onDisk() : s.fileHandle ? new Uint8Array(await (await s.fileHandle.getFile()).arrayBuffer()) : null;
        if (back && (back.length !== bytes.length || back.some((x, i) => x !== bytes[i]))) throw new Error("the saved file does not match");
        s.editor.savedToDisk(bytes);
      }
      // What is on disk now is ours: later saves compare with it.
      if (s.fileHandle || s.nativeUri) void deps.diskChanges.note(s);
      // The file on disk changed: the reading position now goes with the new content.
      if (s.fileHandle || s.nativeUri) void deps.fingerprint(rewritten ?? new Blob([bytes as BlobPart])).then((fp) => deps.contentSaved(s.id, fp));
    } catch (e) {
      console.error("save failed", e);
      const key = saveFailureKey(e, !deps.isNative() && !!deps.savePicker() && !!s.fileHandle);
      // Refused or gone: forget the file, so the next Save asks where to put it.
      if (key === "notify.saveRefused" || key === "notify.saveFileGone") s.fileHandle = null;
      // Put back or cut short by our own write: not another app's change.
      if (brokenWrite(e)) void deps.diskChanges.note(s);
      deps.error(deps.t(key));
      return;
    }

    if (s !== deps.session()) {
      savedAfterSwitch(s, snapshot, historyBytes);
      return;
    }
    snapshot.finish();
    if (!s.dirty) deps.events.emit("documentSaved", { sessionId: s.id, uri: s.uri ?? "download", historyBytes });
    deps.scheduleAutosave();
    deps.updateUI();
    deps.setStatus(deps.t(s.dirty ? "app.unsavedChanges" : "status.saved"));
  }

  /**
   * The file was written after its document left the screen. The copy in Previous documents, or
   * the document itself when it was brought back meanwhile, must not keep claiming unsaved edits.
   */
  function savedAfterSwitch(s: Session, snapshot: ReturnType<typeof captureSave>, historyBytes: Uint8Array | undefined, announce = true): void {
    const back = deps.session()?.id === s.id ? deps.session() : null;
    const kept = back ? undefined : deps.docList.get(s.id);
    if (back) snapshot.finish(back);
    else if (kept) {
      snapshot.finishKept(kept);
      deps.docList.changed();
      if (!kept.dirty) void deps.store.remove(kept.id).catch(() => undefined); // no recovery copy of a saved file
    }
    const clean = back ? !back.dirty : !!kept && !kept.dirty;
    if (clean && announce) deps.events.emit("documentSaved", { sessionId: s.id, uri: s.uri ?? "download", historyBytes });
    if (back) {
      deps.scheduleAutosave();
      deps.updateUI();
    }
  }

  /**
   * Save a document whose own format this view never writes (a spreadsheet read from an XML or web page
   * export) as a new file, then carry on in that file. The original stays as it was.
   */
  async function saveConverted(target: { ext: string; mime: string; notice: string | null }): Promise<void> {
    const current = deps.session();
    const editor = current?.editor;
    if (!current || !editor) return;
    const name = `${(current.filename || deps.t("app.untitled")).replace(/\.[^./]*$/, "")}${target.ext}`;
    if (target.notice && !current.lossAccepted) {
      if (!deps.confirm(deps.t("app.convertSaveConfirm", { notice: target.notice, name }))) return;
      current.lossAccepted = true;
    }
    // Asked before serializing, as saveFile does: the picker needs the click.
    let chosen: FsHandle | null = null;
    if (!deps.isNative() && deps.savePicker()) {
      try {
        chosen = await deps.savePicker()!({ suggestedName: name });
      } catch (e) {
        if ((e as DOMException)?.name === "AbortError") return;
        console.error("save-as picker failed, falling back to a download", e);
      }
    }
    if (current !== deps.session()) return;
    await editor.commitPending?.(); // before the revision is taken: committing is a change
    if (current !== deps.session()) return;
    const revision = current.revision;
    let bytes: Uint8Array | undefined;
    let picked: PickedDocument | null = null;
    try {
      bytes = await editor.getBytes?.();
      if (!bytes) {
        deps.error(deps.t("notify.cannotSave"));
        return;
      }
      if (deps.isNative()) {
        try {
          picked = await deps.createDocumentNative(name, target.mime);
        } catch (e) {
          if (!(e instanceof NoDocumentCreatorError)) throw e;
          await deps.saveBytesNative(bytes, name);
          return;
        }
        if (!picked) return;
        await deps.writeDocumentNative(picked.uri, bytes);
      } else if (chosen) {
        const w = await chosen.createWritable();
        await w.write(bytes);
        await w.close();
      } else {
        deps.downloadBytes(bytes, name);
      }
    } catch (e) {
      console.error("save failed", e);
      deps.error(deps.t(saveFailureKey(e, false)));
      return;
    }
    // Never replace newer work with the exported copy.
    if (current !== deps.session() || current.revision !== revision) return;
    const savedName = picked?.name ?? chosen?.name ?? name;
    const copy = bytes.slice();
    const links = picked ? { nativeUri: picked.uri, nativeWritable: true } : undefined;
    const reopened = await deps.openBuffer(copy.buffer as ArrayBuffer, savedName, chosen ? "fs" : "upload", chosen, target.mime, null, links);
    if (reopened && picked) {
      void deps.rememberRecent({ kind: "android", name: picked.name, uri: picked.uri, key: picked.key });
    } else if (chosen) {
      void deps.rememberRecent({ kind: "handle", name: chosen.name, handle: chosen });
    }
    deps.setStatus(deps.t("status.savedAs", { name: savedName }));
  }

  function confirmUtf8(label: string): boolean {
    const warning = deps.t("status.encodingUtf8");
    if (label === "utf-8") return deps.confirm(deps.t("app.lossySaveConfirm", { warnings: warning }));
    return deps.confirm(warning + "\n\n" + deps.t("app.save") + " (" + label + " → UTF-8)?");
  }

  /**
   * Before an edited document is written in a format that drops some of it: ask, once per document,
   * offering a copy that leaves the original file as it is. An archive entry has no copy to offer.
   */
  async function askLossySave(s: Session): Promise<"save" | "copy" | "cancel"> {
    if (!s.dirty || s.lossAccepted) return "save";
    const warnings = s.editor?.saveWarnings?.() ?? [];
    if (!warnings.length) return "save";
    if (s.archive) {
      if (!deps.confirm(deps.t("app.lossySaveConfirm", { warnings: warnings.join("\n") }))) return "cancel";
      s.lossAccepted = true;
      return "save";
    }
    const answer = await deps.chooseBetween(deps.t("app.lossyTitle"), deps.t("app.lossyBody", { warnings: warnings.join("\n") }), deps.t("app.lossyCopy"), deps.t("app.lossyAnyway"));
    if (!answer) return "cancel";
    s.lossAccepted = true;
    return answer === "first" ? "copy" : "save";
  }


  // Saving an archive entry rebuilds the archive with the edited entry and writes the whole
  // archive back (in place via the handle on the web, else share/download).
  /** An archive with no write grant on Android: the person picks where it goes, and later saves go there.
   *  False when cancelled (the edit stays unsaved). An older app with no document creator shares a copy. */
  async function saveArchiveAsNative(a: ArchiveContext, bytes: Uint8Array): Promise<boolean> {
    let picked: PickedDocument | null;
    try {
      picked = await deps.createDocumentNative(a.parentName, "application/octet-stream");
    } catch (e) {
      if (e instanceof NoDocumentCreatorError) return deps.saveBytesNative(bytes, a.parentName);
      throw e;
    }
    if (!picked) return false;
    try {
      await deps.writeDocumentNative(picked.uri, bytes);
    } catch (e) {
      void deps.deleteDocumentNative(picked.uri); // created empty by the sheet
      throw e;
    }
    a.parentNativeUri = picked.uri;
    a.parentNativeWritable = true;
    a.parentName = picked.name;
    return true;
  }

  async function saveIntoArchive(a: ArchiveContext): Promise<void> {
    const s = deps.session();
    if (!s?.editor) return;
    const top = deps.navTop();
    let snapshot: ReturnType<typeof captureSave>;
    let entryData: Uint8Array;
    try {
      await s.editor.commitPending?.();
      snapshot = captureSave(s);
      const lock = s.lock;
      const plainEntry = s.binary
        ? await snapshot.binaryBytes()
        : snapshot.textBytes(() => confirmUtf8(s.encoding.label));
      if (plainEntry === null) return;
      if (!usableExport(plainEntry, s.binary)) {
        deps.error(deps.t("notify.cannotSave"));
        return;
      }
      entryData = await entryBytes(a.path, lock && plainEntry.length ? await lock.relock(new Uint8Array(plainEntry)) : plainEntry, !!s.gzipName);
    } catch (e) {
      console.error("serialize archive entry failed", e);
      deps.error(deps.t("notify.saveFailed"));
      return;
    }
    let newArchive: Uint8Array;
    try {
      // Re-packing needs every entry, so the archive is materialized here (only on save-back, not on browse).
      const repacked = await withEntry(new Uint8Array(await a.archiveBlob.arrayBuffer()), a.path, entryData, a.lock);
      if (!repacked) {
        deps.error(deps.t("notify.archiveNotWritable", { name: a.parentName })); // the entry can still be downloaded
        return;
      }
      newArchive = repacked;
    } catch (e) {
      console.error("re-pack archive failed", e);
      deps.error(deps.t("notify.saveFailed"));
      return;
    }
    try {
      const where = archiveDestination(a, deps.isNative());
      if (where === "original") {
        await deps.writeDocumentNative(a.parentNativeUri!, newArchive);
      } else if (where === "ask") {
        if (!(await saveArchiveAsNative(a, newArchive))) return;
      } else if (where === "handle") {
        const w = await a.parentHandle!.createWritable();
        await w.write(newArchive);
        await w.close();
      } else {
        deps.downloadBytes(newArchive, a.parentName);
      }
    } catch (e) {
      console.error("archive save failed", e);
      deps.error(deps.t(saveFailureKey(e, false)));
      return;
    }
    // Keep the archive + the back-target current so a later edit or "back" sees it.
    const updated = new Blob([newArchive as BlobPart]);
    a.archiveBlob = updated;
    // The listing read the old archive: stepping back to this entry must show what was saved.
    if (s.siblings?.set.kind === "archive") s.siblings.set.written.set(a.path, entryData);
    if (a.lock) archiveLocks.set(updated, a.lock);
    if (top?.binary) {
      top.blob = updated;
      top.bytes = undefined;
    }
    if (s !== deps.session()) {
      savedAfterSwitch(s, snapshot, undefined, false);
      return;
    }
    snapshot.finish();
    deps.scheduleAutosave();
    deps.updateUI();
    deps.setStatus(s.dirty ? deps.t("app.unsavedChanges") : deps.t("status.savedToArchive", { name: a.parentName }));
  }

  return { saveFile, writeSession, askLossySave, saveIntoArchive };
}
