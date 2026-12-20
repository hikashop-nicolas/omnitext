import "./app.css";
import { gunzipAsync, gzipAsync } from "./core/zip";
import { binaryFormatFor, mediaFormatForFile as mediaFormatForIn, isPlaylistFile, routeOpen, streamFormatFor, traceArchiveFormat, type OpenDecision } from "./core/route-open";
import { bootDocument } from "./core/boot";
import { printDocument, printPdfBytes } from "./core/print";
import { installBundledOcrEngine } from "./ocr-engine";
import { formatSize, installRemoteConsent } from "./remote-consent";
import { marker as heavyMarker, memoryBudget, openRisk, override as heavyOverride, viewCost, type OpeningMarker } from "./app/heavy-open";
import { keepCaretOnKeyboard } from "./app/keep-caret";
import { chooseBetween } from "./ui/choice-dialog";
import { applyDocumentCanvas, initSettingsDialog } from "./settings-dialog";
import { canSpool, spoolStream, SpoolSpaceError, sweepSpool } from "./core/spool";
import type { PieceEdits } from "./core/piece-doc";
import { decodeBytes, editableTextLimit, hasUtf16Bom, looksBinary, looksUtf16, textLineEnding } from "./core/encoding";
import {
  createDocumentNative,
  NoDocumentCreatorError,
  deleteDocumentNative,
  forgetDocumentNative,
  getOpenedFile,
  pickDocumentsNative,
  pickFolderNative,
  stageDocumentNative,
  stagedBlob,
  takeSharedSelection,
  type NativeDoc,
  isNative,
  OpenedFileError,
  printFileNative,
  printNative,
  reopenDocumentNative,
  saveBytesNative,
  setImmersive,
  statDocumentNative,
  writeDocumentNative,
  type PickedDocument,
} from "./core/platform";
import { renderWelcome, setWelcomeRecent, welcomeWanted, type QuickNew, type RecentView } from "./core/welcome";
import { forgetRecent, getRecent, listRecent, recentPosition, rememberRecent, saveRecentPosition, type NewRecent, type RecentEntry } from "./core/recent-files";
import { fingerprint, PositionTracker } from "./core/reading-position";
import { type PaletteEntry } from "./core/palette";
import { paletteEntries as buildPaletteEntries } from "./app/palette-entries";
import { hostShortcut, type HostAction } from "./app/shortcuts";
import { createPalette, shortcutLabel } from "./ui/palette";
import { buildFormatRows, openFormatsCatalogue } from "./ui/formats-catalogue";
import { createToolUi } from "./ui/tool-ui";
import { createSiblingNav, toolbarFits } from "./ui/sibling-nav";
import { unlockOnOpen } from "./app/unlock";
import { archiveLocks } from "./core/archive-locks";
import { createWorkspace } from "./app/workspace";
import { encodingPillLabel, initEncodingPill } from "./ui/encoding-pill";
import { editorLabel, initViewSwitcher } from "./ui/view-switcher";
import { trapModalTab } from "./ui/modal";
import { buildNewFormatOptions, initNewDialog, type NewChoice } from "./ui/new-dialog";
import { initDocSwitcher } from "./ui/doc-switcher";
import { DocList, worthKeeping, type ParkedDoc } from "./app/doc-list";
import { isQuotaError } from "./core/retention";
import { SessionStore, type DocSnapshot } from "./core/session-store";
import { openingExternal } from "./core/external";
import { pdfScoreXml } from "./editors/score-pdf";
import { sheetExportFormatFor } from "./formats/sheet-export";
import { createEngine, NEW_FORMATS } from "./app/modules";
import { state } from "./app/state";
import { queueHead, type QueueTests } from "./app/queue-head";
import { renamed } from "./app/rename";
import { fileOrder, fileSiblings, guardedStep, readSibling, stepTarget, type SiblingSet } from "./app/siblings";
import { nativeSaver } from "./app/native-save";
import { backStep, mountFromSnapshot } from "./app/navigation";
import { recentView as recentViewOf, usableHere } from "./app/recent-view";
import { brokenWrite, captureSave, pickDestination, saveFailureKey, serializedSave } from "./app/save";
import { diskWatch } from "./app/disk-change";
import { archiveDestination, entryBytes, usableExport, withEntry } from "./app/archive-save";
import { parkedSnapshot, sessionSnapshot } from "./app/recovery";
import { carryOver, dirtyAfterSwitch, isPrivate, type ArchiveContext, type FsHandle, type MountOpts, type NavSnapshot, type Session, type SessionLinks } from "./app/session";
import { historyTool } from "./tools/history";
import { collabActive, collabTool } from "./tools/collab";
import { turnServers } from "./tools/collab/turn";
import { MAX_BYTES as TRANSFER_MAX, type Offer, type Outgoing } from "./tools/transfer/protocol";
import { blankTemplate, type Paper } from "./formats/blank-templates";
import { GENERIC_BINARY, GENERIC_LARGE_TEXT } from "./core/generic-formats";
import { applyDom, getLocale, initI18n, t } from "./i18n";
import { initInstall } from "./install";
import { activeQueue, handOverFiles, isSidecarName, naturalCompare, pickFolderFiles, relativePath } from "./core/media-handoff";
import { dropHandles, readDropped } from "./core/dropped";
import { downloadBytes, saveFile as saveFileAs } from "./core/save-file";
import { getSettings } from "./settings";
import type {
  EditorInstance,
  ExportTarget,
  FormatDescriptor,
  FormatModule,
  ViewPosition,
} from "./core/types";

declare global {
  interface Window {
    showOpenFilePicker?: (opts?: unknown) => Promise<FsHandle[]>;
    showSaveFilePicker?: (opts?: { suggestedName?: string }) => Promise<FsHandle>;
    omnitextBack?: () => boolean;
  }
}

// --- engine + module registration (descriptors only; impls load on demand) ----

const engine = createEngine();

const store = new SessionStore();

// Per-format editor preference, persisted so a choice (e.g. "edit CSV as a table") sticks.
const PREF_KEY = "omnitext:prefEditor";
const prefs: Record<string, string> = loadPrefs();
function loadPrefs(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(PREF_KEY) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}
function savePrefs(): void {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
}

// --- session state -----------------------------------------------------------

// Back navigation: opening an archive entry pushes the archive here so a back button returns.
const navStack: NavSnapshot[] = [];
function updateBackBtn(): void {
  backBtn.hidden = navStack.length === 0;
}

let autosaveTimer: ReturnType<typeof setTimeout> | undefined;

// Per-document editor cache: switching keeps the previous editor alive (hidden) instead
// of disposing it, so its undo history survives a "switch away and come back" (when the
// content has not changed since). Editing in another view recreates this one on return.
// All entries are disposed when a different document is opened.
interface LiveEditor {
  instance: EditorInstance;
  el: HTMLElement;
  text: string; // the content this editor currently reflects
}
const liveEditors = new Map<string, LiveEditor>();
function disposeLiveEditors(): void {
  for (const { instance } of liveEditors.values()) {
    try {
      instance.dispose();
    } catch {
      /* ignore */
    }
  }
  liveEditors.clear();
}

// --- previous documents ------------------------------------------------------

const docList = new DocList();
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
  keepNav = navStack.slice();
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
  const live = prev.editorId ? liveEditors.get(prev.editorId) : undefined;
  const instance = prev.editor;
  if (!live || !instance || !worthKeeping(prev)) return false;
  liveEditors.delete(prev.editorId!);
  disposeLiveEditors(); // its other views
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
        if (doc.dirty) engine.notificationSink.error(t("notify.keepEditsFailed", { name: doc.filename ?? t("app.untitled") }));
        doc.dirty = false;
        docList.changed();
      } finally {
        finish();
      }
    })();
  }
  docList.add(doc);
  if (doc.dirty) void doc.ready.then(() => saveParked(doc));
  return true;
}

/** Unsaved work in a kept document survives the app being killed (Android does that to background apps). */
async function saveParked(doc: ParkedDoc): Promise<void> {
  if (!docList.has(doc.id)) return;
  try {
    const snap = await parkedSnapshot(doc);
    if (snap) await store.save(snap, false);
  } catch (e) {
    console.error("saving a kept document failed", e);
  }
}

/** Bring a kept document back on screen; the current one takes its place in the list. */
async function switchToDoc(id: string): Promise<void> {
  const doc = docList.get(id);
  if (!doc) return;
  await doc.ready;
  if (!docList.take(id)) return; // closed meanwhile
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
      engine.notificationSink.error(t("notify.readFailed", { what: doc.filename ?? t("notify.documentWord") }));
      return;
    }
    opts = { ...common, binary: true, bytes, blob: bytes ? null : (doc.stream ?? null) };
  } else {
    opts = { ...common, text: doc.text ?? "", savedText: doc.savedText, srcBytes: doc.srcBytes, lineEnding: doc.lineEnding };
  }
  const mounted = await keepingCurrent(() => mountDoc(opts));
  if (!mounted) {
    docList.add(doc, Infinity);
    return;
  }
  navStack.splice(0, navStack.length, ...doc.nav);
  updateBackBtn();
  if (state.session) state.session.lossAccepted = doc.lossAccepted;
  // Back where the reader left it, when the same editor shows it again.
  if (doc.place && state.session?.editorId === doc.editorId) state.session.editor?.setPosition?.(doc.place);
  scheduleAutosave(); // its recovery copy is the current document's again
}

/** Close a kept document, asking first when it has unsaved changes. */
function closeKeptDoc(id: string): void {
  const doc = docList.get(id);
  if (!doc) return;
  if (doc.dirty && !window.confirm(t("app.closeUnsavedConfirm", { name: doc.filename ?? t("app.untitled") }))) return;
  docList.take(id);
  void store.remove(id).catch(() => undefined);
}

/** List again what a previous run kept unsaved. */
async function relistKeptDocs(): Promise<void> {
  const snaps = await store.parked().catch(() => [] as DocSnapshot[]);
  for (const s of snaps.sort((a, b) => a.updatedAt - b.updatedAt)) {
    if (s.id === state.session?.id || docList.has(s.id)) continue;
    if (s.binary ? !s.bytes?.length : !s.text) continue;
    docList.add({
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

// --- DOM ---------------------------------------------------------------------

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as T;
};
const editorEl = $("editor");

// Where the reader is in a file opened from disk, kept on its recent entry (see openedFromDisk).
const positions = new PositionTracker<NewRecent>({
  current: () => {
    const s = state.session;
    return s?.editor && s.editorId ? { sessionId: s.id, editorId: s.editorId, getPosition: () => s.editor?.getPosition?.() ?? null } : null;
  },
  load: recentPosition,
  save: saveRecentPosition,
});
// Scroll does not bubble, so listen in the capture phase; keys and taps turn slides and pages.
for (const type of ["scroll", "keyup", "pointerup"]) editorEl.addEventListener(type, () => positions.poke(), { capture: true, passive: true });
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "hidden") return;
  positions.flush();
  // A hidden app may be killed before the debounce runs out: an edit just made would be lost.
  if (autosavePending) {
    clearTimeout(autosaveTimer);
    runAutosave();
  }
});
window.addEventListener("pagehide", () => positions.flush());

/** A file from disk is on screen: list it as recent, and go back to where the reader left it. */
function openedFromDisk(entry: NewRecent, file: File, remember = true): void {
  if (remember) void rememberRecent(entry);
  const s = state.session;
  if (!s?.editor || ![s.filename, s.gzipName].some((n) => n === file.name || n === entry.name)) return;
  const sid = s.id;
  void (async () => {
    const pos = await positions.track(sid, entry, await fingerprint(file));
    if (pos && state.session?.id === sid) state.session.editor?.setPosition?.(pos);
  })().catch((e: unknown) => console.warn("[omnitext] reading position not restored", e));
}
const printSheetEl = $("printsheet");
const filenameEl = $("filename");
const dirtyEl = $("dirty");
const saveBtn = $("btn-save");
const newBtn = $("btn-new");
const commandsBtn = $<HTMLButtonElement>("btn-commands");
const printBtn = $("btn-print");
const exportBtn = $("btn-export");
const backBtn = $<HTMLButtonElement>("btn-back");
const siblingNavEl = $("sibling-nav");
const statusSiblingEl = $("status-sibling");
const siblingNav = createSiblingNav({
  toolbar: { group: siblingNavEl, prev: $<HTMLButtonElement>("btn-prev-file"), next: $<HTMLButtonElement>("btn-next-file"), pos: $("sibling-pos") },
  bar: { group: statusSiblingEl, prev: $<HTMLButtonElement>("bar-prev-file"), next: $<HTMLButtonElement>("bar-next-file"), pos: $("bar-sibling-pos") },
  t,
  shortcutLabel,
  step: (delta) => void stepSibling(delta),
  fitsToolbar: () => toolbarFits(siblingNavEl, filenameEl, $("toolbar")),
  // Beside the view button, which a viewer with a bar of its own (sheets) adopts.
  placeBar: () => document.getElementById("view-btn")?.before(statusSiblingEl),
});
// Tool buttons that asked to be hidden on a read-only document (see addToolbarButton).
const toolUi = createToolUi(() => !!state.session?.readOnly);
const reasonEl = $("reason");
const statusTextEl = $("status-text");
const statusEl = $("status");
const encBtnEl = $("enc-btn");
const formatLabelEl = $("format-label");
const viewBtn = $<HTMLButtonElement>("view-btn");
const viewLabelEl = $("view-label");
const fileInput = $<HTMLInputElement>("file-input");

// Format is a read-only label for the active document: it is determined by the file's
// content/extension on open, or chosen up front in the New dialog. Switching the format
// of an open document is meaningless for binary files (xlsx/pdf/docx/odt) and would
// discard their bytes, so it is not offered inline.
function setFormatLabel(current: string | null): void {
  formatLabelEl.textContent = current && current !== GENERIC_LARGE_TEXT ? current : t("app.plainText");
}

const viewSwitcher = initViewSwitcher({ editors: engine.editors, changeEditor: (id) => void changeEditor(id), refreshStatusBar });
const docSwitcher = initDocSwitcher({
  button: $<HTMLButtonElement>("btn-docs"),
  docs: docList,
  pick: (id) => void switchToDoc(id),
  close: closeKeptDoc,
  current: () => (state.session ? { name: state.session.filename ?? t("app.untitled"), dirty: !!state.session.dirty } : null),
});

