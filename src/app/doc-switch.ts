import type { DocSnapshot } from "../core/session-store";
import type { EditorInstance, ViewPosition } from "../core/types";
import { worthKeeping, type DocList, type ParkedDoc } from "./doc-list";
import type { LiveEditor } from "./mount";
import { parkedSnapshot } from "./recovery";
import { isPrivate, type MountOpts, type NavSnapshot, type Session } from "./session";
import { state } from "./state";

/** What Previous documents needs from the app, passed in so it can be tested on its own. */
export interface DocSwitchDeps {
  docList: DocList;
  /** The live editors of the document on screen (see mounter). */
  live: { get(id: string): LiveEditor | undefined; delete(id: string): unknown; disposeAll(): void };
  mountDoc(opts: MountOpts): Promise<boolean>;
  store: { save(snap: DocSnapshot, asLatest: boolean): Promise<void>; remove(id: string): Promise<unknown>; parked(): Promise<DocSnapshot[]> };
  /** The Back trail of the document on screen, changed in place. */
  navStack: NavSnapshot[];
  updateBackBtn(): void;
  scheduleAutosave(): void;
  confirm(message: string): boolean;
  error(message: string): void;
  t(key: string, vars?: Record<string, string>): string;
}

export function docSwitch(deps: DocSwitchDeps) {
  // Above 0 while an open the user asked for runs: the document it replaces is kept, not dropped.
  let keepDepth = 0;
  let keepNav: NavSnapshot[] = [];
  // An edited binary editor waits here, hidden, while its bytes are exported.
  const parkHolder = document.createElement("div");
  parkHolder.hidden = true;
  document.body.appendChild(parkHolder);

  /** Run an open that keeps the current document in Previous documents instead of discarding it. */
  async function keepingCurrent<T>(fn: () => Promise<T>): Promise<T | undefined> {
    const s = state.session;
    // Edits held only inside the editor (a sheet read from an export) have no text to keep.
    if (s?.dirty && s.editor?.saveConverts?.()) {
      if (!confirmDiscard()) return undefined;
      return fn();
    }
    keepDepth++;
    keepNav = deps.navStack.slice();
    try {
      return await fn();
    } finally {
      keepDepth--;
    }
  }

  /** The editor's position, or null when it cannot say (hidden, or it throws). */
  function safePosition(editor: EditorInstance): ViewPosition | null {
    try {
      return editor.getPosition?.() ?? null;
    } catch {
      return null;
    }
  }

  /** Serialise the outgoing document into the list and let its editor go; false when there is nothing to keep. */
  function park(prev: Session): boolean {
    const live = prev.editorId ? deps.live.get(prev.editorId) : undefined;
    const instance = prev.editor;
    if (!live || !instance || !worthKeeping(prev)) return false;
    deps.live.delete(prev.editorId!);
    deps.live.disposeAll(); // its other views
    const doc: ParkedDoc = {
      id: prev.id,
      filename: prev.filename,
      formatId: prev.formatId,
      editorId: prev.editorId,
      encoding: prev.encoding,
      uri: prev.uri,
      fileHandle: prev.fileHandle,
      mime: prev.mime,
      gzipName: prev.gzipName,
      srcBytes: prev.srcBytes,
      lineEnding: prev.lineEnding,
      links: { archive: prev.archive, nativeUri: prev.nativeUri ?? null, nativeWritable: !!prev.nativeWritable, lock: prev.lock, siblings: prev.siblings },
      lossAccepted: prev.lossAccepted,
      binary: prev.binary,
      dirty: prev.dirty,
      nav: keepNav,
      ready: Promise.resolve(),
      parkedAt: Date.now(),
      private: isPrivate(prev),
      place: safePosition(instance),
    };
    const finish = (): void => {
      try {
        instance.dispose();
      } catch {
        /* ignore */
      }
      live.el.remove();
    };
    // An editor may have handed its buffer to a worker (detached, length 0): then export instead.
    const original = (): Blob | null => (prev.srcBinary?.byteLength ? new Blob([prev.srcBinary as BlobPart]) : null);
    if (!prev.binary) {
      doc.text = instance.getText();
      doc.savedText = prev.lastSavedText;
      finish();
    } else if (!prev.touched && (prev.blob || prev.srcBinary?.byteLength)) {
      if (prev.blob) doc.stream = prev.blob;
      else doc.content = original();
      finish();
    } else {
      // Edited (saved or not): export before the editor goes, kept hidden meanwhile.
      live.el.style.display = "none";
      parkHolder.appendChild(live.el);
      doc.ready = (async () => {
        try {
          await instance.commitPending?.();
          // Too large to hold: the file and its edits as one Blob of slices, reopened from it.
          if (instance.getBlob) {
            doc.stream = await instance.getBlob();
            return;
          }
          const bytes = await instance.getBytes?.();
          doc.content = bytes ? new Blob([bytes as BlobPart]) : original();
          if (!bytes) doc.stream = prev.blob;
        } catch (e) {
          console.error("keeping the document failed", e);
          doc.content = original();
          doc.stream = prev.blob;
          if (doc.dirty) deps.error(deps.t("notify.keepEditsFailed", { name: doc.filename ?? deps.t("app.untitled") }));
          doc.dirty = false;
          deps.docList.changed();
        } finally {
          finish();
        }
      })();
    }
    deps.docList.add(doc);
    if (doc.dirty) void doc.ready.then(() => saveParked(doc));
    return true;
  }

  /** Unsaved work in a kept document survives the app being killed (Android does that to background apps). */
  async function saveParked(doc: ParkedDoc): Promise<void> {
    if (!deps.docList.has(doc.id)) return;
    try {
      const snap = await parkedSnapshot(doc);
      if (snap) await deps.store.save(snap, false);
    } catch (e) {
      console.error("saving a kept document failed", e);
    }
  }

  /** Bring a kept document back on screen; the current one takes its place in the list. */
  async function switchToDoc(id: string): Promise<void> {
    const doc = deps.docList.get(id);
    if (!doc) return;
    await doc.ready;
    if (!deps.docList.take(id)) return; // closed meanwhile
    const common = {
      filename: doc.filename,
      encoding: doc.encoding,
      uri: doc.uri,
      fileHandle: doc.fileHandle,
      formatId: doc.formatId,
      editorId: doc.editorId,
      mime: doc.mime,
      gzipName: doc.gzipName,
      links: doc.links,
      sessionId: doc.id,
      startDirty: doc.dirty,
    };
    let opts: MountOpts;
    if (doc.binary) {
      const bytes = doc.content ? new Uint8Array(await doc.content.arrayBuffer()) : null;
      if (!bytes && !doc.stream) {
        deps.error(deps.t("notify.readFailed", { what: doc.filename ?? deps.t("notify.documentWord") }));
        return;
      }
      opts = { ...common, binary: true, bytes, blob: bytes ? null : (doc.stream ?? null) };
    } else {
      opts = { ...common, text: doc.text ?? "", savedText: doc.savedText, srcBytes: doc.srcBytes, lineEnding: doc.lineEnding };
    }
    const mounted = await keepingCurrent(() => deps.mountDoc(opts));
    if (!mounted) {
      deps.docList.add(doc, Infinity);
      return;
    }
    deps.navStack.splice(0, deps.navStack.length, ...doc.nav);
    deps.updateBackBtn();
    if (state.session) state.session.lossAccepted = doc.lossAccepted;
    // Back where the reader left it, when the same editor shows it again.
    if (doc.place && state.session?.editorId === doc.editorId) state.session.editor?.setPosition?.(doc.place);
    deps.scheduleAutosave(); // its recovery copy is the current document's again
  }

  /** Close a kept document, asking first when it has unsaved changes. */
  function closeKeptDoc(id: string): void {
    const doc = deps.docList.get(id);
    if (!doc) return;
    if (doc.dirty && !deps.confirm(deps.t("app.closeUnsavedConfirm", { name: doc.filename ?? deps.t("app.untitled") }))) return;
    deps.docList.take(id);
    void deps.store.remove(id).catch(() => undefined);
  }

  /** List again what a previous run kept unsaved. */
  async function relistKeptDocs(): Promise<void> {
    const snaps = await deps.store.parked().catch(() => [] as DocSnapshot[]);
    for (const s of snaps.sort((a, b) => a.updatedAt - b.updatedAt)) {
      if (s.id === state.session?.id || deps.docList.has(s.id)) continue;
      if (s.binary ? !s.bytes?.length : !s.text) continue;
      deps.docList.add({
        id: s.id,
        filename: s.filename,
        formatId: s.formatId,
        editorId: null,
        encoding: s.encoding,
        uri: s.uri,
        fileHandle: null,
        mime: s.mime ?? null,
        gzipName: null,
        srcBytes: null,
        links: s.nativeUri ? { nativeUri: s.nativeUri, nativeWritable: !!s.nativeWritable } : {},
        binary: !!s.binary,
        text: s.binary ? undefined : s.text,
        lineEnding: s.lineEnding,
        content: s.binary && s.bytes ? new Blob([s.bytes as BlobPart]) : null,
        dirty: true,
        nav: [],
        ready: Promise.resolve(),
        parkedAt: s.updatedAt,
      }, Infinity);
    }
  }

  // Replacing the current document (Open / New / drop / Back) must not silently discard
  // unsaved edits; beforeunload only covers leaving the page.
  function confirmDiscard(): boolean {
    if (!state.session?.dirty) return true;
    return deps.confirm(deps.t("app.discardConfirm"));
  }

  /** Close the document and return to the start screen. Its recovery copy goes too, or a reload would reopen it. */
  async function closeDocument(): Promise<void> {
    if (!confirmDiscard()) return;
    deps.navStack.length = 0;
    deps.updateBackBtn();
    const id = state.session?.id;
    if (id) await deps.store.remove(id).catch(() => undefined);
    await deps.mountDoc({ text: "", filename: null, encoding: { label: "utf-8", bom: false } });
  }

  return { keepingCurrent, keeping: () => keepDepth > 0, park, switchToDoc, closeKeptDoc, relistKeptDocs, confirmDiscard, closeDocument };
}