function updateUI(): void {
  filenameEl.textContent = state.session?.filename ?? t("app.untitled");
  // Read-only surfaces (Preview, viewers) cannot save: hide Save and the dirty dot. New
  // belongs to a document being authored, and tools that act on edits (history) opt out
  // the same way, so a video is not framed by controls that do nothing to it. The command
  // palette still offers New for anyone who wants it here.
  const readOnly = !!state.session?.readOnly;
  // A cue list on paper is nobody's idea of a subtitle file, so that surface says so and
  // the button goes rather than printing something no one asked for.
  printBtn.hidden = !!state.session?.unprintable;
  exportBtn.hidden = exportTargets().length === 0;
  saveBtn.hidden = readOnly;
  dirtyEl.hidden = readOnly;
  newBtn.hidden = readOnly;
  commandsBtn.hidden = !state.session;
  toolUi.setReadOnly(readOnly);
  const modified = !!state.session?.dirty;
  dirtyEl.classList.toggle("is-modified", modified);
  dirtyEl.title = modified ? t("app.unsavedChanges") : t("app.allSaved");
  setFormatLabel(state.session?.formatId ?? null);
  updateSiblingNav();
  if (state.session?.editorId) viewLabelEl.textContent = editorLabel(state.session.editorId);
  // Encoding pill: only for text documents whose original bytes are re-decodable. Shows
  // the decode plus the file's BOM and line ending; clicking still reopens with an encoding.
  // A score has no use for its text encoding: the pill would keep the status bar up for nothing.
  encBtnEl.hidden = !state.session || state.session.binary || !state.session.srcBytes || !!(state.session.editorId && engine.editors.byId(state.session.editorId)?.manifest.hidesEncoding);
  if (state.session && !encBtnEl.hidden) {
    encBtnEl.textContent = encodingPillLabel(state.session.encoding, state.session.lineEnding);
  } else {
    encBtnEl.textContent = "";
  }
  refreshStatusBar();
}

/** The previous / next controls, for a document opened from an archive or a file set. */
function updateSiblingNav(): void {
  siblingNav.update(state.session?.siblings);
  refreshStatusBar();
}
window.addEventListener("resize", () => {
  siblingNav.refit();
  refreshStatusBar();
});
keepCaretOnKeyboard();

function setStatus(msg: string): void {
  statusTextEl.textContent = msg;
  refreshStatusBar();
}

/**
 * Hide the status bar when it has nothing on it.
 *
 * It is a strip across the bottom of every screen, so it has to earn its line. With a
 * video playing there is nothing to say and nothing to press, and the bar was taking a
 * row off the picture to say so.
 */
function refreshStatusBar(): void {
  // A viewer may have adopted the view button into a bar of its own: the arrows follow it.
  if (!statusSiblingEl.hidden) document.getElementById("view-btn")?.before(statusSiblingEl);
  const empty = !statusTextEl.textContent && encBtnEl.hidden && viewBtn.hidden && statusSiblingEl.hidden && !statusEl.querySelector(".status-items");
  statusEl.hidden = empty;
}

// --- core flow ---------------------------------------------------------------


// Bumped by every mountDoc: an open that is no longer the latest stops at its next await.
let openSeq = 0;

/** Mounts a document; false when a later open superseded this one (nothing was changed). */
async function mountDoc(opts: MountOpts): Promise<boolean> {
  const seq = ++openSeq;
  const superseded = (): boolean => seq !== openSeq;
  const binary = !!opts.binary;
  const carry = opts.carry;
  const isSwitch = !!carry;
  if (!isSwitch) beginLoading(opts.filename ?? null);
  const text = opts.text ?? "";
  const bytes = opts.bytes ?? null;

  // Resolve the format descriptor (explicit id, else detection on the text).
  let descriptor: FormatDescriptor | null = null;
  if (opts.formatId) {
    descriptor = engine.formats.byId(opts.formatId) ?? null;
  } else if (!binary) {
    const filename = opts.filename ?? undefined;
    const sample = text.slice(0, 8192);
    const hit = engine.detect(filename !== undefined ? { filename, sample } : { sample });
    descriptor = hit?.descriptor ?? null;
  }
  // An archive of traces opens on one timeline; the archive list stays one switch away.
  if (descriptor?.manifest.nativeEditor === "archive" && !isSwitch && !opts.editorId && (opts.blob || bytes)) {
    descriptor = (await traceArchiveFormat(engine.formats, opts.blob ?? new Blob([bytes as BlobPart]), opts.filename ?? "")) ?? descriptor;
    if (superseded()) return false;
  }
  const formatId = descriptor?.manifest.id ?? null;

  // Choose the editor: explicit, else a saved per-format preference, else resolution.
  const choices = engine.editorChoices(descriptor);
  const wantEditorId = opts.editorId ?? (formatId ? prefs[formatId] : undefined);
  let chosen =
    choices.find((c) => c.editor.manifest.id === wantEditorId) ?? engine.resolve(descriptor);

  // A large text file in a view that needs many times its size in memory: the person chooses
  // first. After a crash during such an open, the view picked then applies once.
  let heavy: OpeningMarker | null = null;
  const textChoice = choices.find((c) => c.editor.manifest.id === engine.fallbackEditorId);
  if (!binary && textChoice && opts.filename) {
    const size = opts.srcBytes?.byteLength ?? text.length;
    const forced = isSwitch ? null : heavyOverride.take(localStorage, opts.filename);
    const picked = forced ? choices.find((c) => c.editor.manifest.id === forced) : undefined;
    if (picked) chosen = picked;
    else {
      const editorId = chosen.editor.manifest.id;
      const budget = memoryBudget((navigator as { deviceMemory?: number }).deviceMemory, isNative());
      const risk = openRisk(editorId, size, budget);
      if (risk === "ask") {
        const view = editorLabel(editorId);
        const memory = formatSize((viewCost(editorId, size) ?? 0) / 1e6);
        const body = t("large.body", { name: opts.filename, size: formatSize(size / 1e6), view, memory });
        const answer = await chooseBetween(t("large.title"), body, t("large.openText"), t("large.openIn", { view }));
        if (superseded()) return false;
        if (answer !== "second") {
          if (isSwitch) return false;
          chosen = textChoice;
        }
      }
      if (risk && chosen !== textChoice) heavy = { name: opts.filename, size, editorId };
    }
  }

  // Load the (lazy) implementations.
  let formatModule: FormatModule | null = null;
  try {
    if (descriptor) formatModule = await descriptor.load();
  } catch (e) {
    console.error("format load failed", e);
    engine.notificationSink.error(t("notify.formatLoadFailed", { format: formatId ?? "" }));
  }
  if (superseded()) return false;

  // Pre-parse content into the format's model (from text or bytes) for the editor. The text
  // view edits the text itself: a large CSV opened there must not build every row too.
  let model: unknown = text;
  let parseError: unknown = null;
  if (formatModule && (binary || chosen.view !== "text")) {
    try {
      model = binary
        ? (formatModule.parseBinary?.(bytes ?? new Uint8Array())?.model ?? null)
        : formatModule.textModel ? text : formatModule.parse(text).model;
    } catch (e) {
      console.error("parse failed", e);
      parseError = e;
      engine.notificationSink.error(t("notify.readFailed", { what: formatId ?? t("notify.documentWord") }));
    }
  }

  // A chunk can fail to load (e.g. a stale page after a redeploy). Degrade to the text
  // editor instead of wedging, and tell the user.
  let editorModule;
  try {
    editorModule = await chosen.editor.load();
  } catch (e) {
    console.error("editor load failed", e);
    // A binary document has no text to show: its last resort is the hex viewer.
    const fallbackId = binary ? engine.binaryFallbackEditorId : engine.fallbackEditorId;
    const fallback = fallbackId ? engine.editors.byId(fallbackId) : undefined;
    if (!fallback || chosen.editor.manifest.id === fallbackId) throw e;
    engine.notificationSink.warn(
      t("notify.editorLoadFailed", { editor: editorLabel(chosen.editor.manifest.id) }),
    );
    chosen = { editor: fallback, view: binary ? "binary" : "text", reason: "fallback" };
    editorModule = await fallback.load();
  }
  // The editor parses its document synchronously inside mount(), so a timer cannot fire during
  // it: for anything sizeable, put the indicator on screen before starting.
  const size = bytes?.length ?? opts.blob?.size ?? text.length;
  if (!isSwitch && size > 100_000) await paintLoading(opts.filename ?? null);
  // The last await: from here on this open owns the session and the screen.
  if (superseded()) return false;
  positions.flush(); // the outgoing editor's last position, while it is still on screen
  const targetId = chosen.editor.manifest.id;
  // Before the outgoing editor is hidden or disposed: the button must not go with it.
  viewSwitcher.release();
  const previous = state.session;
  // An open the user asked for keeps the outgoing document in Previous documents.
  const kept = !isSwitch && keepDepth > 0 && !opts.fallbackMount && !!previous && park(previous);
  if (!isSwitch) {
    // New document (open / create / restore): drop every cached editor and start clean.
    if (!kept) disposeLiveEditors();
    editorEl.innerHTML = "";
    docList.dropCleanCopies(opts.links?.nativeUri);
  } else if (state.session?.editorId) {
    // View switch: record what the outgoing editor now holds, then hide (keep alive).
    const cur = liveEditors.get(state.session.editorId);
    if (cur) {
      cur.text = text;
      cur.el.style.display = "none";
    }
  }

  // Reuse a cached editor only when its content still matches (so its undo survives);
  // otherwise build a fresh one.
  const cached = isSwitch && !binary && !opts.forceFresh ? liveEditors.get(targetId) : undefined;
  const reuse = !!cached && cached.text === text;
  let instance: EditorInstance;
  let mountEl: HTMLElement | null = null;
  if (cached && reuse) {
    instance = cached.instance;
    cached.el.style.display = "";
  } else {
    // Dispose any existing instance under this id before replacing it. For a forced
    // remount of a binary/read-only editor (e.g. a theme change) `cached` is undefined
    // yet a live instance still sits in the map; without disposing it the old editor
    // leaks and keeps running (a second media player, its AudioContext + decoder + subtitle
    // worker all alive), overlapping the new one.
    const stale = cached ?? liveEditors.get(targetId);
    if (stale) {
      try {
        stale.instance.dispose();
      } catch {
        /* ignore */
      }
      stale.el.remove();
      liveEditors.delete(targetId);
    }
    mountEl = document.createElement("div");
    mountEl.style.height = "100%";
    // Editors and their documents keep left to right; the shell around them follows the locale.
    mountEl.dir = "ltr";
    editorEl.appendChild(mountEl);
    instance = editorModule.create(engine.host("app"));
  }

  // A different document gets a session of its own. Reusing the id left the previous document's
  // recovery copy under it: open an xlsx, then a Markdown file you never edit, and every reload
  // brought the xlsx back. When the user was looking at a document and moved on (Open, New, a tile),
  // its copy is dropped with it: they either saved it or agreed to discard it. At launch there is
  // no such document, and unsaved work waiting to be recovered is left alone.
  const freshDoc = !isSwitch && !opts.recovered;
  if (freshDoc && !kept && previous?.editor && previous.id) void store.remove(previous.id).catch(() => undefined);
  // Large text read from inside an archive cannot be written back into it: shown, not edited.
  const largeInArchive = formatId === GENERIC_LARGE_TEXT && !!(opts.links?.archive ?? carry?.archive);
  state.session = {
    id: opts.sessionId ?? carry?.id ?? (freshDoc ? crypto.randomUUID() : (previous?.id ?? crypto.randomUUID())),
    uri: opts.uri ?? null,
    filename: opts.filename,
    formatId,
    encoding: opts.encoding,
    editor: instance,
    editorId: targetId,
    fileHandle: opts.fileHandle ?? null,
    lastSavedText: binary ? "" : text,
    dirty: false,
    binary,
    mime: opts.mime ?? descriptor?.manifest.mimeTypes?.[0] ?? null,
    readOnly: !!chosen.editor.manifest.readOnly || !!descriptor?.manifest.readOnly || largeInArchive,
    unprintable: !!chosen.editor.manifest.unprintable,
    secret: !!chosen.editor.manifest.secret || !!(opts.links?.lock ?? carry?.lock) || !!(opts.links?.archive ?? carry?.archive)?.lock,
    gzipName: opts.gzipName ?? carry?.gzipName ?? null,
    srcBytes: opts.srcBytes ?? carry?.srcBytes ?? null,
    blob: opts.blob ?? carry?.blob ?? null,
    nativeUri: opts.links?.nativeUri ?? carry?.nativeUri ?? null,
    nativeWritable: opts.links?.nativeWritable ?? carry?.nativeWritable ?? false,
    archive: opts.links?.archive ?? carry?.archive,
    lock: opts.links?.lock ?? carry?.lock,
    siblings: opts.links?.siblings ?? carry?.siblings,
    lossAccepted: carry?.lossAccepted,
    srcBinary: isSwitch ? (previous?.srcBinary ?? null) : binary ? bytes : null,
    touched: isSwitch ? !!previous?.touched : false,
  };
  const mountedId = state.session.id;
  // The opened file's line ending, for the status-bar indicator and for saving (text documents
  // only). An editor that writes LF hands over text that has lost it: keep the one known.
  if (!binary) {
    state.session.lineEnding = opts.lineEnding ?? (isSwitch ? previous?.lineEnding : undefined) ?? textLineEnding(text);
  }

  if (mountEl) {
    liveEditors.set(targetId, { instance, el: mountEl, text });
    // Still there at the next start if the app dies opening it; released once the view has settled.
    if (heavy) heavyMarker.set(localStorage, heavy);
    try {
      instance.mount(mountEl, {
      text,
      bytes,
      blob: opts.blob ?? null,
      binary,
      mime: opts.mime ?? descriptor?.manifest.mimeTypes?.[0],
      filename: opts.filename ?? undefined,
      readFailure: opts.readFailure,
      model,
      format: formatModule,
      view: chosen.view,
      docOptions: opts.docOptions,
      ...(opts.restoreEdits ? { restoreEdits: opts.restoreEdits, restoreFailed: () => void store.remove(mountedId).catch(() => undefined) } : {}),
      created: !!opts.created,
      readOnly: largeInArchive,
      onChange: () => {
        if (state.session?.editor !== instance) return;
        const s = state.session;
        s.touched = true;
        s.revision = (s.revision ?? 0) + 1;
        s.dirty = true;
        // View switching already snapshots the outgoing editor before hiding it.
        // An imported spreadsheet can change without changing its source text.
        if (!s.binary && !instance.deferTextComparison && !instance.saveConverts?.()) {
          s.dirty = !(instance.matchesText?.(s.lastSavedText) ?? (instance.getText() === s.lastSavedText));
        }
        hideWelcome(); // typed straight into the blank start: the start screen has done its job
        updateUI();
        scheduleAutosave();
        engine.events.emit("contentChanged", { sessionId: state.session.id });
      },
    });
    } catch (e) {
      // A throwing editor must not wedge the app: tell the user and fall back to a
      // safe surface (hex viewer for binary content, the text editor otherwise).
      if (heavy) heavyMarker.release(localStorage, heavy);
      endLoading();
      console.error("editor mount failed", e);
      engine.notificationSink.error(t("notify.readFailed", { what: formatId ?? t("notify.documentWord") }));
      try {
        instance.dispose();
      } catch {
        /* ignore */
      }
      mountEl.remove();
      liveEditors.delete(targetId);
      if (!opts.fallbackMount) {
        const err = parseError ?? e;
        const readFailure = formatId ? { format: formatId, message: String((err as Error)?.message ?? err).slice(0, 300) } : undefined;
        if (binary) return mountDoc({ ...opts, formatId: GENERIC_BINARY, editorId: null, fallbackMount: true, readFailure });
        return mountDoc({ ...opts, editorId: engine.fallbackEditorId, fallbackMount: true });
      }
      return true;
    }
  }
  // A switch shows the same content but must not pretend it is saved.
  if (carry) {
    if (!binary) state.session.lastSavedText = carry.lastSavedText;
    state.session.dirty = dirtyAfterSwitch(carry, binary, binary ? "" : instance.getText());
  }
  if (opts.savedText !== undefined && !binary) state.session.lastSavedText = opts.savedText;
  if (opts.startDirty) state.session.dirty = true;
  if (heavy) {
    const settled = heavy;
    setTimeout(() => heavyMarker.release(localStorage, settled), 10_000);
  }
  endLoading();
  const starting =
    !isSwitch &&
    welcomeWanted({ filename: opts.filename, text, binary, formatId, recovered: !!opts.recovered, created: !!opts.created });
  // A touch screen raises its keyboard for a focused editor, which would cover the start screen.
  if (!(starting && (isNative() || matchMedia("(pointer: coarse)").matches))) instance.focus();
  if (starting) showWelcome();
  else if (!isSwitch) hideWelcome();

  const reasonKey = `app.reason.${chosen.reason}`;
  const reasonText = t(reasonKey) === reasonKey ? chosen.reason : t(reasonKey);
  reasonEl.textContent = `${editorLabel(chosen.editor.manifest.id)} · ${reasonText}`;
  setFormatLabel(formatId);
  viewSwitcher.populate(choices, chosen.editor.manifest.id);
  viewSwitcher.place(instance);
  updateUI();
  const opened = state.session;
  engine.events.emit("documentOpened", {
    sessionId: opened.id, uri: opened.uri, formatId,
    historyBytes: freshDoc && !opened.dirty && !opened.touched ? officeHistoryBytes(opened, opened.srcBinary) : undefined,
  });
  // No "ready" line for an ordinary open: it took a row of every screen to say nothing.
  setStatus(
    opts.recovered ? t("status.recovered")
    // A player or a viewer is plainly one: nobody opens a video expecting to edit it, and
    // the note only costs a row of the picture. Say it for the formats that do look
    // editable (slides, ebooks, RTF, raw photos), where the missing Save needs a reason.
    // A viewer with its own bars (a Power BI report) is plainly one too.
    : chosen.editor.manifest.readOnly && chosen.editor.manifest.quietStatus ? ""
    : state.session.readOnly ? (/^(audio|video|image)\//.test(state.session.mime ?? "") ? "" : t("status.readOnly"))
    : "",
  );
  return true;
}

async function snapshot(): Promise<DocSnapshot | null> {
  const s = state.session;
  if (!s) return null;
  const snap = await sessionSnapshot(s);
  if (snap !== "reverted") return snap;
  s.dirty = false;
  updateUI();
  await store.remove(s.id);
  return null;
}

let autosaveBusy = false;
let autosavePending = false;
let storageFullWarned = false;
function scheduleAutosave(): void {
  clearTimeout(autosaveTimer);
  // Read-only viewers (media/image/archive/…) have no unsaved state to recover, and
  // snapshotting them stores the whole (possibly huge) file in IndexedDB, which crash
  // recovery would then auto-reopen (a second media player fighting the user's own open).
  if (state.session?.readOnly) return;
  // Binary snapshots run the editor's full export; give them a longer debounce.
  autosavePending = true;
  autosaveTimer = setTimeout(runAutosave, state.session?.binary ? 3000 : 400);
}
/** Write the recovery snapshot now: the debounce ran out, or the page is being hidden. */
function runAutosave(): void {
  autosavePending = false;
  if (autosaveBusy) {
    scheduleAutosave(); // an export is still running; retry after another delay
    return;
  }
  autosaveBusy = true;
  // Recovery is for unsaved work. A document with nothing unsaved drops its snapshot, so a
  // saved file is not brought back at the next launch as though its changes had been lost.
  const cleanId = state.session && !state.session.dirty ? state.session.id : null;
  void (cleanId ? store.remove(cleanId) : snapshot().then((snap) => (snap ? store.save(snap) : undefined)))
    .catch((e) => {
      console.error("autosave failed", e);
      // Quota exhaustion even after pruning: tell the user once instead of
      // silently losing crash recovery for the rest of the session.
      if (isQuotaError(e) && !storageFullWarned) {
        storageFullWarned = true;
        engine.notificationSink.error(t("notify.storageFull"));
      }
    })
    .finally(() => {
      autosaveBusy = false;
    });
}

// --- open / save -------------------------------------------------------------

const mediaFormatForFile = (name: string, mime?: string): string | null => mediaFormatForIn(engine.formats, name, mime);

const needsBytes = (name: string, mime?: string): boolean => !streamFormatFor(engine.formats, name, mime);

// Open a File from disk. Archives and media stream from the Blob (listed / played on demand
// without loading the whole file); everything else reads its bytes as before.
// False when a later open superseded this one (see mountDoc).
async function openLocalFile(file: File, scheme: string, handle: FsHandle | null, links?: SessionLinks, buffer?: ArrayBuffer): Promise<boolean> {
  // The same Android document with unsaved edits: show that copy rather than a second one.
  // Opened again with write access, that copy can now save in place.
  const reused = (): true => {
    const s = state.session;
    if (links?.nativeWritable && s && s.nativeUri === links.nativeUri) s.nativeWritable = true;
    return true;
  };
  if (links?.nativeUri && state.session?.dirty && state.session.nativeUri === links.nativeUri) return reused();
  const kept = docList.dirtyCopy(links?.nativeUri);
  if (kept) {
    await switchToDoc(kept.id);
    return reused();
  }
  const streamFormat = streamFormatFor(engine.formats, file.name, file.type);
  if (streamFormat) {
    return mountDoc({
      blob: file,
      binary: true,
      formatId: streamFormat,
      filename: file.name,
      encoding: { label: "binary", bom: false },
      uri: `${scheme}://${file.name}`,
      fileHandle: handle,
      mime: file.type || undefined,
      links,
    });
  }
  // A .gz that unpacks past what memory can hold is unpacked to a temporary file instead.
  const unpacked = buffer ? null : await gunzipToDisk(file);
  if (unpacked === "stop") return false;
  if (unpacked) return openLocalFile(unpacked, scheme, null, links);
  // Text too large to edit here: shown read-only, read from the file where it is shown.
  if (!buffer && file.size > editableTextLimit(isNative())) {
    const head = await file.slice(0, 65536).arrayBuffer();
    const text = hasUtf16Bom(head) || looksUtf16(head) || !looksBinary(head);
    if (text && !binaryFormatFor(engine.formats, file.name, new Uint8Array(head))) {
      // Edits a crash left behind for this file (Android could not reopen it at the time).
      const pending = isNative() && !links?.archive ? await store.pendingEdits(file.name, file.size).catch(() => undefined) : undefined;
      const restore = pending ? (({ modified: _copyTime, ...rest }) => rest)(pending.edits as PieceEdits) : null;
      const mounted = await mountDoc({
        blob: file,
        binary: true,
        formatId: GENERIC_LARGE_TEXT,
        filename: file.name,
        encoding: { label: "binary", bom: false },
        uri: `${scheme}://${file.name}`,
        fileHandle: handle,
        mime: file.type || undefined,
        links,
        ...(pending && restore ? { recovered: true, sessionId: pending.id, restoreEdits: restore } : {}),
      });
      if (mounted && !pending && links?.archive) setStatus(t("status.tooLargeForText"));
      return mounted;
    }
  }
  return openBuffer(buffer ?? await file.arrayBuffer(), file.name, scheme, handle, file.type, null, links);
}

/** A large single-file .gz whose content would not fit in memory, unpacked to disk; null to read
 *  it the usual way, "stop" when there is not enough storage (already said). */
async function gunzipToDisk(file: File): Promise<File | "stop" | null> {
  const lower = file.name.toLowerCase();
  if (!lower.endsWith(".gz") || lower.endsWith(".tar.gz") || file.size < 16 * 1024 * 1024) return null;
  if (typeof DecompressionStream !== "function" || !canSpool()) return null;
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (head[0] !== 0x1f || head[1] !== 0x8b) return null;
  // The trailer holds the unpacked size modulo 4 GiB: smaller than the file means it wrapped.
  const tail = new DataView(await file.slice(file.size - 4).arrayBuffer());
  const isize = tail.getUint32(0, true);
  const wrapped = isize < file.size;
  if (!wrapped && isize <= editableTextLimit(isNative())) return null;
  try {
    return await spoolStream(file.stream().pipeThrough(new DecompressionStream("gzip")), file.name.slice(0, -3), wrapped ? file.size * 4 : isize);
  } catch (e) {
    if (e instanceof SpoolSpaceError) {
      engine.notificationSink.error(t("archive.noSpace", { name: file.name, size: formatSize(e.needed / 1e6) }));
      return "stop";
    }
    console.error("unpacking to disk failed", e);
    return null;
  }
}

/** Opens a score PDF in the score editor (mountDoc's result); null (with a notice when reading
 *  failed) when it is not one. */
async function openScorePdf(buffer: ArrayBuffer, filename: string, scheme: string, handle: FsHandle | null, mime?: string, links?: SessionLinks): Promise<boolean | null> {
  const bytes = new Uint8Array(buffer);
  // The light sniff first: the full library is 2 MB, and most PDFs are not scores.
  const sniff = await import("scoredit/sniff").catch(() => null);
  if (!sniff?.isScorePdf(bytes)) return null;
  beginLoading(filename);
  let xml: string;
  try {
    const scoredit = await import("scoredit");
    xml = new XMLSerializer().serializeToString(await scoredit.readPdfScore(bytes));
  } catch (e) {
    console.error("score PDF not read", e);
    endLoading();
    engine.notificationSink.warn(t("notify.scorePdfFallback"));
    return null;
  }
  pdfScoreXml.set(buffer, xml);
  return mountDoc({ bytes, binary: true, formatId: "score-pdf", filename, encoding: { label: "binary", bom: false }, uri: `${scheme}://${filename}`, fileHandle: handle, mime, links });
}

async function openBuffer(
  buffer: ArrayBuffer,
  filename: string,
  scheme: string,
  handle: FsHandle | null,
  mime?: string,
  gzipName: string | null = null,
  links?: SessionLinks,
): Promise<boolean> {
  // Opening a fresh file (anything but drilling into an archive entry) is a new nav root.
  if (scheme !== "archive") {
    navStack.length = 0;
    updateBackBtn();
  }
  return runOpenDecision(routeOpen(buffer, filename, mime, engine.formats), { buffer, filename, scheme, handle, gzipName, links });
}

/** Carries out routeOpen's decision. */
async function runOpenDecision(
  decision: OpenDecision,
  src: { buffer: ArrayBuffer; filename: string; scheme: string; handle: FsHandle | null; gzipName: string | null; links?: SessionLinks | undefined },
): Promise<boolean> {
  const { buffer, filename, scheme, handle, gzipName, links } = src;
  if (decision.scorePdf) {
    const score = await openScorePdf(buffer, filename, scheme, handle, decision.scorePdf.mime, links);
    if (score !== null) return score;
  }
  const route = decision.route;
  if (route.kind === "gunzip") {
    // foo.json.gz opens as foo.json; the wrapper name and handle ride along so Save re-compresses.
    let inner: Uint8Array;
    try {
      inner = await gunzipAsync(new Uint8Array(buffer));
    } catch (e) {
      console.error("gunzip failed", e);
      engine.notificationSink.warn(t("notify.gzipCorrupt"));
      return runOpenDecision(route.orElse, src);
    }
    try {
      const innerBuf = inner.buffer.slice(inner.byteOffset, inner.byteOffset + inner.byteLength) as ArrayBuffer;
      return await openBuffer(innerBuf, route.innerName, scheme, handle, undefined, filename, links);
    } catch (e) {
      console.error("gunzip failed", e);
      return runOpenDecision(route.orElse, src);
    }
  }
  if (route.kind === "binary") {
    let bytes: Uint8Array = new Uint8Array(buffer);
    let opened = links;
    const lock = await unlockOnOpen(bytes, filename, { error: (m) => engine.notificationSink.error(m), status: setStatus });
    if (lock.kind === "stop") return false;
    if (lock.kind === "unlocked") {
      bytes = lock.bytes;
      opened = { ...links, lock: lock.lock };
    }
    const mounted = await mountDoc({
      bytes,
      binary: true,
      formatId: route.formatId,
      filename,
      encoding: { label: "binary", bom: false },
      uri: `${scheme}://${filename}`,
      fileHandle: handle,
      mime: route.mime,
      gzipName: route.keepGzipName ? gzipName : null,
      links: opened,
    });
    if (mounted && route.tooLargeForText && opened?.archive) setStatus(t("status.tooLargeForText"));
    return mounted;
  }
  const decoded = decodeBytes(buffer);
  // A spreadsheet saved as XML or a web page opens in the sheet editor; other XML and pages as before.
  const sheetExport = await sheetExportFormatFor(new Uint8Array(buffer), filename, (ext) => engine.formats.byExtension(ext).length > 0);
  const mounted = await mountDoc({
    text: decoded.text,
    formatId: sheetExport,
    filename,
    encoding: decoded.encoding,
    uri: `${scheme}://${filename}`,
    fileHandle: handle,
    gzipName,
    srcBytes: buffer,
    links,
  });
  if (mounted && decoded.lossyOnSave) setStatus(t("status.encodingUtf8"));
  return mounted;
}

// Replacing the current document (Open / New / drop / Back) must not silently discard
// unsaved edits; beforeunload only covers leaving the page.
function confirmDiscard(): boolean {
  if (!state.session?.dirty) return true;
  return window.confirm(t("app.discardConfirm"));
}

/** Default file name for an unnamed document: "untitled" + the format's extension. */
function suggestedName(): string {
  const d = state.session?.formatId ? engine.formats.byId(state.session.formatId) : null;
  const ext = d?.manifest.extensions?.[0] ?? ".txt";
  return `untitled${ext.startsWith(".") ? ext : `.${ext}`}`;
}

// Clicking the filename renames the document (archive entries keep their path).
function renameDoc(): void {
  if (!state.session || state.session.archive) return;
  const current = state.session.gzipName ?? state.session.filename ?? "";
  const input = window.prompt(t("app.saveAsPrompt"), current || suggestedName());
  if (input === null) return;
  const name = input.trim();
  if (!name) return;
  Object.assign(state.session, renamed(name, state.session.gzipName ?? null));
  updateUI();
  scheduleAutosave();
}

/** The queue rule's tests for one kind of selected item. */
function queueTests<T>(name: (x: T) => string, mime: (x: T) => string | undefined, sortKey: (x: T) => string): QueueTests<T> {
  return {
    name,
    sortKey,
    isPlaylist: (x) => isPlaylistFile(engine.formats, name(x)),
    isMedia: (x) => mediaFormatForFile(name(x), mime(x)) !== null,
    isSidecar: isSidecarName,
    compare: naturalCompare,
  };
}

/** A file chosen or dropped, with the handle that lets Save write back where it came from. */
interface Picked {
  file: File;
  handle: FsHandle | null;
}

/**
 * Several files at once. Audio or video among them, or a playlist file, becomes one queue: the
 * first file is the document and the rest are handed to the media editor that mounts for it.
 * Anything else keeps the old rule, that the first file is the one that opens. Returns the one
 * that opened, so the caller can remember it.
 */
async function openSelection(picked: Picked[], scheme: string): Promise<Picked | null> {
  const [only] = picked;
  if (!only) return null;
  const first = queueHead(picked, queueTests((p) => p.file.name, (p) => p.file.type, (p) => relativePath(p.file)));
  if (!first) {
    // Files that came together (a dropped folder) step from one to the next, in path order.
    const ordered = fileOrder(picked);
    const set = fileSiblings(ordered);
    if (!set) {
      await openLocalFile(only.file, scheme, only.handle);
      return only;
    }
    const start = ordered[0]!;
    await openLocalFile(start.file, scheme, start.handle, { siblings: { set, at: 0 } });
    return start;
  }
  handOverFiles(picked.map((p) => p.file));
  try {
    await openLocalFile(first.file, scheme, first.handle);
  } finally {
    handOverFiles(null);
  }
  return first;
}

/**
 * What Android's pickers and share sheet hand over, described and not yet copied. One document
 * opens as it always did. Several become a queue whose files are copied out of their provider
 * one at a time, as they play, so a long queue costs the cache one file and not all of them.
 */
async function openNativeSelection(docs: NativeDoc[]): Promise<void> {
  beginLoading(docs.length === 1 ? docs[0]!.name : null);
  try {
    await openNativeDocs(docs);
  } finally {
    endLoading();
  }
}
async function openNativeDocs(docs: NativeDoc[]): Promise<void> {
  const [only] = docs;
  if (!only) return;
  if (docs.length === 1) {
    await openPicked(await stageDocumentNative(only.uri, needsBytes));
    return;
  }
  const first = queueHead(docs, queueTests((d) => d.name, (d) => d.mime, (d) => d.name));
  if (!first) {
    await openPicked(await stageDocumentNative(only.uri, needsBytes));
    return;
  }
  handOverFiles(docs.map((d) => ({ name: d.name, type: d.mime, load: () => stagedBlob(d.uri) })));
  try {
    await openPicked(await stageDocumentNative(first.uri, needsBytes), { remember: false });
  } finally {
    handOverFiles(null);
  }
}

/** Pick a folder and play what is in it. */
async function openFolderAsPlaylist(): Promise<void> {
  await keepingCurrent(pickFolderAndPlay);
}
async function pickFolderAndPlay(): Promise<void> {
  if (isNative()) {
    const docs = await pickFolderNative();
    if (!docs.some((d) => mediaFormatForFile(d.name, d.mime) !== null)) {
      if (docs.length) engine.notificationSink.warn(t("notify.noMediaInFolder"));
      return;
    }
    await openNativeSelection(docs);
    return;
  }
  const files = await pickFolderFiles();
  if (!files) return;
  const picked = files.map((file) => ({ file, handle: null }));
  const hasMedia = picked.some((p) => mediaFormatForFile(p.file.name, p.file.type) !== null);
  if (!hasMedia) {
    engine.notificationSink.warn(t("notify.noMediaInFolder"));
    return;
  }
  await openSelection(picked, "upload");
}

/** Write the playing queue out as an M3U8 playlist, wherever this platform lets a file go. */
async function savePlaylist(): Promise<void> {
  const queue = activeQueue();
  if (!queue) return;
  const bytes = new TextEncoder().encode(queue.toM3u());
  const name = queue.suggestedName();
  try {
    if (isNative()) {
      const picked = await createDocumentNative(name, "audio/x-mpegurl").catch((e) => {
        if (e instanceof NoDocumentCreatorError) return saveBytesNative(bytes, name).then(() => null);
        throw e;
      });
      if (picked) await writeDocumentNative(picked.uri, bytes);
    } else if (window.showSaveFilePicker) {
      const handle = await window.showSaveFilePicker({ suggestedName: name });
      const w = await handle.createWritable();
      await w.write(bytes);
      await w.close();
    } else {
      downloadBytes(bytes, name);
    }
  } catch (e) {
    if ((e as DOMException)?.name !== "AbortError") {
      console.error("saving the playlist failed", e);
      engine.notificationSink.error(t("notify.saveFailed"));
    }
  }
}

/** Open: the document on screen is kept in Previous documents, not discarded. */
async function openFile(): Promise<void> {
  await keepingCurrent(pickAndOpen);
}
async function pickAndOpen(): Promise<void> {
  if (isNative()) {
    // Android's document picker rather than the WebView's: its grant can be kept, so Save
    // writes back to the same document and it can be reopened from the recent list.
    try {
      await openNativeSelection(await pickDocumentsNative());
    } catch (e) {
      console.error("document picker failed", e);
      engine.notificationSink.error(t("notify.readFailed", { what: t("notify.documentWord") }));
    }
    return;
  }
  if (window.showOpenFilePicker) {
    try {
      const handles = await window.showOpenFilePicker({ multiple: true });
      if (!handles.length) return;
      const picked = await Promise.all(handles.map(async (handle) => ({ file: await handle.getFile(), handle })));
      const opened = await openSelection(picked, "fs");
      if (opened?.handle) openedFromDisk({ kind: "handle", name: opened.file.name, handle: opened.handle }, opened.file);
    } catch (e) {
      if ((e as DOMException)?.name !== "AbortError") console.error(e);
    }
    return;
  }
  fileInput.click();
}

fileInput.addEventListener("change", async () => {
  const files = [...(fileInput.files ?? [])];
  fileInput.value = "";
  if (!files.length) return;
  await keepingCurrent(() => openSelection(files.map((file) => ({ file, handle: null })), "upload"));
});

// Drag-and-drop: dropping a file anywhere on the window opens it (the Open button remains the
// keyboard path). Only file drags are intercepted, so dragging text within an editor is
// unaffected. A depth counter tracks enter/leave across nested elements.
const dropzoneEl = $("dropzone");
let dragDepth = 0;
const isFileDrag = (e: DragEvent): boolean => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");
window.addEventListener("dragenter", (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  dragDepth++;
  dropzoneEl.classList.add("show");
});
window.addEventListener("dragover", (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
});
window.addEventListener("dragleave", (e) => {
  if (!isFileDrag(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropzoneEl.classList.remove("show");
});
window.addEventListener("drop", async (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  dragDepth = 0;
  dropzoneEl.classList.remove("show");
  if (!e.dataTransfer) return;
  // Read the drop before anything is awaited: its entries are gone once the event returns.
  const handlesRead = dropHandles<FsHandle & { kind: string }>(e.dataTransfer);
  const files = await readDropped(e.dataTransfer);
  if (!files.length) return;
  // Plain files with handles open like the picker's: saved in place and listed as recent.
  const handles = await handlesRead;
  await keepingCurrent(async () => {
    if (handles.length === files.length && handles.every((h) => h?.kind === "file")) {
      const opened = await openSelection(files.map((file, i) => ({ file, handle: handles[i] })), "fs");
      if (opened?.handle) openedFromDisk({ kind: "handle", name: opened.file.name, handle: opened.handle }, opened.file);
      return;
    }
    await openSelection(files.map((file) => ({ file, handle: null })), "upload");
  });
});

// Installed-PWA "Open with" (desktop Chromium): the OS hands files declared in the
// manifest's file_handlers to the launch queue; open the first one with its handle
// so in-place save works like the picker path.
interface LaunchParamsLike {
  files?: FsHandle[];
}

/**
 * The in-flight "Open with", published the moment the OS hands a file over and before
 * anything is awaited. Startup reads it on its way to crash recovery: the launch queue
 * delivers on its own schedule, and a recovered document must not be mounted over the
 * file the user actually asked to open. Resolves false if the file could not be read,
 * which lets boot fall back rather than leave the app with nothing on screen.
 */
let launchOpen: Promise<boolean> | null = null;

/**
 * Started here rather than inside start(), because an "Open with" file can be handed over
 * before startup gets that far and would otherwise mount its editor against English
 * strings. Everything that renders waits on this one promise.
 */
const i18nReady = initI18n();

(window as { launchQueue?: { setConsumer(cb: (p: LaunchParamsLike) => void): void } }).launchQueue?.setConsumer((params) => {
  const handles = params.files ?? [];
  const handle = handles[0];
  if (!handle) return; // a plain launch of the installed app: no file to open
  // Already running (launch_handler focus-existing): the document on screen is kept, not discarded.
  launchOpen = (async () => {
    try {
      await i18nReady; // before the read, so a failure is reported in the user's language
      const picked = await Promise.all(handles.map(async (h) => ({ file: await h.getFile(), handle: h })));
      const opened = await keepingCurrent(() => openSelection(picked, "fs"));
      if (opened?.handle) openedFromDisk({ kind: "handle", name: opened.file.name, handle: opened.handle }, opened.file);
      return true;
    } catch (e) {
      // The OS did ask us to open something. Say that it failed rather than showing a
      // blank document and letting it look as though nothing had been asked for.
      console.error("launch queue open failed", e);
      engine.notificationSink.error(t("notify.readFailed", { what: handle.name || t("notify.documentWord") }));
      return false;
    }
  })();
});

// Word-processing files by container. Saving under a name from another group would write one
// format's bytes under another's extension (an .odt zip named .docx), which no program opens.
const DOC_FAMILY: Record<string, string> = { ".docx": ".docx", ".docm": ".docx", ".dotx": ".docx", ".dotm": ".docx", ".odt": ".odt", ".ott": ".odt", ".fodt": ".fodt", ".doc": ".doc" };
const DOC_FORMAT_EXT: Record<string, string> = { docx: ".docx", odt: ".odt", doc: ".doc" };
const extOf = (name: string): string => /\.[^./\\]+$/.exec(name.toLowerCase())?.[0] ?? "";

/** True (and says why) when `name` would give this document the extension of another format. */
function refuseWrongType(s: Session, name: string): boolean {
  const want = DOC_FAMILY[extOf(name)];
  if (!want) return false;
  const own = DOC_FAMILY[extOf(s.filename ?? "")] ?? (s.formatId ? DOC_FORMAT_EXT[s.formatId] : undefined);
  if (!own || own === want) return false;
  engine.notificationSink.error(t("notify.saveWrongType", { ext: extOf(name), own }));
  return true;
}

// Android saves: in place with a write grant, else to a document the person picks.
let nativeTarget: Session | null = null; // whose name the type check compares against
const androidSaver = nativeSaver({
  create: createDocumentNative,
  write: writeDocumentNative,
  remove: (uri) => void deleteDocumentNative(uri),
  share: saveBytesNative,
  remember: (p) => void rememberRecent({ kind: "android", name: p.name, uri: p.uri, key: p.key }),
  wrongType: (name) => !!nativeTarget && refuseWrongType(nativeTarget, name),
});
const mimeOf = (s: Session): string => (s.formatId ? engine.formats.byId(s.formatId)?.manifest.mimeTypes?.[0] : undefined) || "application/octet-stream";
async function saveNative(s: Session, bytes: Uint8Array | Blob, name: string, inPlace: boolean): Promise<boolean> {
  nativeTarget = s;
  try {
    return await androidSaver.save(s, bytes, name, mimeOf(s), inPlace);
  } finally {
    nativeTarget = null;
  }
}

// Opening or saving an Office file already supplies the exact bytes for history.
// Leave protected documents and formats with different export semantics alone.
function officeHistoryBytes(s: Session, bytes?: Uint8Array | null): Uint8Array | undefined {
  if (!s.binary || s.secret || s.readOnly || !bytes?.length || isPrivate(s)) return;
  if (s.formatId === "xlsx" || s.formatId === "docx" || s.formatId === "pptx") return bytes;
}

// A file another app changed since it was opened or saved here: Save asks before writing over it.
const diskChanges = diskWatch<Session>({
  stat: async (s) => {
    if (isNative()) return s.nativeUri && s.nativeWritable ? statDocumentNative(s.nativeUri) : null;
    const file = await s.fileHandle?.getFile();
    return file ? { size: file.size, modified: file.lastModified } : null;
  },
  ask: async (name) => {
    const a = await chooseBetween(t("app.changedTitle"), t("app.changedBody", { name }), t("app.lossyCopy"), t("app.changedOverwrite"), t("app.cancel"));
    return a === "first" ? "copy" : a === "second" ? "overwrite" : null;
  },
});
engine.events.on("documentOpened", ({ sessionId }) => {
  if (state.session?.id === sessionId) diskChanges.opened(state.session);
});

async function saveFile(): Promise<void> {
  // The session this save is for, whatever opens while it awaits.
  const s = state.session;
  if (!s?.editor) return;
  await serializedSave(s, () => writeSession(s));
}

async function writeSession(s: Session): Promise<void> {
  if (s !== state.session || !s.editor) return;
  const convert = s.editor.saveConverts?.() ?? null;
  if (convert) {
    await saveConverted(convert);
    return;
  }
  const loss = await askLossySave(s);
  if (loss === "cancel" || s !== state.session) return;
  // A copy goes to a new file the person picks; the original is not written.
  let asCopy = loss === "copy";
  if (s.archive) {
    await saveIntoArchive(s.archive);
    return;
  }
  // A vault merges what changed on disk itself (takeDisk below).
  if (!asCopy && !s.editor.takeDisk) {
    const changed = await diskChanges.beforeSave(s);
    if (changed === "cancel" || s !== state.session) return;
    asCopy = changed === "copy";
  }

  // A browser writes back only to a file it handed us a handle for. Without one (uploaded,
  // shared, or newly created) ask where to put it, and keep the handle so later saves write
  // there. Asked before the document is serialized, because the picker needs the click and
  // serializing a large document can outlast it.
  let chosen: FsHandle | null = null;
  if (!isNative() && (asCopy || !s.fileHandle?.createWritable) && window.showSaveFilePicker) {
    try {
      chosen = await pickDestination(
        () => window.showSaveFilePicker!({ suggestedName: s.filename || suggestedName() }),
        (name) => refuseWrongType(s, name),
      );
      if (!chosen) return;
    } catch (e) {
      if ((e as DOMException)?.name === "AbortError") return; // dismissed: not a save
      console.error("save-as picker failed, falling back to a download", e);
    }
    if (s !== state.session) return;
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
      const file = isNative() ? (s.nativeUri && s.nativeWritable ? (await reopenDocumentNative(s.nativeUri))?.file : undefined) : chosen ? undefined : await s.fileHandle?.getFile();
      return file ? new Uint8Array(await file.arrayBuffer()) : null;
    };
    await s.editor.commitPending?.();
    if (s.editor.takeDisk) {
      const disk = await onDisk();
      if (disk?.length && !(await s.editor.takeDisk(disk))) return;
    }
    if (s !== state.session) return;
    snapshot = captureSave(s);
    if (s.binary && s.editor.getBlob) {
      // Too large to hold: the file's unchanged parts and the edits, written out as they are read.
      bytes = await s.editor.getBlob();
    } else if (s.binary) {
      const b = await snapshot.binaryBytes();
      if (!usableExport(b, true)) {
        engine.notificationSink.error(t("notify.cannotSave"));
        return;
      }
      historyBytes = officeHistoryBytes(s, b);
      bytes = s.lock ? await s.lock.relock(b) : b;
    } else {
      const savedText = snapshot.text;
      const ctx = await engine.events.runHook("beforeSave", {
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
    const willAskNatively = (isNative() && !inPlace) || !!chosen;
    if (!s.filename) {
      if (willAskNatively) {
        s.filename = suggestedName();
      } else {
        const input = window.prompt(t("app.saveAsPrompt"), suggestedName());
        if (input === null) return; // cancelled: don't save
        if (refuseWrongType(s, input.trim())) return;
        s.filename = input.trim() || suggestedName();
      }
      updateUI();
    }
    let name = s.filename;
    if (s.gzipName) {
      // Opened from a gzip wrapper: write back compressed, under the original .gz name.
      bytes = bytes instanceof Blob ? await new Response(bytes.stream().pipeThrough(new CompressionStream("gzip"))).blob() : await gzipAsync(bytes);
      name = s.gzipName;
    }
    const handle = asCopy ? null : s.fileHandle;
    if (isNative()) {
      // A document opened with a write grant is saved in place. Anything else (a new
      // document, a read-only provider, a file manager that granted only reading) asks
      // where to put it, and saves in place from then on.
      if (!(await saveNative(s, bytes, name, inPlace))) return;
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
        void rememberRecent({ kind: "handle", name: chosen.name, handle: chosen });
      }
    } else {
      downloadBytes(bytes, name);
    }
    // Saved somewhere the editor reads nothing back from: it notes this version as the saved one.
    if (s.editor.savedBlob && !rewritten) s.editor.savedBlob(null);
    if (s.editor.savedToDisk && bytes instanceof Uint8Array) {
      const back = isNative() ? await onDisk() : s.fileHandle ? new Uint8Array(await (await s.fileHandle.getFile()).arrayBuffer()) : null;
      if (back && (back.length !== bytes.length || back.some((x, i) => x !== bytes[i]))) throw new Error("the saved file does not match");
      s.editor.savedToDisk(bytes);
    }
    // What is on disk now is ours: later saves compare with it.
    if (s.fileHandle || s.nativeUri) void diskChanges.note(s);
    // The file on disk changed: the reading position now goes with the new content.
    if (s.fileHandle || s.nativeUri) void fingerprint(rewritten ?? new Blob([bytes as BlobPart])).then((fp) => positions.contentSaved(s.id, fp));
  } catch (e) {
    console.error("save failed", e);
    const key = saveFailureKey(e, !isNative() && !!window.showSaveFilePicker && !!s.fileHandle);
    // Refused or gone: forget the file, so the next Save asks where to put it.
    if (key === "notify.saveRefused" || key === "notify.saveFileGone") s.fileHandle = null;
    // Put back or cut short by our own write: not another app's change.
    if (brokenWrite(e)) void diskChanges.note(s);
    engine.notificationSink.error(t(key));
    return;
  }

  if (s !== state.session) {
    savedAfterSwitch(s, snapshot, historyBytes);
    return;
  }
  snapshot.finish();
  if (!s.dirty) engine.events.emit("documentSaved", { sessionId: s.id, uri: s.uri ?? "download", historyBytes });
  scheduleAutosave();
  updateUI();
  setStatus(t(s.dirty ? "app.unsavedChanges" : "status.saved"));
}

/**
 * The file was written after its document left the screen. The copy in Previous documents, or
 * the document itself when it was brought back meanwhile, must not keep claiming unsaved edits.
 */
function savedAfterSwitch(s: Session, snapshot: ReturnType<typeof captureSave>, historyBytes: Uint8Array | undefined, announce = true): void {
  const back = state.session?.id === s.id ? state.session : null;
  const kept = back ? undefined : docList.get(s.id);
  if (back) snapshot.finish(back);
  else if (kept) {
    snapshot.finishKept(kept);
    docList.changed();
    if (!kept.dirty) void store.remove(kept.id).catch(() => undefined); // no recovery copy of a saved file
  }
  const clean = back ? !back.dirty : !!kept && !kept.dirty;
  if (clean && announce) engine.events.emit("documentSaved", { sessionId: s.id, uri: s.uri ?? "download", historyBytes });
  if (back) {
    scheduleAutosave();
    updateUI();
  }
}

/**
 * Save a document whose own format this view never writes (a spreadsheet read from an XML or web page
 * export) as a new file, then carry on in that file. The original stays as it was.
 */
async function saveConverted(target: { ext: string; mime: string; notice: string | null }): Promise<void> {
  const current = state.session;
  const editor = current?.editor;
  if (!current || !editor) return;
  const name = `${(current.filename || t("app.untitled")).replace(/\.[^./]*$/, "")}${target.ext}`;
  if (target.notice && !current.lossAccepted) {
    if (!window.confirm(t("app.convertSaveConfirm", { notice: target.notice, name }))) return;
    current.lossAccepted = true;
  }
  // Asked before serializing, as saveFile does: the picker needs the click.
  let chosen: FsHandle | null = null;
  if (!isNative() && window.showSaveFilePicker) {
    try {
      chosen = await window.showSaveFilePicker({ suggestedName: name });
    } catch (e) {
      if ((e as DOMException)?.name === "AbortError") return;
      console.error("save-as picker failed, falling back to a download", e);
    }
  }
  if (current !== state.session) return;
  await editor.commitPending?.(); // before the revision is taken: committing is a change
  if (current !== state.session) return;
  const revision = current.revision;
  let bytes: Uint8Array | undefined;
  let picked: PickedDocument | null = null;
  try {
    bytes = await editor.getBytes?.();
    if (!bytes) {
      engine.notificationSink.error(t("notify.cannotSave"));
      return;
    }
    if (isNative()) {
      try {
        picked = await createDocumentNative(name, target.mime);
      } catch (e) {
        if (!(e instanceof NoDocumentCreatorError)) throw e;
        await saveBytesNative(bytes, name);
        return;
      }
      if (!picked) return;
      await writeDocumentNative(picked.uri, bytes);
    } else if (chosen) {
      const w = await chosen.createWritable();
      await w.write(bytes);
      await w.close();
    } else {
      downloadBytes(bytes, name);
    }
  } catch (e) {
    console.error("save failed", e);
    engine.notificationSink.error(t(saveFailureKey(e, false)));
    return;
  }
  // Never replace newer work with the exported copy.
  if (current !== state.session || current.revision !== revision) return;
  const savedName = picked?.name ?? chosen?.name ?? name;
  const copy = bytes.slice();
  const links = picked ? { nativeUri: picked.uri, nativeWritable: true } : undefined;
  const reopened = await openBuffer(copy.buffer as ArrayBuffer, savedName, chosen ? "fs" : "upload", chosen, target.mime, null, links);
  if (reopened && picked) {
    void rememberRecent({ kind: "android", name: picked.name, uri: picked.uri, key: picked.key });
  } else if (chosen) {
    void rememberRecent({ kind: "handle", name: chosen.name, handle: chosen });
  }
  setStatus(t("status.savedAs", { name: savedName }));
}

function confirmUtf8(label: string): boolean {
  const warning = t("status.encodingUtf8");
  if (label === "utf-8") return window.confirm(t("app.lossySaveConfirm", { warnings: warning }));
  return window.confirm(warning + "\n\n" + t("app.save") + " (" + label + " → UTF-8)?");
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
    if (!window.confirm(t("app.lossySaveConfirm", { warnings: warnings.join("\n") }))) return "cancel";
    s.lossAccepted = true;
    return "save";
  }
  const answer = await chooseBetween(t("app.lossyTitle"), t("app.lossyBody", { warnings: warnings.join("\n") }), t("app.lossyCopy"), t("app.lossyAnyway"));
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
    picked = await createDocumentNative(a.parentName, "application/octet-stream");
  } catch (e) {
    if (e instanceof NoDocumentCreatorError) return saveBytesNative(bytes, a.parentName);
    throw e;
  }
  if (!picked) return false;
  try {
    await writeDocumentNative(picked.uri, bytes);
  } catch (e) {
    void deleteDocumentNative(picked.uri); // created empty by the sheet
    throw e;
  }
  a.parentNativeUri = picked.uri;
  a.parentNativeWritable = true;
  a.parentName = picked.name;
  return true;
}

async function saveIntoArchive(a: ArchiveContext): Promise<void> {
  const s = state.session;
  if (!s?.editor) return;
  const top = navStack[navStack.length - 1];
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
      engine.notificationSink.error(t("notify.cannotSave"));
      return;
    }
    entryData = await entryBytes(a.path, lock && plainEntry.length ? await lock.relock(new Uint8Array(plainEntry)) : plainEntry);
  } catch (e) {
    console.error("serialize archive entry failed", e);
    engine.notificationSink.error(t("notify.saveFailed"));
    return;
  }
  let newArchive: Uint8Array;
  try {
    // Re-packing needs every entry, so the archive is materialized here (only on save-back, not on browse).
    const repacked = await withEntry(new Uint8Array(await a.archiveBlob.arrayBuffer()), a.path, entryData, a.lock);
    if (!repacked) {
      engine.notificationSink.error(t("notify.archiveNotWritable", { name: a.parentName })); // the entry can still be downloaded
      return;
    }
    newArchive = repacked;
  } catch (e) {
    console.error("re-pack archive failed", e);
    engine.notificationSink.error(t("notify.saveFailed"));
    return;
  }
  try {
    const where = archiveDestination(a, isNative());
    if (where === "original") {
      await writeDocumentNative(a.parentNativeUri!, newArchive);
    } else if (where === "ask") {
      if (!(await saveArchiveAsNative(a, newArchive))) return;
    } else if (where === "handle") {
      const w = await a.parentHandle!.createWritable();
      await w.write(newArchive);
      await w.close();
    } else {
      downloadBytes(newArchive, a.parentName);
    }
  } catch (e) {
    console.error("archive save failed", e);
    engine.notificationSink.error(t(saveFailureKey(e, false)));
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
  if (s !== state.session) {
    savedAfterSwitch(s, snapshot, undefined, false);
    return;
  }
  snapshot.finish();
  scheduleAutosave();
  updateUI();
  setStatus(s.dirty ? t("app.unsavedChanges") : t("status.savedToArchive", { name: a.parentName }));
}

let stepping = false;
/** Open the previous (-1) or next (+1) file of the archive or file set the document came from. */
async function stepSibling(delta: -1 | 1): Promise<void> {
  const s = state.session;
  const link = s?.siblings;
  if (!s || !link || stepping) return;
  const to = stepTarget(link, delta);
  if (to === null) return;
  stepping = true;
  try {
    await guardedStep(!!s.dirty, keepingCurrent, () => openSibling(s, link.set, to));
  } finally {
    stepping = false;
    updateSiblingNav();
  }
}

/** Mount one file of a set; an archive entry is read only now, and keeps its archive for Save and Back. */
async function openSibling(from: Session, set: SiblingSet, at: number): Promise<boolean> {
  const siblings = { set, at };
  // Its edited copy, kept when the user stepped away from it, comes back rather than the original.
  const kept = docList.list().find((d) => d.dirty && d.links.siblings?.set === set && d.links.siblings.at === at);
  if (kept) {
    await switchToDoc(kept.id);
    return true;
  }
  if (set.kind === "files") {
    const p = set.files[at]!;
    return openLocalFile(p.file, p.handle ? "fs" : "upload", p.handle, { siblings });
  }
  const a = from.archive;
  const name = set.names[at]!;
  if (!a) return false;
  let data: Uint8Array | Blob;
  try {
    data = await readSibling(set, name);
  } catch (e) {
    console.error("reading the archive entry failed", e);
    engine.notificationSink.error(t("notify.readFailed", { what: name }));
    return false;
  }
  const base = name.split("/").pop() || name;
  const links = { archive: { ...a, path: name }, siblings };
  if (!(data instanceof Uint8Array)) return openLocalFile(data instanceof File ? data : new File([data], base), "archive", null, links);
  const buf = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  return openBuffer(buf, base, "archive", null, undefined, null, links);
}

// Return to the archive (or other document) the current entry was opened from.
/** Close the document and return to the start screen. Its recovery copy goes too, or a reload would reopen it. */
async function closeDocument(): Promise<void> {
  if (!confirmDiscard()) return;
  navStack.length = 0;
  updateBackBtn();
  const id = state.session?.id;
  if (id) await store.remove(id).catch(() => undefined);
  await mountDoc({ text: "", filename: null, encoding: { label: "utf-8", bom: false } });
}

async function goBack(): Promise<void> {
  if (!confirmDiscard()) return;
  const snap = navStack.pop();
  updateBackBtn();
  if (!snap) return;
  await mountDoc(mountFromSnapshot(snap));
}

/** One Android back step: fullscreen, then an open popup, then the document; false on the start screen. */
function androidBack(): boolean {
  const step = backStep({
    fullscreen: !!document.fullscreenElement,
    viewMenu: viewSwitcher.isPopoverOpen(),
    docSwitcher: docSwitcher.isOpen(),
    palette: palette.isOpen(),
    layer: [...document.querySelectorAll<HTMLElement>(".modal")].some((m) => !m.hidden) || toolUi.isPanelOpen(),
    editorDialog: !!document.querySelector(".ot-pcd-card"),
    editorBack: () => !!state.session?.editor?.back?.(),
    navDepth: navStack.length,
    onWelcome: !!welcomeEl,
  });
  // Dialogs and panels, the app's and an editor's own, close on Escape like on desktop.
  const escape = (el: EventTarget | null): void => void el?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  switch (step) {
    case "exitFullscreen":
      void document.exitFullscreen();
      break;
    case "closeViewMenu":
      viewSwitcher.closePopover();
      break;
    case "closeDocSwitcher":
      docSwitcher.close(true);
      break;
    case "closePalette":
      closePalette();
      break;
    case "escapeLayer":
      escape(document.activeElement ?? document);
      break;
    case "escapeEditorDialog":
      escape(document.querySelector(".ot-pcd-card"));
      break;
    case "editor":
      break;
    case "previousDocument":
      void goBack();
      break;
    case "closeDocument":
      void closeDocument();
      break;
    case "leave":
      return false;
  }
  return true;
}

// --- new document (format chosen up front) -----------------------------------

function openNewDialog(): void {
  newDialog.open();
}

/** Carries out the New dialog's choice. */
async function createFromDialog(c: NewChoice): Promise<void> {
  if (c.score) {
    navStack.length = 0;
    updateBackBtn();
    await mountDoc({ binary: true, bytes: c.score, filename: null, encoding: { label: "utf-8", bom: false }, formatId: "mscz", editorId: "score", docOptions: {}, created: true });
    return;
  }
  await createNew(c.formatId, c);
}

/** Create a blank document of a format (null = plain text) and open it in its editor. */
async function createNew(
  formatId: string | null,
  o: { paper: Paper; orient: "portrait" | "landscape"; paginated: boolean; direction: "ltr" | "rtl" | "vertical" },
): Promise<void> {
  const { paper, orient, paginated, direction } = o;
  const descriptor = formatId ? engine.formats.byId(formatId) : null;
  navStack.length = 0; // a new document is a fresh nav root
  updateBackBtn();

  // Binary formats (docx/odt/sheets/pdf) need a real blank file, opened in their editor.
  if (descriptor?.manifest.binary && formatId) {
    const bytes = await blankTemplate(formatId, paper, orient, direction);
    if (!bytes) {
      engine.notificationSink.error(t("notify.formatLoadFailed", { format: formatId }));
      return;
    }
    await mountDoc({
      binary: true,
      bytes,
      filename: null,
      encoding: { label: "utf-8", bom: false },
      formatId,
      editorId: descriptor.manifest.defaultEditor ?? null,
      docOptions: { paginated },
      created: true,
    });
    return;
  }

  // Text formats start blank in the text editor; the View switcher offers richer surfaces.
  // Exception: formats that opt into blankInDefaultEditor (e.g. subtitles) open a new blank
  // straight in their native editor, since that surface is the whole point of the format.
  const blankEditor =
    descriptor?.manifest.blankInDefaultEditor && descriptor.manifest.defaultEditor
      ? descriptor.manifest.defaultEditor
      : engine.fallbackEditorId;
  await mountDoc({
    text: "",
    filename: null,
    encoding: { label: "utf-8", bom: false },
    formatId,
    editorId: blankEditor,
    created: true,
  });
}

// --- opening indicator -------------------------------------------------------

/** A large document is read in one synchronous pass, during which the page cannot paint. Opening
    anything used to leave the previous screen frozen with no sign that work was happening. */
let loadingEl: HTMLElement | null = null;
let loadingTimer = 0;
let loadingSince = 0;
function beginLoading(name: string | null): void {
  // Already under way (Android reads the file before it is mounted): name it, keep the clock.
  if (loadingEl) {
    if (name) loadingEl.querySelector(".ot-loading-label")!.textContent = t("loading.openingFile", { name });
    return;
  }
  window.clearTimeout(loadingTimer);
  const since = loadingSince || Date.now();
  loadingSince = since;
  // Not shown at all for a quick open, so ordinary files do not flash a spinner.
  loadingTimer = window.setTimeout(() => showLoading(name), Math.max(0, 250 - (Date.now() - since)));
}
function showLoading(name: string | null): void {
  window.clearTimeout(loadingTimer);
  if (loadingEl) return;
  const el = document.createElement("div");
  el.className = "ot-loading";
  el.setAttribute("role", "status");
  const label = document.createElement("span");
  label.className = "ot-loading-label";
  label.textContent = name ? t("loading.openingFile", { name }) : t("loading.opening");
  el.append(document.createElement("span"), label);
  (el.firstElementChild as HTMLElement).className = "ot-loading-spinner";
  editorEl.appendChild(el);
  loadingEl = el;
}
/** Show now and let it paint, before work that blocks the main thread. */
async function paintLoading(name: string | null): Promise<void> {
  showLoading(name);
  await new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
}
function endLoading(): void {
  window.clearTimeout(loadingTimer);
  loadingSince = 0;
  loadingEl?.remove();
  loadingEl = null;
}

// --- start screen ------------------------------------------------------------

let welcomeEl: HTMLElement | null = null;

// Word and spreadsheets first: the documents people most often start from scratch.
const QUICK_NEW = (): QuickNew[] => [
  { id: "docx", label: t("welcome.docx"), ext: "DOCX", tint: "#2b579a" },
  { id: "xlsx", label: t("welcome.xlsx"), ext: "XLSX", tint: "#217346" },
  { id: "pdf", label: t("welcome.pdf"), ext: "PDF", tint: "#d93025" },
  { id: "markdown", label: t("welcome.md"), ext: "MD", tint: "#7c3aed" },
  { id: null, label: t("welcome.txt"), ext: "TXT", tint: "#64748b" },
];

function showWelcome(recent?: RecentView[]): void {
  hideWelcome();
  const s = getSettings();
  welcomeEl = renderWelcome(
    t,
    QUICK_NEW(),
    {
      openRecent: (id) => void openRecent(id),
      forgetRecent: (id) => void forgetRecentFile(id),
      open: () => void openFile(),
      newDialog: () => openNewDialog(),
      create: (id) => void keepingCurrent(() => createNew(id, { paper: s.pageSize as Paper, orient: "portrait", paginated: s.paginated, direction: "ltr" })),
      formats: () => openFormats(),
      dismiss: () => { hideWelcome(); state.session?.editor?.focus(); },
    },
    { native: isNative(), recent },
  );
  editorEl.appendChild(welcomeEl);
  document.getElementById("app")?.classList.add("ot-starting");
  if (!recent) void refreshWelcomeRecent();
}

async function usableRecent(): Promise<RecentEntry[]> {
  try {
    return usableHere(await listRecent(), isNative());
  } catch {
    return [];
  }
}

const recentView = (e: RecentEntry): RecentView => recentViewOf(e, getLocale());

async function refreshWelcomeRecent(): Promise<void> {
  const list = await usableRecent();
  if (welcomeEl && list.length) setWelcomeRecent(welcomeEl, list.map(recentView));
}

async function openPicked(picked: PickedDocument, opts: { source?: string; remember?: boolean } = {}): Promise<void> {
  await openLocalFile(picked.file, opts.source ?? "content", null, { nativeUri: picked.uri, nativeWritable: picked.writable }, picked.buffer);
  // A grant that dies with this run would leave a recent entry that cannot be reopened.
  openedFromDisk({ kind: "android", name: picked.name, uri: picked.uri, key: picked.key }, picked.file, opts.remember !== false);
}

async function openRecent(id: string): Promise<void> {
  await keepingCurrent(() => reopenRecent(id));
}
async function reopenRecent(id: string): Promise<void> {
  const entry = await getRecent(id);
  if (!entry) return;
  const gone = async (): Promise<void> => {
    await forgetRecentFile(id);
    engine.notificationSink.warn(t("welcome.recentGone", { name: entry.name }));
  };
  try {
    if (entry.kind === "android") {
      const picked = await reopenDocumentNative(entry.uri, needsBytes);
      if (!picked) return gone();
      await openPicked(picked);
      return;
    }
    // The click is the gesture a browser needs before it will grant access again.
    const h = entry.handle;
    let perm = (await h.queryPermission?.({ mode: "readwrite" })) ?? "granted";
    if (perm !== "granted") perm = (await h.requestPermission?.({ mode: "readwrite" })) ?? "denied";
    if (perm !== "granted") return; // the user said no: leave the entry for another time
    const file = await h.getFile();
    await openLocalFile(file, "fs", h as unknown as FsHandle);
    openedFromDisk({ kind: "handle", name: file.name, handle: h }, file);
  } catch (e) {
    console.error("recent file reopen failed", e);
    await gone();
  }
}

async function forgetRecentFile(id: string): Promise<void> {
  const entry = await forgetRecent(id).catch(() => undefined);
  if (entry?.kind === "android") void forgetDocumentNative(entry.uri);
  if (welcomeEl) setWelcomeRecent(welcomeEl, (await usableRecent()).map(recentView));
}

// The start screen's header: Commands (the same palette as Ctrl/Cmd+K) and Settings.
document.getElementById("btn-start-commands")?.addEventListener("click", () => openPalette());
// With a document open: a phone has no Ctrl+K, and everything else lives in the palette.
commandsBtn.addEventListener("click", () => openPalette());
document.getElementById("btn-start-settings")?.addEventListener("click", () => settingsDialog.open());
{
  const kbd = document.getElementById("start-cmd-kbd");
  const keys = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘ K" : "Ctrl K";
  if (kbd) kbd.textContent = keys;
  commandsBtn.title = `${t("welcome.commands")} (${keys.replace(" ", "+")})`;
}

function hideWelcome(): void {
  welcomeEl?.remove();
  welcomeEl = null;
  document.getElementById("app")?.classList.remove("ot-starting");
}

// --- editor switching (text is the canonical hand-off) -----------------------

async function changeEditor(
  editorId: string,
  opts: { force?: boolean; remember?: boolean } = {},
): Promise<void> {
  if (!state.session?.editor || (editorId === state.session.editorId && !opts.force)) return;
  // Switch protocol: serialize current model to canonical text, then remount. The
  // hook lets future tools veto or warn on a lossy hand-off. Binary formats have no text,
  // so carry the current bytes across the switch (e.g. image viewer -> image editor);
  // otherwise the new editor receives no image and fails to load.
  const from = state.session;
  const text = state.session.editor.getText();
  const switchBytes = state.session.binary ? ((await state.session.editor.getBytes?.()) ?? null) : null;
  if (state.session !== from) return; // another document opened meanwhile
  const carry = carryOver(from);
  const ctx = await engine.events.runHook("willChangeEditor", {
    sessionId: state.session.id,
    toEditor: editorId,
    cancel: false,
  });
  if (ctx.cancel || state.session !== from) return;
  // Remembered as the choice for this format, unless the switch was not the person's:
  // following a collaboration session into its editor must not rewrite their default.
  if (state.session.formatId && opts.remember !== false) {
    prefs[state.session.formatId] = editorId;
    savePrefs();
  }
  const switched = await mountDoc({
    text,
    bytes: switchBytes,
    binary: state.session.binary,
    mime: state.session.mime,
    filename: state.session.filename,
    encoding: state.session.encoding,
    uri: state.session.uri,
    fileHandle: state.session.fileHandle,
    formatId: state.session.formatId,
    editorId,
    carry,
    forceFresh: opts.force,
  });
  if (switched) updateUI();
}

// --- wire up -----------------------------------------------------------------

// Surface notifications visibly (they previously only reached the console) in an assertive
// aria-live region so errors are seen and announced by screen readers.
const toastEl = $("toast");
let toastTimer: ReturnType<typeof setTimeout> | undefined;
function showToast(msg: string, kind: "info" | "warn" | "error"): void {
  toastEl.textContent = msg;
  toastEl.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.className = "toast";
    toastEl.textContent = "";
  }, 5000);
}
engine.notificationSink = {
  info: (m) => { console.info("[omnitext]", m); showToast(m, "info"); },
  warn: (m) => { console.warn("[omnitext]", m); showToast(m, "warn"); },
  error: (m) => { console.error("[omnitext]", m); showToast(m, "error"); },
};
// Before any AI feature fetches its model, ask once and remember (Settings > AI downloads).
installRemoteConsent((m) => showToast(m, "info"));
// In the build that packages the Tesseract engine, OCR loads it from here, not from the CDN.
installBundledOcrEngine();

const HOST_ACTIONS: Record<HostAction, () => void> = {
  prevFile: () => void stepSibling(-1),
  nextFile: () => void stepSibling(1),
  newDocument: () => openNewDialog(),
  close: () => void closeDocument(),
  openFolder: () => void openFolderAsPlaylist(),
  settings: () => settingsDialog.open(),
  save: () => void saveFile(),
  open: () => void openFile(),
  palette: () => (palette.isOpen() ? closePalette() : openPalette()),
  print: () => printDoc(),
};

// Global shortcuts. Cmd/Ctrl+S saves and Cmd/Ctrl+O opens, overriding the browser's
// "save page"/"open file" so the app owns them (richdoc leaves save to the host).
document.addEventListener("keydown", (e) => {
  const action = hostShortcut(e, !!state.session?.siblings);
  if (!action) return;
  e.preventDefault();
  HOST_ACTIONS[action]();
});

// Print / Save-as-PDF: print CSS (app.css @media print) hides the app chrome and prints
// only the editor surface, so the browser's print dialog can render or save it to PDF.
//
// An editor that virtualizes hands over a full rendering first. Print takes the DOM as it
// finds it, and a surface holding only the visible rows printed only those: a long text
// file came out as its first page. The sheet is emptied again afterwards so it never
// shows on screen or ages into a stale copy of a document that has since changed.
/** Resolves when the app is on screen again, i.e. the system print UI is done with it. */
function backFromPrintUi(): Promise<void> {
  return new Promise((resolve) => {
    const finish = (): void => {
      document.removeEventListener("visibilitychange", onVisible);
      clearTimeout(timer);
      resolve();
    };
    const onVisible = (): void => {
      if (document.visibilityState === "visible") finish();
    };
    document.addEventListener("visibilitychange", onVisible);
    // Printing may never hide the app at all, and the sheet is invisible on screen, so a
    // long stop is a safety net rather than a deadline anyone waits on.
    const timer = setTimeout(finish, 120_000);
  });
}

// A quick second tap started a second WebView print, which Android's WebView answers with a
// crash ("printing is already pending"). Not held until printing ends: that can take 2 minutes.
let lastPrintTap = 0;
function printDoc(): void {
  if (Date.now() - lastPrintTap < 3000) return;
  lastPrintTap = Date.now();
  void (async () => {
    // A document that is already printable (a PDF) goes to the printer as itself. How it
    // gets there is the host's business, because it differs: a frame of its own in the
    // browser, Android's printer in the app. Either failing falls through to the surface.
    const file = await state.session?.editor?.printableFile?.();
    if (file) {
      const name = state.session?.filename ?? "document.pdf";
      if (isNative() ? await printFileNative(file.bytes, name) : await printPdfBytes(file.bytes)) return;
    }
    await printSurface();
  })();
}

function printSurface(): Promise<void> {
  return printDocument(state.session?.editor?.printable?.() ?? null, {
    fill: (sheet) => (sheet ? printSheetEl.replaceChildren(sheet) : printSheetEl.replaceChildren()),
    useSheet: (on) => document.documentElement.classList.toggle("printing-sheet", on),
    print: async () => {
      if (await printNative(state.session?.filename ?? t("notify.documentWord"))) {
        await backFromPrintUi(); // the system reads the page after that call returns
        return;
      }
      await new Promise<void>((resolve) => {
        window.addEventListener("afterprint", () => resolve(), { once: true });
        window.print();
      });
    },
  });
}

// --- export ------------------------------------------------------------------

/** What the current editor can export the document as. */
function exportTargets(): ExportTarget[] {
  try {
    return state.session?.editor?.exports?.() ?? [];
  } catch {
    return [];
  }
}

const exportEntry = (target: ExportTarget): PaletteEntry => ({ label: t("app.exportAs", { format: target.label }), run: () => void exportAs(target) });

/** Writes the document in another format, as a new file beside it; the open one stays as it is. */
async function exportAs(target: ExportTarget): Promise<void> {
  let pill: HTMLElement | null = null;
  const progress = (f: number) => {
    if (!pill) {
      pill = document.createElement("div");
      pill.className = "ot-export-progress";
      pill.setAttribute("role", "status");
      document.body.append(pill);
    }
    pill.textContent = t("app.exporting", { format: target.label, percent: String(Math.round(f * 100)) });
  };
  try {
    const out = await target.build(progress);
    if (out === null) return;
    const bytes = typeof out === "string" ? new TextEncoder().encode(out) : out;
    const base = (state.session?.filename ?? t("app.untitled")).replace(/\.[^./]*$/, "");
    await saveFileAs(bytes, `${base}${target.suffix ?? ""}${target.ext}`, target.mime);
  } catch (e) {
    console.error("export failed", e);
    engine.notificationSink.error(t("app.exportFailed", { message: e instanceof Error ? e.message : String(e) }));
  } finally {
    (pill as HTMLElement | null)?.remove();
  }
}

/** One format goes straight out; several are offered in the palette. */
function exportDoc(): void {
  const targets = exportTargets();
  if (targets.length === 1) void exportAs(targets[0]!);
  else if (targets.length) openPalette(targets.map(exportEntry));
}

exportBtn.addEventListener("click", exportDoc);

$("btn-new").addEventListener("click", openNewDialog);
$("btn-open").addEventListener("click", () => void openFile());
$("btn-save").addEventListener("click", () => void saveFile());
printBtn.addEventListener("click", printDoc);
// An editor whose own print button cannot work on this platform routes it here instead
// (richdoc in the app: its print opens a window and calls window.print(), which a WebView
// does not implement). One print path, whichever button was pressed.
backBtn.addEventListener("click", () => void goBack());
$("btn-close").addEventListener("click", () => void closeDocument());
// --- encoding pill: shows the decode in use; click re-decodes the original bytes ----
initEncodingPill(encBtnEl, () => (state.session?.srcBytes && !state.session.binary ? state.session.encoding.label : null), (enc) => void reopenWithEncoding(enc));
async function reopenWithEncoding(enc: string): Promise<void> {
  if (!state.session?.srcBytes) return;
  if (!confirmDiscard()) return; // re-decoding replaces any unsaved edits
  const src = state.session.srcBytes;
  const dec = decodeBytes(src, enc);
  const mounted = await mountDoc({
    text: dec.text,
    filename: state.session.filename,
    encoding: dec.encoding,
    uri: state.session.uri,
    fileHandle: state.session.fileHandle,
    formatId: state.session.formatId,
    gzipName: state.session.gzipName,
    srcBytes: src,
    links: carryOver(state.session),
  });
  if (mounted && dec.lossyOnSave) setStatus(t("status.encodingUtf8"));
}

filenameEl.addEventListener("click", renameDoc);
filenameEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    renameDoc();
  }
});
// New keeps the current document in Previous documents (keepingCurrent asks only when it cannot).
const newDialog = initNewDialog({ formats: NEW_FORMATS, confirmDiscard: () => true, create: (c) => keepingCurrent(() => createFromDialog(c)).then(() => undefined) });

// --- install dialog (…/#install) --------------------------------------------
initInstall({ trapModalTab, ready: i18nReady });

// --- settings dialog ---------------------------------------------------------
// The dialog itself lives in settings-dialog.ts; what a setting means to the running
// document is decided here.
const settingsDialog = initSettingsDialog({
  trapModalTab,
  // Surfaces that sample colors at mount (CodeMirror and friends) only pick up a new
  // palette by being rebuilt. Binary/read-only editors (media, image, PDF, ...) draw
  // their own chrome, so remounting them is pointless and would restart playback.
  onThemeChanged: () => remountForTheme(),
});
const remountForTheme = (): void => {
  if (state.session?.editorId && !state.session.binary) void changeEditor(state.session.editorId, { force: true });
};
// index.html marked the root before the first paint; this also puts in the filters dark pages use.
applyDocumentCanvas();
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  applyDocumentCanvas();
  if (getSettings().theme === "system") remountForTheme();
});

// --- command palette (Cmd/Ctrl+K) ---------------------------------------------
// One searchable list over everything actionable: core actions, every command in
// the engine registry (tools contribute there), and the current document's views.
const palette = createPalette();
/** The Supported formats catalogue, from the registered manifests (no editor is loaded). */
function openFormats(): void {
  const creatable = new Set(buildNewFormatOptions(engine.formats.list()).flatMap((o) => (o.id ? [o.id] : [])));
  const rows = buildFormatRows({
    formats: engine.formats.list(),
    editorOf: (f) => engine.resolve(f).editor.manifest,
    editable: (f) => engine.editorChoices(f).some((c) => c.reason !== "fallback" && !c.editor.manifest.readOnly),
    creatable,
    viewLabel: editorLabel,
  });
  openFormatsCatalogue(rows, {
    title: t("welcome.formats"),
    search: t("welcome.formatsSearch"),
    none: (q) => t("welcome.formatsNone", { q }),
    count: (n) => t("welcome.formatsCount", { n }),
    opensIn: (view) => t("welcome.opensIn", { view }),
    cap: { create: t("welcome.capCreate"), edit: t("welcome.capEdit"), view: t("welcome.capView") },
    close: t("app.close"),
  });
}

const openPalette = (entries?: PaletteEntry[]): void => palette.open(entries ?? paletteEntries());
const closePalette = (): void => palette.close();

/** The open file's bytes (a text draft as it stands, edits included), or why it cannot be sent. */
async function transferSource(): Promise<Outgoing | { blocked: string }> {
  const s = state.session;
  if (!s?.editor || !s.filename) return { blocked: "transfer.blockedNone" };
  if (s.secret || isPrivate(s)) return { blocked: "transfer.blockedPrivate" };
  if (collabActive()) return { blocked: "transfer.blockedCollab" };
  // Never stale disk bytes in place of a draft: an unsaved binary document is refused for now.
  if (s.dirty && s.binary) return { blocked: "transfer.blockedDirty" };
  const type = s.mime ?? "";
  const tooBig = (n: number) => n > TRANSFER_MAX;
  const at = s.editor.getPosition?.();
  const place = at && s.editorId ? { editor: s.editorId, at } : undefined;
  let bytes: Uint8Array | null = null;
  if (!s.binary) {
    // The revision on screen now, written as Save would write it; the save itself never runs,
    // so the phone keeps its unsaved edits.
    bytes = captureSave(s).textBytes(() => false);
    if (!bytes && s.dirty) return { blocked: "transfer.draftFailed" };
    if (bytes && s.dirty) return tooBig(bytes.byteLength) ? { blocked: "transfer.failTooBig" } : { name: s.filename, type, bytes, draft: true, ...(place ? { place } : {}) };
  }
  else if (!s.touched && s.srcBinary) bytes = s.srcBinary;
  else {
    const blob = !s.touched && s.blob ? s.blob
      : s.nativeUri ? await stagedBlob(s.nativeUri).catch(() => null)
      : s.fileHandle ? await s.fileHandle.getFile().catch(() => null)
      : null;
    if (blob && tooBig(blob.size)) return { blocked: "transfer.failTooBig" };
    if (blob) bytes = new Uint8Array(await blob.arrayBuffer());
  }
  if (!bytes) return { blocked: "transfer.blockedUnavailable" };
  if (tooBig(bytes.byteLength)) return { blocked: "transfer.failTooBig" };
  return { name: s.filename, type, bytes, ...(place ? { place } : {}) };
}

async function openTransfer(): Promise<void> {
  const deps = {
    turnServers: () => turnServers(getSettings().turn).servers,
    openCopy: async (file: File, offer: Offer) => {
      await keepingCurrent(() => openSelection([{ file, handle: null }], "upload"));
      const s = state.session;
      if (!s?.editor || s.filename !== file.name) return;
      if (offer.draft) {
        // Not saved anywhere yet: closing asks first, and the first Save asks where.
        if (!s.binary) s.lastSavedText = "";
        s.dirty = true;
        updateUI();
      }
      if (offer.place && offer.place.editor === s.editorId) s.editor.setPosition?.(offer.place.at);
    },
  };
  if (!isNative()) return (await import("./tools/transfer/ui")).openReceive(deps);
  const src = await transferSource();
  if ("blocked" in src) return void engine.notificationSink.warn(t(src.blocked));
  (await import("./tools/transfer/ui")).openSend(deps, src);
}

function paletteEntries(): PaletteEntry[] {
  const sib = state.session?.siblings;
  return buildPaletteEntries({
    run: {
      newDocument: () => openNewDialog(),
      open: () => void openFile(),
      save: () => void saveFile(),
      print: () => printDoc(),
      close: () => void closeDocument(),
      settings: () => settingsDialog.open(),
      formats: () => openFormats(),
      transfer: () => void openTransfer(),
      openFolder: () => void openFolderAsPlaylist(),
      savePlaylist: () => void savePlaylist(),
      step: (by) => void stepSibling(by),
      switchTo: (id) => void switchToDoc(id),
      changeEditor: (id) => void changeEditor(id),
    },
    hasPlaylist: !!activeQueue(),
    transfer: isNative() ? (!state.session?.filename ? undefined : state.session.dirty && !state.session.binary ? "sendDraft" : "send") : "receive",
    siblings: sib ? { at: sib.at, count: sib.set.names.length } : undefined,
    docs: docList.list(),
    exports: exportTargets().map(exportEntry),
    commands: engine.commands.list(),
    views: state.viewChoices.map((c) => ({ id: c.editor.manifest.id, label: editorLabel(c.editor.manifest.id) })),
    currentEditorId: state.session?.editorId,
  });
}

// Show the save-state dot's meaning as a brief tooltip: on tap (touch has no hover) and on
// keyboard focus (no hover either), so keyboard users get the same hint.
let dirtyTip: HTMLElement | null = null;
let dirtyTipTimer: ReturnType<typeof setTimeout> | undefined;
const showDirtyTip = () => {
  if (!dirtyTip) {
    dirtyTip = document.createElement("div");
    dirtyTip.className = "ot-tip";
    document.body.appendChild(dirtyTip);
  }
  dirtyTip.textContent = dirtyEl.title;
  const r = dirtyEl.getBoundingClientRect();
  dirtyTip.style.left = `${r.left}px`;
  dirtyTip.style.top = `${r.bottom + 6}px`;
  dirtyTip.hidden = false;
  clearTimeout(dirtyTipTimer);
  dirtyTipTimer = setTimeout(() => {
    if (dirtyTip) dirtyTip.hidden = true;
  }, 2200);
};
const hideDirtyTip = () => {
  clearTimeout(dirtyTipTimer);
  if (dirtyTip) dirtyTip.hidden = true;
};
dirtyEl.addEventListener("click", showDirtyTip);
dirtyEl.addEventListener("focus", showDirtyTip);
dirtyEl.addEventListener("blur", hideDirtyTip);

window.addEventListener("beforeunload", (e) => {
  if ((state.session?.dirty || docList.hasDirty()) && !openingExternal()) {
    e.preventDefault();
    e.returnValue = "";
  }
});

// --- workspace + UI providers for tools, then register tools -----------------

engine.workspace = createWorkspace({
  mountDoc,
  openBuffer,
  openLocalFile: (file, scheme, handle, links) => openLocalFile(file, scheme, handle, links),
  changeEditor,
  confirmDiscard,
  print: printDoc,
  exportFile(name, bytes) {
    // Save/share an in-memory file (e.g. extract one archive entry).
    if (isNative()) void saveBytesNative(bytes, name);
    else {
      downloadBytes(bytes, name);
      // A browser download can be silent (no prompt, no bar), so say it happened.
      setStatus(t("status.downloaded", { name }));
    }
  },
  forget: (id) => store.remove(id),
  pushNav(snapshot) {
    navStack.push(snapshot);
    updateBackBtn();
  },
  updateUI,
  setStatus,
  scheduleAutosave,
});
engine.ui = toolUi.ui;

// --- startup: an "Open with" file, else crash recovery, else a blank doc ------

// A file shared to the installed PWA via the OS share sheet: the service worker caught
// the POST, stashed the file in a cache, and redirected here with a marker. Returns true
// if one was opened. The marker is cleared from the URL either way so a reload does not
// re-open the same file.
async function maybeOpenSharedFile(): Promise<boolean> {
  if (!location.search.includes("share-target") || typeof caches === "undefined") return false;
  history.replaceState(null, "", location.pathname);
  try {
    const cache = await caches.open("omnitext-share");
    const res = await cache.match("shared-file");
    if (!res) return false;
    await cache.delete("shared-file");
    const blob = await res.blob();
    if (!blob.size) return false;
    const name = decodeURIComponent(res.headers.get("X-Filename") ?? "shared");
    const type = res.headers.get("Content-Type") ?? "";
    // As a File through openLocalFile, so a shared video or archive streams from the blob
    // rather than being read into memory whole.
    await openLocalFile(new File([blob], name, type ? { type } : {}), "intent", null);
    return true;
  } catch (e) {
    console.error("shared file open failed", e);
    return false;
  }
}

// Open a file handed to us via the OS "Open with"; returns true if one was pending.
// It goes through openLocalFile, the same path a dropped file takes, so a video or an archive
// streams from the staged copy instead of being read into memory whole.
let startupDone = false;
async function maybeOpenPendingFile(): Promise<boolean> {
  // Reading a large file from its content URI takes a while: the spinner covers that too.
  beginLoading(null);
  try {
    return await openPendingFile();
  } finally {
    endLoading();
  }
}
async function openPendingFile(): Promise<boolean> {
  let opened;
  try {
    opened = await getOpenedFile(needsBytes);
  } catch (e) {
    // The OS did ask us to open something. Say that it failed rather than showing a blank
    // document and letting it look as though nothing had been asked for.
    const name = e instanceof OpenedFileError ? e.filename : "";
    console.error("opened-file read failed", e);
    engine.notificationSink.error(t("notify.readFailed", { what: name || t("notify.documentWord") }));
    return false;
  }
  if (!opened) {
    const shared = takeSharedSelection();
    if (!shared) return false;
    try {
      await keepingCurrent(() => openNativeSelection(shared));
    } catch (e) {
      console.error("shared files open failed", e);
      engine.notificationSink.error(t("notify.readFailed", { what: t("notify.documentWord") }));
    }
    return true;
  }
  // Already running: the document on screen is kept in Previous documents, not discarded.
  // Opened from the file explorer with write access: the same link a picked document gets,
  // so Save writes back to the file rather than offering a copy to share.
  await keepingCurrent(async () => {
    if (opened.uri && opened.writable) {
      const key = opened.key || opened.uri;
      await openPicked({ ...opened, uri: opened.uri, key, writable: true }, { source: "intent", remember: opened.persisted });
    } else {
      // Read-only: the link cannot save, but it tells a second open of the same file.
      await openLocalFile(opened.file, "intent", null, opened.uri ? { nativeUri: opened.uri, nativeWritable: false } : undefined, opened.buffer);
      if (opened.uri) openedFromDisk({ kind: "android", name: opened.name, uri: opened.uri, key: opened.key || opened.uri }, opened.file, false);
    }
  });
  return true;
}

async function start(): Promise<void> {
  await i18nReady;
  applyDom(); // resolve the static [data-i18n] attributes in index.html
  for (const [id, keys] of [["btn-new", "Ctrl+Alt+N"], ["btn-open", "Ctrl+O"], ["btn-save", "Ctrl+S"], ["btn-print", "Ctrl+P"], ["btn-close", "Ctrl+Alt+W"], ["btn-settings", "Ctrl+Alt+,"]] as const) {
    const b = $(id);
    b.title = `${b.title} (${shortcutLabel(keys)})`;
  }
  engine.registerTool(historyTool); // registered after i18n so its button title is translated
  engine.registerTool(collabTool);
  void SessionStore.requestPersistent();
  void store.prune(state.session?.id ?? null).catch(() => undefined); // old crash-recovery snapshots go at boot

  // Fullscreen (a video, a slideshow) should own the whole screen on the phone: the
  // WebView leaves the system bars on top of it unless the app is told to hide them.
  document.addEventListener("fullscreenchange", () => void setImmersive(!!document.fullscreenElement));

  // Android back steps out one level (fullscreen, a popup, the document); false lets the app close.
  window.omnitextBack = androidBack;

  // A file opened while the app is already running arrives on the next resume; pull it then.
  document.addEventListener("visibilitychange", () => {
    if (startupDone && document.visibilityState === "visible") void maybeOpenPendingFile();
  });
  // Android also says so directly, for a file opened while the app stays visible (split screen).
  window.addEventListener("omnitextNewIntent", () => {
    if (startupDone) void maybeOpenPendingFile();
  });

  // The app died opening a large file in a heavy view: ask how to open it before Android
  // hands the same file over again, or recovery brings it back, and it dies once more.
  // Temporary files left by a crash or a closed tab.
  void sweepSpool().catch(() => undefined);
  const crashed = heavyMarker.take(localStorage);
  if (crashed) {
    const view = editorLabel(crashed.editorId);
    const body = t("large.crashBody", { name: crashed.name, size: formatSize(crashed.size / 1e6), view });
    const answer = await chooseBetween(t("large.crashTitle"), body, t("large.openText"), t("large.openIn", { view }));
    heavyOverride.set(localStorage, crashed.name, answer === "second" ? crashed.editorId : engine.fallbackEditorId);
  }

  // A file shared to the app, or one it was launched with via "Open with", wins over
  // crash recovery, whichever of them finishes first.
  await bootDocument<DocSnapshot>({
    osOpen: () => launchOpen,
    openers: [maybeOpenSharedFile, maybeOpenPendingFile],
    loadSnapshot: async () => {
      try {
        return (await store.loadLatest()) ?? null;
      } catch (e) {
        console.error("recovery load failed", e);
        return null;
      }
    },
    mountSnapshot: mountRecovered,
    mountBlank: async () => void (await mountDoc({ text: "", filename: null, encoding: { label: "utf-8", bom: false } })),
  });
  startupDone = true;
  docSwitcher.refresh(); // its title, now translated
  void relistKeptDocs();
}

type PermissionHandle = FileSystemFileHandle & {
  queryPermission?(o: { mode: string }): Promise<PermissionState>;
  requestPermission?(o: { mode: string }): Promise<PermissionState>;
};

/** A file too large to store came back with only its edits: reopen the file and put them back over it. */
async function mountRecoveredEdits(last: DocSnapshot): Promise<boolean> {
  const name = last.filename ?? "";
  let edits = last.edits as PieceEdits;
  let file: File | null = null;
  let links: SessionLinks | undefined;
  const handle = last.fileHandle as PermissionHandle | null | undefined;
  if (last.nativeUri && isNative()) {
    file = (await reopenDocumentNative(last.nativeUri).catch(() => null))?.file ?? null;
    links = { nativeUri: last.nativeUri, nativeWritable: !!last.nativeWritable };
    // The app reads a fresh copy of the document, dated now: only its size and lines can be checked.
    const { modified: _copyTime, ...rest } = edits;
    edits = rest;
  } else if (handle) {
    if ((await handle.queryPermission?.({ mode: "readwrite" }).catch(() => "denied")) !== "granted") {
      // Reading the file again needs the person's say-so, and a click to ask the browser with.
      const answer = await chooseBetween(t("large.recoverTitle"), t("large.recoverBody", { name }), t("large.recoverOpen"), t("large.recoverDiscard"));
      if (answer === "second") {
        await store.remove(last.id).catch(() => undefined);
        return false;
      }
      if (answer !== "first" || (await handle.requestPermission?.({ mode: "readwrite" }).catch(() => "denied")) !== "granted") return false;
    }
    file = await handle.getFile().catch(() => null);
  }
  if (!file) {
    // A file manager's grant ends with the app: keep the edits for when the file is opened again.
    if (last.nativeUri && isNative()) {
      engine.notificationSink.error(t("large.recoverReopen", { name }));
      return false;
    }
    engine.notificationSink.error(t("large.recoverChanged", { name }));
    await store.remove(last.id).catch(() => undefined);
    return false;
  }
  return mountDoc({
    blob: file,
    binary: true,
    formatId: GENERIC_LARGE_TEXT,
    filename: last.filename,
    encoding: last.encoding,
    uri: last.uri,
    fileHandle: (handle as unknown as FsHandle) ?? null,
    mime: last.mime,
    recovered: true,
    sessionId: last.id,
    restoreEdits: edits,
    ...(links ? { links } : {}),
  });
}

/** Put the crash-recovery snapshot back on screen; false if there was nothing to restore. */
async function mountRecovered(last: DocSnapshot): Promise<boolean> {
  if (last.edits) return mountRecoveredEdits(last);
  // A recovered read-only viewer (media/image/archive) has nothing to restore; skip it
  // so it does not auto-reopen a large file that collides with the users own open.
  const recDesc = last.formatId ? engine.formats.byId(last.formatId) : null;
  const recReadOnly = !!(recDesc && engine.resolve(recDesc)?.editor?.manifest?.readOnly);
  // Recovered work is unsaved by definition, or it would not have been kept; shown as saved, it
  // could be dropped like a saved file. From a picked Android document it still saves back there.
  const native = { startDirty: true, ...(last.nativeUri ? { links: { nativeUri: last.nativeUri, nativeWritable: !!last.nativeWritable } } : {}) };
  if (last.binary && last.bytes?.length && !recReadOnly) {
    await mountDoc({
      bytes: last.bytes,
      binary: true,
      filename: last.filename,
      encoding: last.encoding,
      uri: last.uri,
      formatId: last.formatId,
      mime: last.mime,
      recovered: true,
      sessionId: last.id,
      ...native,
    });
    return true;
  }
  if (last.text) {
    await mountDoc({
      text: last.text,
      lineEnding: last.lineEnding,
      filename: last.filename,
      encoding: last.encoding,
      uri: last.uri,
      formatId: last.formatId,
      recovered: true,
      sessionId: last.id,
      ...native,
    });
    return true;
  }
  return false;
}

void start();

// PWA service worker: production web builds only. The Capacitor app ships its
// assets locally and the dev server must never be cached.
if (import.meta.env.PROD && !isNative() && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").then((reg) => {
      settingsDialog.setRegistration(reg);
      const announce = (worker: ServiceWorker | null) => {
        worker?.addEventListener("statechange", () => {
          if (worker.state === "installed" && navigator.serviceWorker.controller)
            showToast(t("notify.updateReady"), "info");
        });
      };
      announce(reg.installing);
      reg.addEventListener("updatefound", () => announce(reg.installing));
    }).catch((e) => console.warn("[omnitext] service worker registration failed", e));
  });

  // Another window let a new build in, so this one is now the odd one out: its cached
  // chunks are gone from the new cache. Say so before a lazy import fails.
  navigator.serviceWorker.addEventListener("message", (e) => {
    if ((e.data as { type?: string } | null)?.type === "omnitext-activated" && !settingsDialog.isApplyingUpdate())
      showToast(t("notify.updateApplied"), "info");
  });
}
