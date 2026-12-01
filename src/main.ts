import "./app.css";
import { detectArchiveKind, readArchiveAsync, writeArchiveAsync } from "./core/archive";
import { gunzipAsync, gzipAsync } from "./core/zip";
import { contentFormatFor } from "./core/sniff";
import { bootDocument } from "./core/boot";
import { printDocument, printPdfBytes } from "./core/print";
import { installBundledOcrEngine } from "./ocr-engine";
import { installRemoteConsent } from "./remote-consent";
import { applyDocumentCanvas, initSettingsDialog } from "./settings-dialog";
import { OmnitextEngine } from "./core/engine";
import { decodeBytes, detectLineEnding, encodeText, exceedsTextDecodeLimit, hasUtf16Bom, looksBinary, looksUtf16, ENCODINGS, type LineEnding } from "./core/encoding";
import {
  createDocumentNative,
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
  writeDocumentNative,
  type PickedDocument,
} from "./core/platform";
import { renderWelcome, welcomeWanted, type QuickNew, type RecentView } from "./core/welcome";
import { forgetRecent, getRecent, listRecent, rememberRecent, type RecentEntry } from "./core/recent-files";
import { filterEntries, type PaletteEntry } from "./core/palette";
import { isQuotaError } from "./core/retention";
import { SessionStore, type DocSnapshot } from "./core/session-store";
import { adoptViewButton } from "./editors/own-bar";
import { codemirrorEditor } from "./editors/codemirror";
import { milkdownEditor } from "./editors/milkdown";
import { docxEditor } from "./editors/docx";
import { docEditor } from "./editors/doc";
import { odtEditor } from "./editors/odt";
import { rtfEditor } from "./editors/rtf";
import { previewEditor } from "./editors/preview";
import { quillEditor } from "./editors/quill";
import { sheetEditor } from "./editors/sheet";
import { tableEditor } from "./editors/table";
import { treeEditor } from "./editors/tree";
import { cssFormat } from "./formats/css";
import { csvFormat } from "./formats/csv/index";
import { dotenvFormat } from "./formats/dotenv";
import { htmlFormat } from "./formats/html";
import { iniFormat } from "./formats/ini";
import { javascriptFormat } from "./formats/javascript";
import { jsonFormat } from "./formats/json";
import { json5Format } from "./formats/json5";
import { docxFormat } from "./formats/docx";
import { docFormat } from "./formats/doc";
import { markdownFormat } from "./formats/markdown";
import { odsFormat } from "./formats/ods";
import { odtFormat } from "./formats/odt";
import { propertiesFormat } from "./formats/properties";
import { pythonFormat } from "./formats/python";
import { sqlFormat } from "./formats/sql";
import { shellFormat } from "./formats/shell";
import { tomlFormat } from "./formats/toml";
import { tsvFormat } from "./formats/tsv";
import { typescriptFormat } from "./formats/typescript";
import { pdfFormat } from "./formats/pdf";
import { rtfFormat } from "./formats/rtf";
import { xlsFormat, xlsTextFormat } from "./formats/xls";
import { sheetExportFormatFor, sheetExportFormats } from "./formats/sheet-export";
import { xlsxFormat } from "./formats/xlsx";
import { xmlFormat } from "./formats/xml";
import { yamlFormat } from "./formats/yaml";
import { imageEditor } from "./editors/image";
import { scoreEditor } from "./editors/score";
import { filerobotEditor } from "./editors/filerobot";
import { mediaEditor } from "./editors/media";
import { archiveEditor } from "./editors/archive";
import { binaryEditor } from "./editors/binary";
import { latexPreviewEditor } from "./editors/latexpreview";
import { svgEditor } from "./editors/svgeditor";
import { geoEditor } from "./editors/geoeditor";
import { subtitleEditor } from "./editors/subtitle";
import { psdViewer } from "./editors/psdviewer";
import { aiViewer } from "./editors/aiviewer";
import { fontViewer } from "./editors/fontviewer";
import { sqliteViewer } from "./editors/sqliteviewer";
import { ipynbViewer } from "./editors/ipynbviewer";
import { emailViewer } from "./editors/emailviewer";
import { pimViewer } from "./editors/pimviewer";
import { walletViewer } from "./editors/walletviewer";
import { pdfCraftEditor } from "./editors/pdfcraft";
import { openingExternal } from "./core/external";
import { tiffViewer } from "./editors/tiffviewer";
import { torrentViewer } from "./editors/torrentviewer";
import { model3dViewer } from "./editors/model3dviewer";
import { parquetViewer } from "./editors/parquetviewer";
import { heicViewer } from "./editors/heicviewer";
import { ebookViewer } from "./editors/ebookviewer";
import { dxfViewer } from "./editors/dxfviewer";
import { dicomViewer } from "./editors/dicomviewer";
import { traceViewer } from "./editors/traceviewer";
import { recordsViewer } from "./editors/recordsviewer";
import { rawViewer } from "./editors/rawviewer";
import { pptxCraftEditor } from "./editors/pptxcraft";
import { epubEditor } from "./editors/epub";
import { pptxFormat } from "./formats/pptx";
import { epubFormat } from "./formats/epub";
import { latexFormat } from "./formats/latex";
import { svgFormat } from "./formats/svg";
import { geojsonFormat } from "./formats/geojson";
import { kmlFormat } from "./formats/kml";
import { kmzFormat } from "./formats/kmz";
import { gpxFormat } from "./formats/gpx";
import { pdfScoreXml } from "./editors/score-pdf";
import { abcFormat, guitarproFormat, midiFormat, mscxFormat, msczFormat, musicxmlFormat, mxlFormat, scorePdfFormat } from "./formats/musicxml";
import { topojsonFormat } from "./formats/topojson";
import { wktFormat } from "./formats/wkt";
import { srtFormat } from "./formats/srt";
import { vttFormat } from "./formats/vtt";
import { assFormat } from "./formats/ass";
import { ssaFormat } from "./formats/ssa";
import { microdvdFormat } from "./formats/microdvd";
import { lrcFormat } from "./formats/lrc";
import { ttmlFormat } from "./formats/ttml";
import { sbvFormat } from "./formats/sbv";
import { samiFormat } from "./formats/sami";
import { mpl2Format } from "./formats/mpl2";
import { ytjsonFormat } from "./formats/ytjson";
import { spruceFormat } from "./formats/spruce";
import { ttxtSubFormat } from "./formats/ttxtsub";
import { shpFormat } from "./formats/shp";
import { psdFormat } from "./formats/psd";
import { aiFormat } from "./formats/ai";
import { fontFormat } from "./formats/font";
import { pkpassFormat } from "./formats/pkpass";
import { healthCardFormat } from "./formats/healthcard";
import { boardingPassFormat } from "./formats/boardingpass";
import { sqliteFormat } from "./formats/sqlite";
import { ipynbFormat } from "./formats/ipynb";
import { emlFormat } from "./formats/eml";
import { msgFormat } from "./formats/msg";
import { icsFormat } from "./formats/ics";
import { vcfFormat } from "./formats/vcf";
import { tiffFormat } from "./formats/tiff";
import { torrentFormat } from "./formats/torrent";
import { model3dFormat } from "./formats/model3d";
import { parquetFormat } from "./formats/parquet";
import { heicFormat } from "./formats/heic";
import { ebookFormat } from "./formats/ebook";
import { dxfFormat } from "./formats/dxf";
import { dwgFormat } from "./formats/dwg";
import { dicomFormat } from "./formats/dicom";
import { perfettoFormat } from "./formats/perfetto";
import { chromeTraceFormat } from "./formats/chrometrace";
import { systraceFormat } from "./formats/systrace";
import { traceFormats } from "./formats/trace-formats";
import { arrowFormat } from "./formats/arrow";
import { rawFormat } from "./formats/raw";
import { profileFormats } from "./formats/profiles";
import { profileViewer } from "./editors/profileviewer";
import { isTraceArchive } from "traceview";
import { historyTool } from "./tools/history";
import { collabTool } from "./tools/collab";
import { makeTextFormats, TEXT_FORMAT_TABLE } from "./formats/codemirror-formats";
import { blankTemplate, BLANK_BINARY_FORMATS, PAPER_FORMATS, type Paper } from "./formats/blank-templates";
import {
  GENERIC_ARCHIVE,
  GENERIC_BINARY,
  GENERIC_IMAGE,
  GENERIC_MEDIA,
  makeGenericViewerFormats,
  makeViewerFormats,
} from "./formats/binary-viewers";
import { applyDom, getLocale, initI18n, t } from "./i18n";
import { initInstall } from "./install";
import { activeQueue, handOverFiles, naturalCompare, pickFolderFiles, relativePath } from "./core/media-handoff";
import { dropHandles, readDropped } from "./core/dropped";
import { saveFile as saveFileAs } from "./core/save-file";
import { getSettings } from "./settings";
import type {
  EditorInstance,
  EditorResolution,
  ExportTarget,
  FormatDescriptor,
  FormatModule,
  TextEncoding,
  UIContributions,
  Workspace,
} from "./core/types";

declare global {
  interface Window {
    showOpenFilePicker?: (opts?: unknown) => Promise<FsHandle[]>;
    showSaveFilePicker?: (opts?: { suggestedName?: string }) => Promise<FsHandle>;
    omnitextBack?: () => boolean;
  }
}
interface FsHandle {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: Uint8Array): Promise<void>; close(): Promise<void> }>;
}

// --- engine + module registration (descriptors only; impls load on demand) ----

// The PDF editor runs on the PDF engine (see vite.config.ts); a dev build without it opens PDFs as plain data.
const engine = new OmnitextEngine({ fallbackEditorId: "codemirror", preferredByFormat: { ...(__CRAFT_PDF__ ? { pdf: "pdfcraft" } : {}), ...(__CRAFT_DECK__ ? { pptx: "pptxcraft" } : {}) } });
engine.registerEditor(codemirrorEditor);
engine.registerEditor(tableEditor);
engine.registerEditor(previewEditor);
engine.registerEditor(treeEditor);
engine.registerEditor(milkdownEditor);
engine.registerEditor(quillEditor);
if (__CRAFT_PDF__) engine.registerEditor(pdfCraftEditor);
engine.registerEditor(rtfEditor);
engine.registerEditor(odtEditor);
engine.registerEditor(docxEditor);
engine.registerEditor(docEditor);
engine.registerEditor(sheetEditor);
engine.registerEditor(imageEditor);
engine.registerEditor(scoreEditor);
engine.registerEditor(filerobotEditor);
engine.registerEditor(mediaEditor);
engine.registerEditor(archiveEditor);
engine.registerEditor(latexPreviewEditor);
engine.registerEditor(svgEditor);
engine.registerEditor(geoEditor);
engine.registerEditor(subtitleEditor);
engine.registerEditor(psdViewer);
engine.registerEditor(aiViewer);
engine.registerEditor(fontViewer);
engine.registerEditor(sqliteViewer);
engine.registerEditor(ipynbViewer);
engine.registerEditor(emailViewer);
engine.registerEditor(pimViewer);
engine.registerEditor(walletViewer);
engine.registerEditor(tiffViewer);
engine.registerEditor(torrentViewer);
engine.registerEditor(model3dViewer);
engine.registerEditor(parquetViewer);
engine.registerEditor(heicViewer);
engine.registerEditor(ebookViewer);
engine.registerEditor(dxfViewer);
engine.registerEditor(dicomViewer);
engine.registerEditor(traceViewer);
engine.registerEditor(recordsViewer);
engine.registerEditor(rawViewer);
engine.registerEditor(profileViewer);
if (__CRAFT_DECK__) engine.registerEditor(pptxCraftEditor);
engine.registerEditor(epubEditor);
engine.registerEditor(binaryEditor);
const FORMATS: FormatDescriptor[] = [
  jsonFormat,
  json5Format,
  markdownFormat,
  csvFormat,
  tsvFormat,
  xlsxFormat,
  xlsFormat,
  pdfFormat,
  rtfFormat,
  odtFormat,
  docxFormat,
  docFormat,
  odsFormat,
  latexFormat,
  svgFormat,
  geojsonFormat,
  kmlFormat,
  kmzFormat,
  gpxFormat,
  musicxmlFormat,
  mxlFormat,
  msczFormat,
  mscxFormat,
  topojsonFormat,
  wktFormat,
  srtFormat,
  vttFormat,
  assFormat,
  ssaFormat,
  microdvdFormat,
  lrcFormat,
  ttmlFormat,
  sbvFormat,
  samiFormat,
  mpl2Format,
  ytjsonFormat,
  spruceFormat,
  ttxtSubFormat,
  shpFormat,
  psdFormat,
  aiFormat,
  yamlFormat,
  xmlFormat,
  tomlFormat,
  iniFormat,
  htmlFormat,
  cssFormat,
  javascriptFormat,
  typescriptFormat,
  pythonFormat,
  sqlFormat,
  shellFormat,
  dotenvFormat,
  propertiesFormat,
];
for (const f of FORMATS) engine.registerFormat(f);
// Scores scoredit only reads: opened, never created.
for (const f of [abcFormat, guitarproFormat, midiFormat, scorePdfFormat]) engine.registerFormat(f);
// The long tail of text formats (highlighting via CodeMirror). Registered for opening
// existing files; the New dialog stays the curated FORMATS list above.
for (const f of makeTextFormats()) engine.registerFormat(f);
// Image / audio / video viewer formats (read-only), plus generic ones for MIME-class routing.
for (const f of makeViewerFormats()) engine.registerFormat(f);
for (const f of makeGenericViewerFormats()) engine.registerFormat(f);
// Office/book viewers (read-only, open-only: not offered in the New dialog).
engine.registerFormat(pptxFormat);
engine.registerFormat(epubFormat);
// After xlsFormat, so a real .xls stays the default for its extension.
engine.registerFormat(xlsTextFormat);
// Spreadsheet exports under a web page or XML name: claimed by content in openBuffer, never by name.
for (const f of sheetExportFormats) engine.registerFormat(f);
// Data/design/PIM viewers (open-only). ipynb/ics/vcf are text (raw editing via the text
// editor); font/sqlite/eml/msg/tiff/torrent are binary.
engine.registerFormat(fontFormat);
engine.registerFormat(pkpassFormat);
engine.registerFormat(healthCardFormat);
engine.registerFormat(boardingPassFormat);
engine.registerFormat(sqliteFormat);
engine.registerFormat(ipynbFormat);
engine.registerFormat(emlFormat);
engine.registerFormat(msgFormat);
engine.registerFormat(icsFormat);
engine.registerFormat(vcfFormat);
engine.registerFormat(tiffFormat);
engine.registerFormat(torrentFormat);
engine.registerFormat(model3dFormat);
engine.registerFormat(parquetFormat);
engine.registerFormat(heicFormat);
engine.registerFormat(ebookFormat);
engine.registerFormat(dxfFormat);
engine.registerFormat(dwgFormat);
engine.registerFormat(dicomFormat);
engine.registerFormat(perfettoFormat);
engine.registerFormat(chromeTraceFormat);
engine.registerFormat(systraceFormat);
for (const f of traceFormats) engine.registerFormat(f);
engine.registerFormat(arrowFormat);
engine.registerFormat(rawFormat);
for (const f of profileFormats) engine.registerFormat(f);

const store = new SessionStore();

// Friendly labels for editor ids (shown in the switcher and status pill); from i18n,
// falling back to the raw id when a label is missing.
const editorLabel = (id: string): string => {
  const key = `app.editors.${id}`;
  const label = t(key);
  return label === key ? id : label;
};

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

interface Session {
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
  /** The original .gz filename when the document was opened from a gzip wrapper:
      saving re-compresses and writes back under this name. */
  gzipName: string | null;
  /** Text documents: the original bytes, kept so "reopen with encoding" can re-decode. */
  srcBytes: ArrayBuffer | null;
  /** The on-disk Blob/File when the document was opened without loading its bytes (large
      media/archives). Lets the archive viewer stream, and drill-in/back reuse the source. */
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

interface ArchiveContext {
  archiveBlob: Blob; // the current archive as a Blob (materialized to bytes only on save-back)
  path: string; // this entry's path inside the archive
  parentName: string; // the archive's filename (for saving)
  parentHandle: FsHandle | null; // the archive's file handle, for in-place save on the web
}

// Back navigation: opening an archive entry pushes the archive here so a back button returns.
interface NavSnapshot {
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
const navStack: NavSnapshot[] = [];
function updateBackBtn(): void {
  backBtn.hidden = navStack.length === 0;
}

let session: Session | null = null;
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

// --- DOM ---------------------------------------------------------------------

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as T;
};
const editorEl = $("editor");
const printSheetEl = $("printsheet");
const filenameEl = $("filename");
const dirtyEl = $("dirty");
const saveBtn = $("btn-save");
const newBtn = $("btn-new");
const printBtn = $("btn-print");
const exportBtn = $("btn-export");
const backBtn = $<HTMLButtonElement>("btn-back");
// Tool buttons that asked to be hidden on a read-only document (see addToolbarButton).
const readOnlyHiddenTools = new Set<HTMLElement>();
const reasonEl = $("reason");
const statusTextEl = $("status-text");
const statusEl = $("status");
const encBtnEl = $("enc-btn");
const formatLabelEl = $("format-label");
const viewBtn = $<HTMLButtonElement>("view-btn");
const viewLabelEl = $("view-label");
const fileInput = $<HTMLInputElement>("file-input");
const toolsEl = $("tools");
const panelEl = $("panel");
const panelTitleEl = $("panel-title");
const panelBodyEl = $("panel-body");
const newDlgEl = $("newdlg");
const newFormatInput = $<HTMLInputElement>("new-format-input");
const newFormatList = $<HTMLUListElement>("new-format-list");
const newFormatOptsEl = $("new-format-opts");
// A new MuseScore score: scoredit's own form (title, instruments, key, time...), made on demand.
const newScoreOptsEl = $("new-score-opts");
let newScoreForm: import("scoredit").NewScoreForm | null = null;
const newPaperSel = $<HTMLSelectElement>("new-paper");
const newOrientSel = $<HTMLSelectElement>("new-orientation");
const newPaginatedChk = $<HTMLInputElement>("new-paginated");
const newDirectionSel = $<HTMLSelectElement>("new-direction");

// Format is a read-only label for the active document: it is determined by the file's
// content/extension on open, or chosen up front in the New dialog. Switching the format
// of an open document is meaningless for binary files (xlsx/pdf/docx/odt) and would
// discard their bytes, so it is not offered inline.
function setFormatLabel(current: string | null): void {
  formatLabelEl.textContent = current ?? t("app.plainText");
}

// The View switcher: an eye button (bottom-right). One view -> hidden; two -> a click
// toggles directly; three+ -> a click opens a popover. Current choices are kept here.
let viewChoices: EditorResolution[] = [];
let releaseViewSwitcher: (() => void) | null = null;
/** Put the switcher in the shown editor's own bar when it has one, and back in the status bar otherwise. */
function placeViewSwitcher(instance: EditorInstance): void {
  releaseViewSwitcher?.();
  releaseViewSwitcher = null;
  const slot = instance.viewSwitcherSlot?.();
  if (slot) releaseViewSwitcher = adoptViewButton(slot);
  // the shown editor's own status bar controls, before the encoding and view buttons
  statusEl.querySelector(".status-items")?.remove();
  const items = instance.statusItems?.();
  if (items) {
    items.classList.add("status-items");
    statusEl.insertBefore(items, encBtnEl);
  }
  refreshStatusBar();
}
function populateEditorSelect(choices: EditorResolution[], currentId: string): void {
  viewChoices = choices;
  // the PDF editor has no second view worth switching to and needs no status line of its own
  viewBtn.hidden = choices.length <= 1 || currentId === "pdfcraft" || currentId === "pptxcraft"; // nothing to switch to
  viewLabelEl.textContent = editorLabel(currentId);
  refreshStatusBar();
}

function updateUI(): void {
  filenameEl.textContent = session?.filename ?? t("app.untitled");
  // Read-only surfaces (Preview, viewers) cannot save: hide Save and the dirty dot. New
  // belongs to a document being authored, and tools that act on edits (history) opt out
  // the same way, so a video is not framed by controls that do nothing to it. The command
  // palette still offers New for anyone who wants it here.
  const readOnly = !!session?.readOnly;
  // A cue list on paper is nobody's idea of a subtitle file, so that surface says so and
  // the button goes rather than printing something no one asked for.
  printBtn.hidden = !!session?.unprintable;
  exportBtn.hidden = exportTargets().length === 0;
  saveBtn.hidden = readOnly;
  dirtyEl.hidden = readOnly;
  newBtn.hidden = readOnly;
  for (const b of readOnlyHiddenTools) b.hidden = readOnly;
  const modified = !!session?.dirty;
  dirtyEl.classList.toggle("is-modified", modified);
  dirtyEl.title = modified ? t("app.unsavedChanges") : t("app.allSaved");
  setFormatLabel(session?.formatId ?? null);
  if (session?.editorId) viewLabelEl.textContent = editorLabel(session.editorId);
  // Encoding pill: only for text documents whose original bytes are re-decodable. Shows
  // the decode plus the file's BOM and line ending; clicking still reopens with an encoding.
  // A score has no use for its text encoding: the pill would keep the status bar up for nothing.
  encBtnEl.hidden = !session || session.binary || !session.srcBytes || session.editorId === "score";
  if (session && !encBtnEl.hidden) {
    const parts = [session.encoding.label];
    if (session.encoding.bom) parts.push("BOM");
    const eol = lineEndingLabel(session.lineEnding);
    if (eol) parts.push(eol);
    encBtnEl.textContent = parts.join(" · ");
  } else {
    encBtnEl.textContent = "";
  }
  refreshStatusBar();
}

// Short status-bar label for a line ending; "none" (no line breaks) shows nothing.
function lineEndingLabel(eol: LineEnding | undefined): string {
  switch (eol) {
    case "lf": return "LF";
    case "crlf": return "CRLF";
    case "cr": return "CR";
    case "mixed": return t("app.lineEndingMixed");
    default: return "";
  }
}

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
  const empty = !statusTextEl.textContent && encBtnEl.hidden && viewBtn.hidden && !statusEl.querySelector(".status-items");
  statusEl.hidden = empty;
}

// --- core flow ---------------------------------------------------------------

interface MountOpts {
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
  /** A view switch within the same document (keeps other editors alive for undo). */
  isSwitch?: boolean;
  /** Per-document editor options chosen at creation (e.g. richdoc pagination). */
  docOptions?: { paginated?: boolean };
  /** Remount even when a cached editor of the same id could be reused (theme change). */
  forceFresh?: boolean;
}

// Bumped by every mountDoc: an open that is no longer the latest stops at its next await.
let openSeq = 0;

/** Mounts a document; false when a later open superseded this one (nothing was changed). */
async function mountDoc(opts: MountOpts): Promise<boolean> {
  const seq = ++openSeq;
  const superseded = (): boolean => seq !== openSeq;
  const binary = !!opts.binary;
  if (!opts.isSwitch) beginLoading(opts.filename ?? null);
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
  if (descriptor?.manifest.nativeEditor === "archive" && !opts.isSwitch && !opts.editorId && (opts.blob || bytes)) {
    if (await isTraceArchive(opts.blob ?? new Blob([bytes as BlobPart]), opts.filename ?? "")) descriptor = engine.formats.byId("tracearchive") ?? descriptor;
    if (superseded()) return false;
  }
  const formatId = descriptor?.manifest.id ?? null;

  // Choose the editor: explicit, else a saved per-format preference, else resolution.
  const choices = engine.editorChoices(descriptor);
  const wantEditorId = opts.editorId ?? (formatId ? prefs[formatId] : undefined);
  let chosen =
    choices.find((c) => c.editor.manifest.id === wantEditorId) ?? engine.resolve(descriptor);

  // Load the (lazy) implementations.
  let formatModule: FormatModule | null = null;
  try {
    if (descriptor) formatModule = await descriptor.load();
  } catch (e) {
    console.error("format load failed", e);
    engine.notificationSink.error(t("notify.formatLoadFailed", { format: formatId ?? "" }));
  }
  if (superseded()) return false;

  // Pre-parse content into the format's model (from text or bytes) for the editor.
  let model: unknown = text;
  let parseError: unknown = null;
  if (formatModule) {
    try {
      model = binary
        ? (formatModule.parseBinary?.(bytes ?? new Uint8Array())?.model ?? null)
        : formatModule.parse(text).model;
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
    const fallback = engine.editors.byId("codemirror");
    if (!fallback || chosen.editor.manifest.id === "codemirror") throw e;
    engine.notificationSink.warn(
      t("notify.editorLoadFailed", { editor: editorLabel(chosen.editor.manifest.id) }),
    );
    chosen = { editor: fallback, view: "text", reason: "fallback" };
    editorModule = await fallback.load();
  }
  const isSwitch = !!opts.isSwitch;
  // The editor parses its document synchronously inside mount(), so a timer cannot fire during
  // it: for anything sizeable, put the indicator on screen before starting.
  const size = bytes?.length ?? opts.blob?.size ?? text.length;
  if (!isSwitch && size > 100_000) await paintLoading(opts.filename ?? null);
  // The last await: from here on this open owns the session and the screen.
  if (superseded()) return false;
  const targetId = chosen.editor.manifest.id;
  // Before the outgoing editor is hidden or disposed: the button must not go with it.
  releaseViewSwitcher?.();
  releaseViewSwitcher = null;
  if (!isSwitch) {
    // New document (open / create / restore): drop every cached editor and start clean.
    disposeLiveEditors();
    editorEl.innerHTML = "";
  } else if (session?.editorId) {
    // View switch: record what the outgoing editor now holds, then hide (keep alive).
    const cur = liveEditors.get(session.editorId);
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
    editorEl.appendChild(mountEl);
    instance = editorModule.create(engine.host("app"));
  }

  // A different document gets a session of its own. Reusing the id left the previous document's
  // recovery copy under it: open an xlsx, then a Markdown file you never edit, and every reload
  // brought the xlsx back. When the user was looking at a document and moved on (Open, New, a tile),
  // its copy is dropped with it: they either saved it or agreed to discard it. At launch there is
  // no such document, and unsaved work waiting to be recovered is left alone.
  const freshDoc = !isSwitch && !opts.recovered;
  const previous = session;
  if (freshDoc && previous?.editor && previous.id) void store.remove(previous.id).catch(() => undefined);
  session = {
    id: freshDoc ? crypto.randomUUID() : (previous?.id ?? crypto.randomUUID()),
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
    readOnly: !!chosen.editor.manifest.readOnly || !!descriptor?.manifest.readOnly,
    unprintable: !!chosen.editor.manifest.unprintable,
    gzipName: opts.gzipName ?? (opts.isSwitch ? (session?.gzipName ?? null) : null),
    srcBytes: opts.srcBytes ?? (opts.isSwitch ? (session?.srcBytes ?? null) : null),
    blob: opts.blob ?? (opts.isSwitch ? (session?.blob ?? null) : null),
    nativeUri: opts.isSwitch ? (session?.nativeUri ?? null) : null,
    nativeWritable: opts.isSwitch ? !!session?.nativeWritable : false,
  };
  // The opened file's line ending, for the status-bar indicator (text documents only).
  if (!binary) {
    const eol = session.srcBytes ? new Uint8Array(session.srcBytes) : new TextEncoder().encode(text);
    session.lineEnding = detectLineEnding(eol);
  }

  if (mountEl) {
    liveEditors.set(targetId, { instance, el: mountEl, text });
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
      created: !!opts.created,
      onChange: () => {
        if (!session) return;
        // A spreadsheet read from an export keeps its source text as is, so its edits count by themselves.
        session.dirty = session.binary || session.editor!.saveConverts?.()
          ? true
          : session.editor!.getText() !== session.lastSavedText;
        // Keep the active editor's cache entry current so a later switch-and-return reuses it.
        const live = liveEditors.get(session.editorId!);
        if (live && !session.binary) live.text = session.editor!.getText();
        hideWelcome(); // typed straight into the blank start: the start screen has done its job
        updateUI();
        scheduleAutosave();
        engine.events.emit("contentChanged", { sessionId: session.id });
      },
    });
    } catch (e) {
      // A throwing editor must not wedge the app: tell the user and fall back to a
      // safe surface (hex viewer for binary content, the text editor otherwise).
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
        return mountDoc({ ...opts, editorId: "codemirror", fallbackMount: true });
      }
      return true;
    }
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
  populateEditorSelect(choices, chosen.editor.manifest.id);
  placeViewSwitcher(instance);
  updateUI();
  engine.events.emit("documentOpened", { sessionId: session.id, uri: session.uri, formatId });
  const where = isNative() ? t("status.onThisDevice") : t("status.inThisBrowser");
  // A viewer keeps no edits and is never autosaved, so promising that edits are kept and
  // offering Save (which is hidden) describes a document the user does not have.
  setStatus(
    opts.recovered ? t("status.recovered")
    // A player or a viewer is plainly one: nobody opens a video expecting to edit it, and
    // the note only costs a row of the picture. Say it for the formats that do look
    // editable (slides, ebooks, RTF, raw photos), where the missing Save needs a reason.
    : session.readOnly ? (/^(audio|video|image)\//.test(session.mime ?? "") ? "" : t("status.readOnly"))
    : chosen.editor.manifest.id === "pdfcraft" || chosen.editor.manifest.id === "pptxcraft" || chosen.editor.manifest.id === "score" ? ""
    : t("status.ready", { where }),
  );
  return true;
}

async function snapshot(): Promise<DocSnapshot | null> {
  if (!session?.editor) return null;
  const base = {
    id: session.id,
    uri: session.uri,
    filename: session.filename,
    formatId: session.formatId,
    encoding: session.encoding,
    updatedAt: Date.now(),
    nativeUri: session.nativeUri ?? null,
    nativeWritable: !!session.nativeWritable,
  };
  if (!session.binary) return { ...base, text: session.editor.getText() };
  const bytes = await session.editor.getBytes?.();
  if (!bytes) return null;
  return { ...base, text: "", bytes, binary: true, mime: session.mime };
}

let autosaveBusy = false;
let storageFullWarned = false;
function scheduleAutosave(): void {
  clearTimeout(autosaveTimer);
  // Read-only viewers (media/image/archive/…) have no unsaved state to recover, and
  // snapshotting them stores the whole (possibly huge) file in IndexedDB, which crash
  // recovery would then auto-reopen (a second media player fighting the user's own open).
  if (session?.readOnly) return;
  // Binary snapshots run the editor's full export; give them a longer debounce.
  autosaveTimer = setTimeout(() => {
    if (autosaveBusy) {
      scheduleAutosave(); // an export is still running; retry after another delay
      return;
    }
    autosaveBusy = true;
    // Recovery is for unsaved work. A document with nothing unsaved drops its snapshot, so a
    // saved file is not brought back at the next launch as though its changes had been lost.
    const cleanId = session && !session.dirty ? session.id : null;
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
  }, session?.binary ? 3000 : 400);
}

// --- open / save -------------------------------------------------------------

/** A registered binary format matching the filename's extension, else null. With the first
 *  bytes, a binary format that recognises them wins over another one sharing the extension. */
function binaryFormatFor(filename: string, head?: Uint8Array): FormatDescriptor | null {
  const dot = filename.lastIndexOf(".");
  if (dot < 0) return null;
  const all = engine.formats.byExtension(filename.slice(dot));
  const sniffed = head ? all.find((f) => f.manifest.binary && f.sniffBytes?.(head)) : undefined;
  if (sniffed) return sniffed;
  const d = all[0];
  return d?.manifest.binary ? d : null;
}

// The archive format id for a file we can stream (list without loading it all), or null.
// A bare single-file .gz is NOT an archive here (it is transparently decompressed instead).
function archiveFormatForFile(name: string, mime?: string): string | null {
  const lower = name.toLowerCase();
  if (lower.endsWith(".tar.gz")) return "tar"; // trailing ext is .gz, so match by full name
  const bin = binaryFormatFor(name); // .zip/.jar/.cbz/.tar/.tgz/.7z/.rar/.cbr/.xz/.txz/.bz2/.tbz2/.tbz
  if (bin && bin.manifest.nativeEditor === "archive") return bin.manifest.id;
  if (mime === "application/zip" || mime === "application/java-archive") return GENERIC_ARCHIVE;
  return null;
}

// The media format id for a video/audio file, or null. Media plays straight from the Blob
// (mediaplay streams it), so it never needs its bytes loaded up front.
function mediaFormatForFile(name: string, mime?: string): string | null {
  const bin = binaryFormatFor(name);
  if (bin) return bin.manifest.nativeEditor === "media" ? bin.manifest.id : null; // .mid is audio/midi but a score
  const cls = (mime ?? "").split("/")[0];
  if (cls === "video" || cls === "audio") return GENERIC_MEDIA;
  return null;
}

// Open a File from disk. Archives and media stream from the Blob (listed / played on demand
// without loading the whole file); everything else reads its bytes as before.
// False when a later open superseded this one (see mountDoc).
async function openLocalFile(file: File, scheme: string, handle: FsHandle | null): Promise<boolean> {
  const streamFormat = archiveFormatForFile(file.name, file.type) ?? mediaFormatForFile(file.name, file.type);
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
    });
  }
  return openBuffer(await file.arrayBuffer(), file.name, scheme, handle, file.type);
}

/** Opens a score PDF in the score editor (mountDoc's result); null (with a notice when reading
 *  failed) when it is not one. */
async function openScorePdf(buffer: ArrayBuffer, filename: string, scheme: string, handle: FsHandle | null, mime?: string): Promise<boolean | null> {
  const bytes = new Uint8Array(buffer);
  if (String.fromCharCode(...bytes.subarray(0, 5)) !== "%PDF-") return null;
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
  return mountDoc({ bytes, binary: true, formatId: "score-pdf", filename, encoding: { label: "binary", bom: false }, uri: `${scheme}://${filename}`, fileHandle: handle, mime });
}

async function openBuffer(
  buffer: ArrayBuffer,
  filename: string,
  scheme: string,
  handle: FsHandle | null,
  mime?: string,
  gzipName: string | null = null,
): Promise<boolean> {
  // Opening a fresh file (anything but drilling into an archive entry) is a new nav root.
  if (scheme !== "archive") {
    navStack.length = 0;
    updateBackBtn();
  }
  const lower = filename.toLowerCase();
  // tar family (incl. gzip-wrapped) -> the archive viewer. Checked by full name because
  // .tar.gz's trailing extension is .gz.
  if (lower.endsWith(".tar") || lower.endsWith(".tgz") || lower.endsWith(".tar.gz")) {
    return mountDoc({
      bytes: new Uint8Array(buffer),
      binary: true,
      formatId: "tar",
      filename,
      encoding: { label: "binary", bom: false },
      uri: `${scheme}://${filename}`,
      fileHandle: handle,
      mime,
    });
  }
  // A single gzip-compressed file (foo.json.gz): transparently decompress and open the inner
  // file, so it lands in the right editor. The wrapper name (and handle) ride along so Save
  // re-compresses and writes foo.json.gz back, instead of a plain foo.json.
  if (lower.endsWith(".gz")) {
    try {
      const inner = await gunzipAsync(new Uint8Array(buffer));
      const innerBuf = inner.buffer.slice(inner.byteOffset, inner.byteOffset + inner.byteLength) as ArrayBuffer;
      return await openBuffer(innerBuf, filename.slice(0, -3), scheme, handle, undefined, filename);
    } catch (e) {
      console.error("gunzip failed", e);
    }
  }
  // A PDF engraved by notation software opens as the score it is (read-only), not as a PDF.
  const score = lower.endsWith(".pdf") ? await openScorePdf(buffer, filename, scheme, handle, mime) : null;
  if (score !== null) return score;
  // A registered binary format by extension (image/media/office/pdf) wins.
  const bin = binaryFormatFor(filename, new Uint8Array(buffer, 0, Math.min(16, buffer.byteLength)));
  if (bin) {
    return mountDoc({
      bytes: new Uint8Array(buffer),
      binary: true,
      formatId: bin.manifest.id,
      filename,
      encoding: { label: "binary", bom: false },
      uri: `${scheme}://${filename}`,
      fileHandle: handle,
      mime,
      gzipName,
    });
  }
  // The name says nothing (.bin, none, unknown) or binary bytes sit behind a text extension: go by content.
  const sniffed = contentFormatFor(new Uint8Array(buffer), filename, engine.formats);
  if (sniffed) {
    const sniffedId = sniffed.manifest.id;
    const sniffedScore = sniffedId === "pdf" ? await openScorePdf(buffer, filename, scheme, handle) : null;
    if (sniffedScore !== null) return sniffedScore;
    return mountDoc({
      bytes: new Uint8Array(buffer),
      binary: true,
      formatId: sniffedId,
      filename,
      encoding: { label: "binary", bom: false },
      uri: `${scheme}://${filename}`,
      fileHandle: handle,
      // No mime: the OS type (often octet-stream) misled us, so the format supplies its own.
      gzipName,
    });
  }
  // No extension match, but the OS told us the type: route by MIME class.
  // SVG is excluded: it is editable XML handled by the svg (vector + source) format.
  const cls = mime?.split("/")[0];
  const isZip = mime === "application/zip" || mime === "application/java-archive";
  const generic =
    mime === "image/svg+xml"
      ? null
      : isZip
        ? GENERIC_ARCHIVE
        : cls === "image"
          ? GENERIC_IMAGE
          : cls === "video" || cls === "audio"
            ? GENERIC_MEDIA
            : null;
  if (generic) {
    return mountDoc({
      bytes: new Uint8Array(buffer),
      binary: true,
      formatId: generic,
      filename,
      encoding: { label: "binary", bom: false },
      uri: `${scheme}://${filename}`,
      fileHandle: handle,
      mime,
      gzipName,
    });
  }
  // Unknown type and the content looks binary (scattered NULs / many control bytes): show
  // the hex fallback rather than decoding it into garbage text. UTF-16 text is full of
  // NULs, so a BOM overrides the sniff and routes to the text decoder below.
  if (!hasUtf16Bom(buffer) && !looksUtf16(buffer) && looksBinary(buffer)) {
    return mountDoc({
      bytes: new Uint8Array(buffer),
      binary: true,
      formatId: GENERIC_BINARY,
      filename,
      encoding: { label: "binary", bom: false },
      uri: `${scheme}://${filename}`,
      fileHandle: handle,
      mime,
      gzipName,
    });
  }
  // Too large to decode into one string and parse on the main thread without freezing the
  // tab: open it read-only in the hex viewer instead. (Binary files of any size already went
  // to their own viewers above; this catches only the text-decode path.)
  if (exceedsTextDecodeLimit(buffer.byteLength)) {
    const mounted = await mountDoc({
      bytes: new Uint8Array(buffer),
      binary: true,
      formatId: GENERIC_BINARY,
      filename,
      encoding: { label: "binary", bom: false },
      uri: `${scheme}://${filename}`,
      fileHandle: handle,
      mime,
      gzipName,
    });
    if (mounted) setStatus(t("status.tooLargeForText"));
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
  });
  if (mounted && decoded.lossyOnSave) setStatus(t("status.encodingUtf8"));
  return mounted;
}

// Replacing the current document (Open / New / drop / Back) must not silently discard
// unsaved edits; beforeunload only covers leaving the page.
function confirmDiscard(): boolean {
  if (!session?.dirty) return true;
  return window.confirm(t("app.discardConfirm"));
}

/** Default file name for an unnamed document: "untitled" + the format's extension. */
function suggestedName(): string {
  const d = session?.formatId ? engine.formats.byId(session.formatId) : null;
  const ext = d?.manifest.extensions?.[0] ?? ".txt";
  return `untitled${ext.startsWith(".") ? ext : `.${ext}`}`;
}

// Clicking the filename renames the document (archive entries keep their path).
function renameDoc(): void {
  if (!session || session.archive) return;
  const current = session.gzipName ?? session.filename ?? "";
  const input = window.prompt(t("app.saveAsPrompt"), current || suggestedName());
  if (input === null) return;
  const name = input.trim();
  if (!name) return;
  if (session.gzipName) {
    // Renaming a gz-opened file: keep compressing when the new name stays .gz.
    if (name.toLowerCase().endsWith(".gz")) {
      session.gzipName = name;
      session.filename = name.slice(0, -3);
    } else {
      session.gzipName = null;
      session.filename = name;
    }
  } else {
    session.filename = name;
  }
  updateUI();
  scheduleAutosave();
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
  const isPlaylist = (f: File): boolean => binaryFormatFor(f.name)?.manifest.id === "playlist";
  const playlist = picked.find((p) => isPlaylist(p.file));
  const media = picked
    .filter((p) => !isPlaylist(p.file) && mediaFormatForFile(p.file.name, p.file.type) !== null)
    .sort((a, b) => naturalCompare(relativePath(a.file), relativePath(b.file)));
  const first = picked.length > 1 ? (playlist ?? (media.length > 1 ? media[0] : undefined)) : undefined;
  if (!first) {
    await openLocalFile(only.file, scheme, only.handle);
    return only;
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
  const [only] = docs;
  if (!only) return;
  if (docs.length === 1) {
    await openPicked(await stageDocumentNative(only.uri));
    return;
  }
  const lower = (d: NativeDoc): string => d.name.toLowerCase();
  const isPlaylist = (d: NativeDoc): boolean => binaryFormatFor(d.name)?.manifest.id === "playlist" || /\.(m3u8?|pls|xspf)$/.test(lower(d));
  const media = docs
    .filter((d) => !isPlaylist(d) && mediaFormatForFile(d.name, d.mime) !== null)
    .sort((a, b) => naturalCompare(a.name, b.name));
  const first = docs.find(isPlaylist) ?? (media.length > 1 ? media[0] : undefined);
  if (!first) {
    await openPicked(await stageDocumentNative(only.uri));
    return;
  }
  handOverFiles(docs.map((d) => ({ name: d.name, type: d.mime, load: () => stagedBlob(d.uri) })));
  try {
    await openPicked(await stageDocumentNative(first.uri), { remember: false });
  } finally {
    handOverFiles(null);
  }
}

/** Pick a folder and play what is in it. */
async function openFolderAsPlaylist(): Promise<void> {
  if (!confirmDiscard()) return;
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
      const picked = await createDocumentNative(name, "audio/x-mpegurl");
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

async function openFile(): Promise<void> {
  if (!confirmDiscard()) return;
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
      if (opened?.handle) void rememberRecent({ kind: "handle", name: opened.file.name, handle: opened.handle });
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
  await openSelection(files.map((file) => ({ file, handle: null })), "upload");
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
  if (!confirmDiscard()) return;
  // Plain files with handles open like the picker's: saved in place and listed as recent.
  const handles = await handlesRead;
  if (handles.length === files.length && handles.every((h) => h?.kind === "file")) {
    const opened = await openSelection(files.map((file, i) => ({ file, handle: handles[i] })), "fs");
    if (opened?.handle) void rememberRecent({ kind: "handle", name: opened.file.name, handle: opened.handle });
    return;
  }
  await openSelection(files.map((file) => ({ file, handle: null })), "upload");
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
  // Already running: the same discard guard a dropped file gets. At boot there is
  // nothing to discard, and asking before the app has drawn would be its own bug.
  if (startupDone && !confirmDiscard()) return;
  launchOpen = (async () => {
    try {
      await i18nReady; // before the read, so a failure is reported in the user's language
      const picked = await Promise.all(handles.map(async (h) => ({ file: await h.getFile(), handle: h })));
      const opened = await openSelection(picked, "fs");
      if (opened?.handle) void rememberRecent({ kind: "handle", name: opened.file.name, handle: opened.handle });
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

// An editor produced a derived document (e.g. sheetedit's CSV-to-XLSX conversion):
// open it as a new unsaved document, with the usual dirty guard.
window.addEventListener("omnitext:open-bytes", async (e) => {
  const { name, bytes, mime } = (e as CustomEvent<{ name: string; bytes: Uint8Array; mime?: string }>).detail ?? {};
  if (!name || !bytes) return;
  if (!confirmDiscard()) return;
  const copy = bytes.slice();
  await openBuffer(copy.buffer as ArrayBuffer, name, "upload", null, mime);
});

/**
 * Save to a destination the user picks, then write in place on every later save. False when
 * they cancelled, so the document stays dirty instead of being called saved.
 */
let askingWhereToSave = false;
async function saveAsNative(bytes: Uint8Array, name: string): Promise<boolean> {
  // A second Save while the sheet is open would open a second one, and the document it
  // created would be left empty.
  if (askingWhereToSave) return false;
  let picked: PickedDocument | null = null;
  try {
    askingWhereToSave = true;
    const desc = session?.formatId ? engine.formats.byId(session.formatId) : null;
    picked = await createDocumentNative(name, desc?.manifest.mimeTypes?.[0] || "application/octet-stream");
  } catch (e) {
    // An older app build has no document creator: the share sheet is all there is.
    console.error("save-as unavailable, offering the share sheet instead", e);
    return saveBytesNative(bytes, name);
  } finally {
    askingWhereToSave = false;
  }
  if (!picked) return false; // cancelled
  try {
    await writeDocumentNative(picked.uri, bytes);
  } catch (e) {
    // The sheet has already created the file: clear it away rather than leave it empty.
    void deleteDocumentNative(picked.uri);
    throw e;
  }
  if (session) {
    session.nativeUri = picked.uri;
    session.nativeWritable = true;
    session.filename = picked.name;
  }
  void rememberRecent({ kind: "android", name: picked.name, uri: picked.uri, key: picked.key });
  return true;
}

async function saveFile(): Promise<void> {
  if (!session?.editor) return;
  const convert = session.editor.saveConverts?.() ?? null;
  if (convert) {
    await saveConverted(convert);
    return;
  }
  if (!confirmLossySave()) return;
  if (session.archive) {
    await saveIntoArchive(session.archive);
    return;
  }

  // A browser writes back only to a file it handed us a handle for. Without one (uploaded,
  // shared, or newly created) ask where to put it, and keep the handle so later saves write
  // there. Asked before the document is serialized, because the picker needs the click and
  // serializing a large document can outlast it.
  let chosen: FsHandle | null = null;
  if (!isNative() && !session.fileHandle?.createWritable && window.showSaveFilePicker) {
    try {
      chosen = await window.showSaveFilePicker({ suggestedName: session.filename || suggestedName() });
    } catch (e) {
      if ((e as DOMException)?.name === "AbortError") return; // dismissed: not a save
      console.error("save-as picker failed, falling back to a download", e);
    }
  }

  // Serializing the document (getBytes / getText / encodeText / gzip) and writing it out
  // both run under one try: an editor whose export throws must surface an error, not fail
  // silently and leave the user re-clicking Save on a document that never gets written.
  let savedText = "";
  try {
    let bytes: Uint8Array;
    if (session.binary) {
      const b = await session.editor.getBytes?.();
      if (!b) {
        engine.notificationSink.error(t("notify.cannotSave"));
        return;
      }
      bytes = b;
    } else {
      savedText = session.editor.getText();
      const ctx = await engine.events.runHook("beforeSave", {
        sessionId: session.id,
        text: savedText,
        cancel: false,
      });
      if (ctx.cancel) return;
      bytes = encodeText(savedText, session.encoding);
    }

    // A document that never had a name: ask for one (with the format's extension), so a
    // new DOCX/XLSX/PDF doesn't download binary bytes as "untitled.txt".
    // Both save sheets ask for the name themselves, so the prompt is for neither.
    const willAskNatively = (isNative() && !(session.nativeUri && session.nativeWritable)) || !!chosen;
    if (!session.filename) {
      if (willAskNatively) {
        session.filename = suggestedName();
      } else {
        const input = window.prompt(t("app.saveAsPrompt"), suggestedName());
        if (input === null) return; // cancelled: don't save
        session.filename = input.trim() || suggestedName();
      }
      updateUI();
    }
    let name = session.filename;
    if (session.gzipName) {
      // Opened from a gzip wrapper: write back compressed, under the original .gz name.
      bytes = await gzipAsync(bytes);
      name = session.gzipName;
    }
    const handle = session.fileHandle;
    if (isNative()) {
      // A document opened with a write grant is saved in place. Anything else (a new
      // document, a read-only provider, a file manager that granted only reading) asks
      // where to put it, and saves in place from then on.
      if (session.nativeUri && session.nativeWritable) {
        try {
          await writeDocumentNative(session.nativeUri, bytes);
        } catch (e) {
          console.error("write-back failed, asking for a destination instead", e);
          if (!(await saveAsNative(bytes, name))) return;
        }
      } else if (!(await saveAsNative(bytes, name))) {
        return;
      }
    } else if (chosen || handle?.createWritable) {
      const target = chosen ?? handle!;
      const w = await target.createWritable();
      await w.write(bytes);
      await w.close();
      if (chosen) {
        session.fileHandle = chosen as unknown as FsHandle;
        session.filename = chosen.name;
        void rememberRecent({ kind: "handle", name: chosen.name, handle: chosen });
      }
    } else {
      downloadBytes(bytes, name);
    }
  } catch (e) {
    console.error("save failed", e);
    engine.notificationSink.error(t("notify.saveFailed"));
    return;
  }

  if (!session.binary) session.lastSavedText = savedText;
  session.dirty = false;
  scheduleAutosave(); // now clean: drops the recovery snapshot through the same queue as a save
  updateUI();
  engine.events.emit("documentSaved", { sessionId: session.id, uri: session.uri ?? "download" });
  setStatus(t("status.saved"));
}

/**
 * Save a document whose own format this view never writes (a spreadsheet read from an XML or web page
 * export) as a new file, then carry on in that file. The original stays as it was.
 */
async function saveConverted(target: { ext: string; mime: string; notice: string | null }): Promise<void> {
  const current = session;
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
  let bytes: Uint8Array | undefined;
  let picked: PickedDocument | null = null;
  try {
    bytes = await editor.getBytes?.();
    if (!bytes) {
      engine.notificationSink.error(t("notify.cannotSave"));
      return;
    }
    if (isNative()) {
      picked = await createDocumentNative(name, target.mime);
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
    engine.notificationSink.error(t("notify.saveFailed"));
    return;
  }
  const savedName = picked?.name ?? chosen?.name ?? name;
  const copy = bytes.slice();
  const reopened = await openBuffer(copy.buffer as ArrayBuffer, savedName, chosen ? "fs" : "upload", chosen, target.mime);
  if (reopened && picked && session) {
    session.nativeUri = picked.uri;
    session.nativeWritable = true;
    void rememberRecent({ kind: "android", name: picked.name, uri: picked.uri, key: picked.key });
  } else if (chosen) {
    void rememberRecent({ kind: "handle", name: chosen.name, handle: chosen });
  }
  setStatus(t("status.savedAs", { name: savedName }));
}

/** Before an edited document is written in a format that drops some of it: ask, once per document. */
function confirmLossySave(): boolean {
  if (!session?.dirty || session.lossAccepted) return true;
  const warnings = session.editor?.saveWarnings?.() ?? [];
  if (!warnings.length) return true;
  if (!window.confirm(t("app.lossySaveConfirm", { warnings: warnings.join("\n") }))) return false;
  session.lossAccepted = true;
  return true;
}

function downloadBytes(bytes: Uint8Array, name: string): void {
  const blob = new Blob([bytes as BlobPart], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

// Saving an archive entry rebuilds the archive with the edited entry and writes the whole
// archive back (in place via the handle on the web, else share/download).
async function saveIntoArchive(a: ArchiveContext): Promise<void> {
  if (!session?.editor) return;
  let entryData: Uint8Array;
  try {
    const entryBytes = session.binary
      ? ((await session.editor.getBytes?.()) ?? new Uint8Array())
      : encodeText(session.editor.getText(), session.encoding);
    // A .gz entry was opened decompressed (openBuffer gunzips it): re-compress on the way
    // back in. .tar.gz/.tgz entries open as whole archives and stay compressed throughout.
    entryData =
      a.path.endsWith(".gz") && !a.path.endsWith(".tar.gz")
        ? await gzipAsync(new Uint8Array(entryBytes))
        : new Uint8Array(entryBytes);
  } catch (e) {
    console.error("serialize archive entry failed", e);
    engine.notificationSink.error(t("notify.saveFailed"));
    return;
  }
  let newArchive: Uint8Array;
  try {
    // Re-packing needs every entry, so the archive is materialized here (only on save-back,
    // not on browse). zip/tar/tgz only; libarchive formats have no write path.
    const archiveBytes = new Uint8Array(await a.archiveBlob.arrayBuffer());
    const kind = detectArchiveKind(archiveBytes);
    // Only zip/tar/tgz can be written. A 7z or a RAR reads as zero entries rather than
    // failing, so going on would write a tar holding only this file over the original and
    // lose everything else in it. Say so instead; the entry can still be downloaded.
    if (!kind) {
      engine.notificationSink.error(t("notify.archiveNotWritable", { name: a.parentName }));
      return;
    }
    const entries = await readArchiveAsync(archiveBytes);
    const idx = entries.findIndex((e) => e.name === a.path);
    if (idx >= 0) entries[idx]!.data = entryData;
    else entries.push({ name: a.path, data: entryData });
    newArchive = await writeArchiveAsync(kind, entries);
  } catch (e) {
    console.error("re-pack archive failed", e);
    engine.notificationSink.error(t("notify.saveFailed"));
    return;
  }
  try {
    if (isNative()) {
      await saveBytesNative(newArchive, a.parentName);
    } else if (a.parentHandle?.createWritable) {
      const w = await a.parentHandle.createWritable();
      await w.write(newArchive);
      await w.close();
    } else {
      downloadBytes(newArchive, a.parentName);
    }
  } catch (e) {
    console.error("archive save failed", e);
    engine.notificationSink.error(t("notify.saveFailed"));
    return;
  }
  // Keep the archive + the back-target current so a later edit or "back" sees it.
  const updated = new Blob([newArchive as BlobPart]);
  a.archiveBlob = updated;
  const top = navStack[navStack.length - 1];
  if (top?.binary) {
    top.blob = updated;
    top.bytes = undefined;
  }
  if (!session.binary) session.lastSavedText = session.editor.getText();
  session.dirty = false;
  updateUI();
  setStatus(t("status.savedToArchive", { name: a.parentName }));
}

// Return to the archive (or other document) the current entry was opened from.
/** Close the document and return to the start screen. Its recovery copy goes too, or a reload would reopen it. */
async function closeDocument(): Promise<void> {
  if (!confirmDiscard()) return;
  navStack.length = 0;
  updateBackBtn();
  const id = session?.id;
  if (id) await store.remove(id).catch(() => undefined);
  await mountDoc({ text: "", filename: null, encoding: { label: "utf-8", bom: false } });
}

async function goBack(): Promise<void> {
  if (!confirmDiscard()) return;
  const snap = navStack.pop();
  updateBackBtn();
  if (!snap) return;
  await mountDoc(
    snap.binary
      ? {
          // An archive opened by streaming carries its Blob (no bytes); everything else has bytes.
          blob: snap.blob ?? null,
          bytes: snap.blob ? null : (snap.bytes ?? new Uint8Array()),
          binary: true,
          formatId: snap.formatId,
          filename: snap.filename,
          encoding: snap.encoding,
          mime: snap.mime,
          fileHandle: snap.fileHandle,
          uri: snap.filename ? `back://${snap.filename}` : null,
        }
      : {
          text: snap.text ?? "",
          filename: snap.filename,
          formatId: snap.formatId,
          encoding: snap.encoding,
          fileHandle: snap.fileHandle,
          uri: snap.filename ? `back://${snap.filename}` : null,
        },
  );
}

/** One Android back step: fullscreen, then an open popup, then the document; false on the start screen. */
function androidBack(): boolean {
  if (document.fullscreenElement) {
    void document.exitFullscreen();
    return true;
  }
  if (viewPop) {
    closeViewPop();
    return true;
  }
  if (!paletteEl.hidden) {
    closePalette();
    return true;
  }
  const layer = [...document.querySelectorAll<HTMLElement>(".modal")].some((m) => !m.hidden) || !panelEl.hidden;
  if (layer) {
    // The open dialog or panel closes on Escape like on desktop.
    (document.activeElement ?? document).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    return true;
  }
  if (navStack.length) {
    void goBack();
    return true;
  }
  if (!welcomeEl) {
    void closeDocument();
    return true;
  }
  return false;
}

// --- new document (format chosen up front) -----------------------------------

// All formats that can be created blank: the curated text/data formats plus the long tail
// of CodeMirror text formats. Binary formats need real file bytes, so they are excluded.
interface NewFormatOption {
  id: string | null;
  label: string;
  ext: string;
  search: string;
}
function buildNewFormatOptions(): NewFormatOption[] {
  const opts: NewFormatOption[] = [{ id: null, label: t("app.plainTextOption"), ext: ".txt", search: "plain text txt" }];
  const seen = new Set<string>();
  const add = (id: string, exts: readonly string[]): void => {
    if (seen.has(id)) return;
    seen.add(id);
    opts.push({ id, label: id, ext: exts.join(" "), search: `${id} ${exts.join(" ")}`.toLowerCase() });
  };
  const creatableBinary = BLANK_BINARY_FORMATS as readonly string[];
  for (const f of FORMATS) {
    if (f.manifest.binary && !creatableBinary.includes(f.manifest.id)) continue; // binary needs a blank template
    add(f.manifest.id, f.manifest.extensions ?? []);
  }
  for (const f of TEXT_FORMAT_TABLE) add(f.id, f.exts);
  const [plain, ...rest] = opts;
  rest.sort((a, b) => a.label.localeCompare(b.label));
  return [plain!, ...rest];
}

let newFormatOpts: NewFormatOption[] = [];
let newFormatSelectedId: string | null = null;
let newFormatActive = -1; // highlighted index in the rendered list

function renderNewFormatList(query: string): void {
  const q = query.trim().toLowerCase();
  const matches = q ? newFormatOpts.filter((o) => o.search.includes(q)) : newFormatOpts;
  newFormatList.innerHTML = "";
  if (!matches.length) {
    const li = document.createElement("li");
    li.className = "combobox-empty";
    li.textContent = t("app.noMatches");
    newFormatList.appendChild(li);
  } else {
    matches.forEach((o, i) => {
      const li = document.createElement("li");
      li.setAttribute("role", "option");
      li.dataset.id = o.id ?? "";
      li.dataset.idx = String(i);
      li.innerHTML = `${escapeText(o.label)}${o.ext ? `<span class="opt-ext">${escapeText(o.ext)}</span>` : ""}`;
      li.addEventListener("mousedown", (e) => {
        e.preventDefault(); // keep focus in the input
        pickNewFormat(o);
      });
      newFormatList.appendChild(li);
    });
  }
  newFormatActive = matches.length ? 0 : -1;
  highlightNewFormat();
  newFormatList.hidden = false;
  newFormatInput.setAttribute("aria-expanded", "true");
}
function highlightNewFormat(): void {
  Array.from(newFormatList.children).forEach((li, i) => li.classList.toggle("active", i === newFormatActive));
  if (newFormatActive >= 0) (newFormatList.children[newFormatActive] as HTMLElement | undefined)?.scrollIntoView({ block: "nearest" });
}
function activeOption(): NewFormatOption | null {
  const q = newFormatInput.value.trim().toLowerCase();
  const matches = q ? newFormatOpts.filter((o) => o.search.includes(q)) : newFormatOpts;
  return newFormatActive >= 0 ? matches[newFormatActive] ?? null : null;
}
function pickNewFormat(o: NewFormatOption): void {
  newFormatSelectedId = o.id;
  newFormatInput.value = o.id ? `${o.label}${o.ext ? " " + o.ext.split(" ")[0] : ""}` : o.label;
  newFormatList.hidden = true;
  newFormatInput.setAttribute("aria-expanded", "false");
  updateNewFormatOpts();
}
// Show the page-size / pagination options only for formats that have a page (docx/odt).
function updateNewFormatOpts(): void {
  const id = newFormatSelectedId ?? "";
  newFormatOptsEl.hidden = !(PAPER_FORMATS as readonly string[]).includes(id);
  newScoreOptsEl.hidden = id !== "mscz";
  if (id === "mscz" && !newScoreForm)
    void import("scoredit").then((m) => {
      if (newScoreForm) return;
      newScoreForm = m.createNewScoreForm({ inputClass: "new-opt-select", selectClass: "new-opt-select", labelClass: "combobox-label" });
      newScoreOptsEl.append(newScoreForm.el);
    });
}
const escapeText = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Modal focus management: remember what had focus, trap Tab inside the card, restore on close.
let modalReturnFocus: HTMLElement | null = null;
function trapModalTab(card: HTMLElement, e: KeyboardEvent): void {
  if (e.key !== "Tab") return;
  const f = [...card.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])')].filter((el) => el.offsetParent !== null);
  if (!f.length) return;
  const first = f[0]!;
  const last = f[f.length - 1]!;
  const a = document.activeElement;
  if (e.shiftKey && (a === first || !card.contains(a))) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
}

function openNewDialog(): void {
  modalReturnFocus = document.activeElement as HTMLElement | null;
  newFormatOpts = buildNewFormatOptions();
  newFormatSelectedId = null;
  newFormatInput.value = "";
  newFormatInput.placeholder = t("app.formatSearch");
  newFormatList.hidden = true;
  // seed the per-document options from the global defaults
  const s = getSettings();
  newPaperSel.value = s.pageSize;
  newOrientSel.value = "portrait";
  newPaginatedChk.checked = s.paginated;
  newDirectionSel.value = "ltr";
  newFormatOptsEl.hidden = true;
  newScoreForm?.el.remove();
  newScoreForm = null;
  newScoreOptsEl.hidden = true;
  newDlgEl.hidden = false;
  newFormatInput.focus();
  renderNewFormatList("");
}

function closeNewDialog(): void {
  // A field of the dialog keeps the phone's keyboard up unless it lets go of the focus.
  if (newDlgEl.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  newDlgEl.hidden = true;
  newFormatList.hidden = true;
  modalReturnFocus?.focus();
  modalReturnFocus = null;
}

async function createNewDocument(): Promise<void> {
  if (!confirmDiscard()) return;
  // If the user typed but did not click an option, take the highlighted match.
  const picked = activeOption();
  const formatId = newFormatSelectedId ?? picked?.id ?? null;
  const paper = (newPaperSel.value || "a4") as Paper;
  const orient = newOrientSel.value === "landscape" ? "landscape" : "portrait";
  const paginated = newPaginatedChk.checked;
  const direction = (newDirectionSel.value || "ltr") as "ltr" | "rtl" | "vertical";
  // A score: made from the form's title, instruments, key, time, tempo and bars.
  const score = formatId === "mscz" ? await import("scoredit").then((m) => m.newMuseScore((newScoreForm ?? m.createNewScoreForm()).value())) : null;
  closeNewDialog();
  if (score) {
    navStack.length = 0;
    updateBackBtn();
    void mountDoc({ binary: true, bytes: score, filename: null, encoding: { label: "utf-8", bom: false }, formatId: "mscz", editorId: "score", docOptions: {}, created: true });
    return;
  }
  await createNew(formatId, { paper, orient, paginated, direction });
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
    void mountDoc({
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
      : "codemirror";
  void mountDoc({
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
function beginLoading(name: string | null): void {
  endLoading();
  // Not shown at all for a quick open, so ordinary files do not flash a spinner.
  loadingTimer = window.setTimeout(() => showLoading(name), 250);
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
      create: (id) => void createNew(id, { paper: s.pageSize as Paper, orient: "portrait", paginated: s.paginated, direction: "ltr" }),
      palette: () => openPalette(),
      dismiss: () => { hideWelcome(); session?.editor?.focus(); },
    },
    { native: isNative(), mac: /Mac|iPhone|iPad/.test(navigator.platform), recent },
  );
  editorEl.appendChild(welcomeEl);
  document.getElementById("app")?.classList.add("ot-starting");
  if (!recent) void refreshWelcomeRecent();
}

/** Only what this platform can reopen: Android documents in the app, file handles in the browser. */
async function usableRecent(): Promise<RecentEntry[]> {
  const native = isNative();
  try {
    return (await listRecent()).filter((e) => (native ? e.kind === "android" : e.kind === "handle"));
  } catch {
    return [];
  }
}

const RECENT_TINT: Record<string, string> = { DOCX: "#2b579a", DOC: "#2b579a", ODT: "#2b579a", XLSX: "#217346", XLS: "#217346", ODS: "#217346", CSV: "#217346", PDF: "#d93025", MD: "#7c3aed" };

function recentView(e: RecentEntry): RecentView {
  const ext = (e.name.includes(".") ? e.name.split(".").pop()! : "").toUpperCase().slice(0, 4) || "FILE";
  return { id: e.id, name: e.name, ext, tint: RECENT_TINT[ext] ?? "#64748b", when: relativeTime(e.openedAt) };
}

function relativeTime(at: number): string {
  const rtf = new Intl.RelativeTimeFormat(getLocale(), { numeric: "auto" });
  const mins = Math.round((at - Date.now()) / 60000);
  if (mins === 0) return rtf.format(0, "second"); // "now", not "this minute"
  if (Math.abs(mins) < 60) return rtf.format(mins, "minute");
  const hours = Math.round(mins / 60);
  if (Math.abs(hours) < 24) return rtf.format(hours, "hour");
  const days = Math.round(hours / 24);
  if (Math.abs(days) < 30) return rtf.format(days, "day");
  return new Date(at).toLocaleDateString(getLocale());
}

async function refreshWelcomeRecent(): Promise<void> {
  const list = await usableRecent();
  if (welcomeEl && list.length) showWelcome(list.map(recentView));
}

async function openPicked(picked: PickedDocument, opts: { source?: string; remember?: boolean } = {}): Promise<void> {
  const opened = await openLocalFile(picked.file, opts.source ?? "content", null);
  if (opened && session) {
    session.nativeUri = picked.uri;
    session.nativeWritable = picked.writable;
  }
  // A grant that dies with this run would leave a recent entry that cannot be reopened.
  if (opts.remember !== false) {
    void rememberRecent({ kind: "android", name: picked.name, uri: picked.uri, key: picked.key });
  }
}

async function openRecent(id: string): Promise<void> {
  const entry = await getRecent(id);
  if (!entry || !confirmDiscard()) return;
  const gone = async (): Promise<void> => {
    await forgetRecentFile(id);
    engine.notificationSink.warn(t("welcome.recentGone", { name: entry.name }));
  };
  try {
    if (entry.kind === "android") {
      const picked = await reopenDocumentNative(entry.uri);
      if (!picked) return gone();
      await openPicked(picked);
      return;
    }
    // The click is the gesture a browser needs before it will grant access again.
    const h = entry.handle;
    let state = (await h.queryPermission?.({ mode: "readwrite" })) ?? "granted";
    if (state !== "granted") state = (await h.requestPermission?.({ mode: "readwrite" })) ?? "denied";
    if (state !== "granted") return; // the user said no: leave the entry for another time
    const file = await h.getFile();
    await openLocalFile(file, "fs", h as unknown as FsHandle);
    void rememberRecent({ kind: "handle", name: file.name, handle: h });
  } catch (e) {
    console.error("recent file reopen failed", e);
    await gone();
  }
}

async function forgetRecentFile(id: string): Promise<void> {
  const entry = await forgetRecent(id).catch(() => undefined);
  if (entry?.kind === "android") void forgetDocumentNative(entry.uri);
  if (welcomeEl) showWelcome((await usableRecent()).map(recentView));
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
  if (!session?.editor || (editorId === session.editorId && !opts.force)) return;
  // Switch protocol: serialize current model to canonical text, then remount. The
  // hook lets future tools veto or warn on a lossy hand-off. Binary formats have no text,
  // so carry the current bytes across the switch (e.g. image viewer -> image editor);
  // otherwise the new editor receives no image and fails to load.
  const from = session;
  const text = session.editor.getText();
  const switchBytes = session.binary ? ((await session.editor.getBytes?.()) ?? null) : null;
  if (session !== from) return; // another document opened meanwhile
  const prevSaved = session.lastSavedText; // keep the on-disk baseline across the switch
  const prevDirty = session.dirty; // binary edits ride along in switchBytes
  // Edits to a spreadsheet read from an export live in its (kept) sheet editor, not in the text.
  const sheetEdits = session.dirty && !!session.editor.saveConverts?.();
  const prevArchive = session.archive; // keep the archive write-back context across the switch
  const ctx = await engine.events.runHook("willChangeEditor", {
    sessionId: session.id,
    toEditor: editorId,
    cancel: false,
  });
  if (ctx.cancel || session !== from) return;
  // Remembered as the choice for this format, unless the switch was not the person's:
  // following a collaboration session into its editor must not rewrite their default.
  if (session.formatId && opts.remember !== false) {
    prefs[session.formatId] = editorId;
    savePrefs();
  }
  const switched = await mountDoc({
    text,
    bytes: switchBytes,
    binary: session.binary,
    mime: session.mime,
    filename: session.filename,
    encoding: session.encoding,
    uri: session.uri,
    fileHandle: session.fileHandle,
    formatId: session.formatId,
    editorId,
    isSwitch: true,
    forceFresh: opts.force,
  });
  if (!switched || !session) return;
  session.archive = prevArchive;
  // A view switch carries the current content over, but must not pretend it is saved:
  // restore the on-disk baseline and recompute dirty against it.
  if (session.editor && !session.binary) {
    session.lastSavedText = prevSaved;
    session.dirty = sheetEdits || session.editor.getText() !== prevSaved;
  } else if (session.editor) {
    session.dirty = prevDirty;
  }
  updateUI();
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

const HOST_ALT_KEYS: Record<string, () => void> = {
  KeyN: () => openNewDialog(),
  KeyW: () => void closeDocument(),
  KeyF: () => void openFolderAsPlaylist(),
  Comma: () => settingsDialog.open(),
};

// Global editor shortcuts. Cmd/Ctrl+S saves and Cmd/Ctrl+O opens, overriding the browser's
// "save page"/"open file" so the app owns them (richdoc leaves save to the host).
document.addEventListener("keydown", (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.shiftKey) return;
  // Plain Cmd/Ctrl+N belongs to the browser (new window), so New document adds Alt.
  // Editors ignore every Alt combination, so Cmd/Ctrl+Alt is the host's own namespace.
  if (e.altKey) {
    const run = HOST_ALT_KEYS[e.code];
    if (run) { e.preventDefault(); run(); }
    return;
  }
  const k = e.key.toLowerCase();
  if (k === "s") { e.preventDefault(); void saveFile(); }
  else if (k === "o") { e.preventDefault(); void openFile(); }
  else if (k === "k") { e.preventDefault(); paletteEl.hidden ? openPalette() : closePalette(); }
  else if (k === "p") { e.preventDefault(); printDoc(); }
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

function printDoc(): void {
  void (async () => {
    // A document that is already printable (a PDF) goes to the printer as itself. How it
    // gets there is the host's business, because it differs: a frame of its own in the
    // browser, Android's printer in the app. Either failing falls through to the surface.
    const file = await session?.editor?.printableFile?.();
    if (file) {
      const name = session?.filename ?? "document.pdf";
      if (isNative() ? await printFileNative(file.bytes, name) : await printPdfBytes(file.bytes)) return;
    }
    await printSurface();
  })();
}

function printSurface(): Promise<void> {
  return printDocument(session?.editor?.printable?.() ?? null, {
    fill: (sheet) => (sheet ? printSheetEl.replaceChildren(sheet) : printSheetEl.replaceChildren()),
    useSheet: (on) => document.documentElement.classList.toggle("printing-sheet", on),
    print: async () => {
      if (await printNative(session?.filename ?? t("notify.documentWord"))) {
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
    return session?.editor?.exports?.() ?? [];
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
    const base = (session?.filename ?? t("app.untitled")).replace(/\.[^./]*$/, "");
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
window.addEventListener("omnitext:print", () => printDoc());
backBtn.addEventListener("click", () => void goBack());
$("btn-close").addEventListener("click", () => void closeDocument());
// --- encoding pill: shows the decode in use; click re-decodes the original bytes ----
const encBtn = $("enc-btn");
let encPop: HTMLElement | null = null;
const closeEncPop = () => {
  encPop?.remove();
  encPop = null;
};
encBtn.addEventListener("click", () => {
  if (encPop) {
    closeEncPop();
    return;
  }
  if (!session?.srcBytes || session.binary) return;
  const pop = document.createElement("div");
  pop.className = "view-pop";
  for (const enc of ENCODINGS) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = enc;
    if (enc === session.encoding.label) b.setAttribute("aria-current", "true");
    b.addEventListener("click", () => {
      closeEncPop();
      void reopenWithEncoding(enc);
    });
    pop.appendChild(b);
  }
  const r = encBtn.getBoundingClientRect();
  pop.style.position = "fixed";
  pop.style.left = `${r.left}px`;
  pop.style.bottom = `${window.innerHeight - r.top + 4}px`;
  document.body.appendChild(pop);
  encPop = pop;
  setTimeout(() => document.addEventListener("click", function once(e) {
    if (!pop.contains(e.target as Node)) closeEncPop();
    document.removeEventListener("click", once);
  }), 0);
});
async function reopenWithEncoding(enc: string): Promise<void> {
  if (!session?.srcBytes) return;
  if (!confirmDiscard()) return; // re-decoding replaces any unsaved edits
  const src = session.srcBytes;
  const dec = decodeBytes(src, enc);
  const mounted = await mountDoc({
    text: dec.text,
    filename: session.filename,
    encoding: dec.encoding,
    uri: session.uri,
    fileHandle: session.fileHandle,
    formatId: session.formatId,
    gzipName: session.gzipName,
    srcBytes: src,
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
$("new-cancel").addEventListener("click", closeNewDialog);
$("new-create").addEventListener("click", () => void createNewDocument());
newDlgEl.addEventListener("click", (e) => {
  if (e.target === newDlgEl) closeNewDialog(); // click the backdrop to dismiss
});
newDlgEl.addEventListener("keydown", (e) => trapModalTab(newDlgEl.querySelector(".modal-card") as HTMLElement, e));
newFormatInput.addEventListener("input", () => {
  newFormatSelectedId = null; // typing invalidates a prior pick
  updateNewFormatOpts();
  renderNewFormatList(newFormatInput.value);
});
newFormatInput.addEventListener("focus", () => renderNewFormatList(newFormatInput.value));
newFormatInput.addEventListener("keydown", (e) => {
  const count = newFormatList.children.length;
  if (e.key === "ArrowDown") {
    e.preventDefault();
    if (newFormatList.hidden) renderNewFormatList(newFormatInput.value);
    else if (count) { newFormatActive = (newFormatActive + 1) % count; highlightNewFormat(); }
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    if (count) { newFormatActive = (newFormatActive - 1 + count) % count; highlightNewFormat(); }
  } else if (e.key === "Enter") {
    e.preventDefault();
    const opt = activeOption();
    if (opt && !newFormatList.hidden) pickNewFormat(opt);
    void createNewDocument();
  } else if (e.key === "Escape") {
    if (!newFormatList.hidden) { newFormatList.hidden = true; e.stopPropagation(); }
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !newDlgEl.hidden) closeNewDialog();
});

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
  if (session?.editorId && !session.binary) void changeEditor(session.editorId, { force: true });
};
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  applyDocumentCanvas();
  if (getSettings().theme === "system") remountForTheme();
});

// --- command palette (Cmd/Ctrl+K) ---------------------------------------------
// One searchable list over everything actionable: core actions, every command in
// the engine registry (tools contribute there), and the current document's views.
const paletteEl = document.createElement("div");
paletteEl.className = "modal";
paletteEl.hidden = true;
const paletteCard = document.createElement("div");
paletteCard.className = "modal-card palette-card";
paletteCard.setAttribute("role", "dialog");
paletteCard.setAttribute("aria-modal", "true");
const paletteInput = document.createElement("input");
paletteInput.type = "text";
paletteInput.setAttribute("role", "combobox");
paletteInput.setAttribute("aria-expanded", "true");
paletteInput.setAttribute("aria-controls", "palette-list");
paletteInput.className = "palette-input";
const paletteList = document.createElement("ul");
paletteList.id = "palette-list";
paletteList.className = "palette-list";
paletteList.setAttribute("role", "listbox");
paletteCard.append(paletteInput, paletteList);
paletteEl.appendChild(paletteCard);
document.body.appendChild(paletteEl);

let paletteItems: PaletteEntry[] = [];
let paletteActive = 0;

const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
/** A shortcut as the platform writes it: Ctrl+O, or ⌘O on a Mac. */
const shortcutLabel = (keys: string): string => (MAC ? keys.replace("Ctrl+", "⌘").replace("Alt+", "⌥") : keys);

function paletteEntries(): PaletteEntry[] {
  const out: PaletteEntry[] = [
    { label: t("app.newDocument"), hint: shortcutLabel("Ctrl+Alt+N"), run: () => openNewDialog() },
    { label: t("app.open"), hint: shortcutLabel("Ctrl+O"), run: () => void openFile() },
    { label: t("app.save"), hint: shortcutLabel("Ctrl+S"), run: () => void saveFile() },
    { label: t("app.print"), hint: shortcutLabel("Ctrl+P"), run: () => printDoc() },
    { label: t("app.close"), hint: shortcutLabel("Ctrl+Alt+W"), run: () => void closeDocument() },
    { label: t("app.settings"), hint: shortcutLabel("Ctrl+Alt+,"), run: () => settingsDialog.open() },
    { label: t("app.openFolder"), hint: shortcutLabel("Ctrl+Alt+F"), run: () => void openFolderAsPlaylist() },
  ];
  if (activeQueue()) out.push({ label: t("app.savePlaylist"), run: () => void savePlaylist() });
  out.push(...exportTargets().map(exportEntry));
  for (const cmd of engine.commands.list()) out.push({ label: cmd.title, hint: cmd.keybinding ? shortcutLabel(cmd.keybinding) : undefined, run: () => void cmd.run() });
  for (const c of viewChoices) {
    const id = c.editor.manifest.id;
    if (id === session?.editorId) continue;
    out.push({ label: `${t("app.view")} : ${editorLabel(id)}`, run: () => void changeEditor(id) });
  }
  return out;
}

function renderPalette(): void {
  const filtered = filterEntries(paletteItems, paletteInput.value);
  paletteList.innerHTML = "";
  paletteActive = Math.min(paletteActive, Math.max(0, filtered.length - 1));
  if (!filtered.length) {
    const li = document.createElement("li");
    li.className = "palette-none";
    li.textContent = t("app.paletteNone");
    paletteList.appendChild(li);
    paletteInput.removeAttribute("aria-activedescendant");
    return;
  }
  filtered.forEach((entry, i) => {
    const li = document.createElement("li");
    li.id = `palette-opt-${i}`;
    li.setAttribute("role", "option");
    li.setAttribute("aria-selected", String(i === paletteActive));
    const label = document.createElement("span");
    label.textContent = entry.label;
    li.appendChild(label);
    if (entry.hint) {
      const hint = document.createElement("span");
      hint.className = "palette-hint";
      hint.textContent = entry.hint;
      li.appendChild(hint);
    }
    li.addEventListener("click", () => {
      closePalette();
      entry.run();
    });
    paletteList.appendChild(li);
  });
  paletteInput.setAttribute("aria-activedescendant", `palette-opt-${paletteActive}`);
  paletteList.querySelector(`#palette-opt-${paletteActive}`)?.scrollIntoView({ block: "nearest" });
}

function openPalette(entries?: PaletteEntry[]): void {
  paletteInput.placeholder = t("app.paletteSearch");
  paletteInput.setAttribute("aria-label", t("app.palette"));
  paletteCard.setAttribute("aria-label", t("app.palette"));
  paletteItems = entries ?? paletteEntries();
  paletteActive = 0;
  paletteInput.value = "";
  paletteEl.hidden = false;
  renderPalette();
  paletteInput.focus();
}
function closePalette(): void {
  paletteEl.hidden = true;
}
paletteInput.addEventListener("input", () => {
  paletteActive = 0;
  renderPalette();
});
paletteInput.addEventListener("keydown", (e) => {
  const filtered = filterEntries(paletteItems, paletteInput.value);
  if (e.key === "ArrowDown") {
    e.preventDefault();
    paletteActive = filtered.length ? (paletteActive + 1) % filtered.length : 0;
    renderPalette();
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    paletteActive = filtered.length ? (paletteActive - 1 + filtered.length) % filtered.length : 0;
    renderPalette();
  } else if (e.key === "Enter") {
    e.preventDefault();
    const entry = filtered[paletteActive];
    if (entry) {
      closePalette();
      entry.run();
    }
  } else if (e.key === "Escape") {
    e.preventDefault();
    closePalette();
  }
});
paletteEl.addEventListener("pointerdown", (e) => {
  if (e.target === paletteEl) closePalette(); // click on the backdrop
});
// View switcher: with two views a click toggles to the other directly; with three or more
// it opens a small popover. (One view hides the button entirely.)
let viewPop: HTMLElement | null = null;
function closeViewPop(returnFocus = false): void {
  viewPop?.remove();
  viewPop = null;
  viewBtn.setAttribute("aria-expanded", "false");
  document.removeEventListener("pointerdown", onViewOutside, true);
  if (returnFocus) viewBtn.focus();
}
function onViewOutside(e: Event): void {
  const t2 = e.target as Node;
  if (viewPop && !viewPop.contains(t2) && !viewBtn.contains(t2)) closeViewPop();
}
function openViewPopover(): void {
  if (viewPop) {
    closeViewPop(true);
    return;
  }
  const pop = document.createElement("div");
  pop.className = "view-pop";
  pop.setAttribute("role", "menu");
  for (const c of viewChoices) {
    const id = c.editor.manifest.id;
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "menuitem");
    b.textContent = editorLabel(id);
    if (id === session?.editorId) {
      b.className = "is-current";
      b.setAttribute("aria-current", "true");
    }
    b.addEventListener("click", () => {
      closeViewPop(true);
      void changeEditor(id);
    });
    pop.appendChild(b);
  }
  // Keyboard: arrows move between items, Home/End jump, Escape closes and returns focus.
  pop.addEventListener("keydown", (e) => {
    const items = [...pop.querySelectorAll<HTMLElement>("button")];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
    else if (e.key === "Home") { e.preventDefault(); items[0]?.focus(); }
    else if (e.key === "End") { e.preventDefault(); items[items.length - 1]?.focus(); }
    else if (e.key === "Escape") { e.preventDefault(); closeViewPop(true); }
  });
  document.body.appendChild(pop);
  viewPop = pop;
  viewBtn.setAttribute("aria-expanded", "true");
  const r = viewBtn.getBoundingClientRect();
  pop.style.left = `${Math.round(Math.min(r.left, window.innerWidth - pop.offsetWidth - 8))}px`;
  pop.style.top = `${Math.round(r.top - pop.offsetHeight - 6)}px`; // above the button
  (pop.querySelector<HTMLElement>("button.is-current") ?? pop.querySelector<HTMLElement>("button"))?.focus();
  setTimeout(() => document.addEventListener("pointerdown", onViewOutside, true), 0);
}
viewBtn.addEventListener("click", () => {
  if (viewChoices.length <= 1) return;
  if (viewChoices.length === 2) {
    const other = viewChoices.find((c) => c.editor.manifest.id !== session?.editorId);
    if (other) void changeEditor(other.editor.manifest.id);
  } else {
    openViewPopover();
  }
});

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

// A queue plays one file after another inside one document: the title is the one playing.
window.addEventListener("omnitext:media-track", (e) => {
  const title = (e as CustomEvent<{ title?: string }>).detail?.title;
  if (!title || !session) return;
  session.filename = title;
  updateUI();
});

window.addEventListener("beforeunload", (e) => {
  if (session?.dirty && !openingExternal()) {
    e.preventDefault();
    e.returnValue = "";
  }
});

// --- workspace + UI providers for tools, then register tools -----------------

const workspace: Workspace = {
  getActiveDocument() {
    if (!session?.editor) return null;
    return {
      sessionId: session.id,
      key: session.uri ?? session.id,
      uri: session.uri,
      filename: session.filename,
      formatId: session.formatId,
      text: session.binary ? "" : session.editor.getText(),
      binary: session.binary,
      readOnly: session.readOnly,
      dirty: !!session.dirty,
      editorId: session.editorId ?? null,
    };
  },
  activeCollabBinding() {
    return session?.editor?.collab?.() ?? null;
  },
  async useEditor(editorId: string) {
    await changeEditor(editorId, { remember: false });
  },
  closeActive() {
    // Deleting the crash-recovery snapshot is the part that makes this a close rather
    // than a hide: without it a reload brings the document straight back.
    const id = session?.id;
    void (async () => {
      if (id) await store.remove(id).catch(() => undefined);
      await mountDoc({ text: "", filename: null, encoding: { label: "utf-8", bom: false } });
    })();
  },
  async getActiveBytes() {
    if (!session?.editor || !session.binary) return null;
    return (await session.editor.getBytes?.()) ?? null;
  },
  async getCollabBase() {
    if (!session?.editor || !session.binary) return null;
    return (await session.editor.collabBase?.()) ?? (await session.editor.getBytes?.()) ?? null;
  },
  openActiveAsText() {
    if (!session?.editor || !session.binary) return;
    void (async () => {
      const bytes = (await session?.editor?.getBytes?.()) ?? null;
      if (!bytes || !session) return;
      const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const decoded = decodeBytes(buf);
      const mounted = await mountDoc({
        text: decoded.text,
        filename: session.filename,
        encoding: decoded.encoding,
        uri: session.uri,
        fileHandle: session.fileHandle,
        srcBytes: buf,
      });
      if (mounted && decoded.lossyOnSave) setStatus(t("status.encodingUtf8"));
    })();
  },
  getActiveState() {
    if (!session?.editor) return null;
    return session.editor.getState?.() ?? null;
  },
  countActiveStateChanges(state) {
    return session?.editor?.countStateChanges?.(state) ?? null;
  },
  setActiveState(state) {
    if (!session?.editor?.setState || !state) return;
    // Restore happens in place (the editor re-renders the pristine doc and replays the edits);
    // mark dirty since the restored state differs from what is on disk.
    session.editor.setState(state);
    session.dirty = true;
    updateUI();
  },
  setActiveBytes(bytes) {
    if (!session?.editor || !session.binary) return;
    // Remount the binary editor from the restored bytes; mark dirty since the restored
    // content differs from what is on disk.
    void mountDoc({
      bytes,
      binary: true,
      filename: session.filename,
      encoding: session.encoding,
      uri: session.uri,
      fileHandle: session.fileHandle,
      formatId: session.formatId,
      editorId: session.editorId,
    }).then(() => {
      if (!session?.editor) return;
      session.dirty = true;
      updateUI();
    });
  },
  setActiveText(text) {
    if (!session?.editor) return;
    const prevSaved = session.lastSavedText; // keep the on-disk baseline so restore is dirty
    void mountDoc({
      text,
      filename: session.filename,
      encoding: session.encoding,
      uri: session.uri,
      fileHandle: session.fileHandle,
      formatId: session.formatId,
      editorId: session.editorId,
    }).then(() => {
      if (!session?.editor) return;
      session.lastSavedText = prevSaved;
      session.dirty = session.editor.getText() !== prevSaved;
      updateUI();
      scheduleAutosave();
    });
  },
  openFile(name, bytes, mime, archivePath) {
    // Open an in-memory file. When it's an archive entry, remember the parent archive so
    // saving writes back into it and the back button returns to it.
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    void (async () => {
      let archive: ArchiveContext | undefined;
      if (archivePath && session?.editor && session.binary) {
        // Prefer the streaming source; fall back to materializing bytes for an in-memory
        // (nested) archive that was opened without a Blob.
        const archiveBlob = session.blob ?? new Blob([((await session.editor.getBytes?.()) ?? new Uint8Array()) as BlobPart]);
        archive = {
          archiveBlob,
          path: archivePath,
          parentName: session.filename ?? "archive",
          parentHandle: session.fileHandle,
        };
        navStack.push({
          binary: true,
          blob: archiveBlob,
          filename: session.filename,
          formatId: session.formatId,
          encoding: session.encoding,
          fileHandle: session.fileHandle,
        });
        updateBackBtn();
      }
      const opened = await openBuffer(buf, name, "archive", null, mime);
      if (opened && archive && session) session.archive = archive;
    })();
  },
  exportFile(name, bytes) {
    // Save/share an in-memory file (e.g. extract one archive entry).
    if (isNative()) void saveBytesNative(bytes, name);
    else {
      downloadBytes(bytes, name);
      // A browser download can be silent (no prompt, no bar), so say it happened.
      setStatus(t("status.downloaded", { name }));
    }
  },
};

let panelCleanup: (() => void) | null = null;
const ui: UIContributions = {
  addToolbarButton(btn) {
    const b = document.createElement("button");
    b.className = btn.icon ? "btn icon" : "btn";
    b.id = `toolbtn-${btn.id}`;
    if (btn.icon) {
      b.innerHTML = btn.icon;
      b.title = btn.title;
      b.setAttribute("aria-label", btn.title);
    } else {
      b.textContent = btn.title;
    }
    b.addEventListener("click", btn.onClick);
    if (btn.hideWhenReadOnly) {
      readOnlyHiddenTools.add(b);
      b.hidden = !!session?.readOnly; // a tool can be registered while a document is open
    }
    toolsEl.appendChild(b);
    return {
      dispose: () => {
        readOnlyHiddenTools.delete(b);
        b.remove();
      },
    };
  },
  openPanel(panel) {
    ui.closePanels();
    panelTitleEl.textContent = panel.title;
    panelBodyEl.textContent = "";
    const cleanup = panel.render(panelBodyEl);
    if (typeof cleanup === "function") panelCleanup = cleanup;
    panelEl.hidden = false;
    return { close: () => ui.closePanels() };
  },
  closePanels() {
    if (panelCleanup) {
      try {
        panelCleanup();
      } catch {
        /* ignore */
      }
      panelCleanup = null;
    }
    panelBodyEl.textContent = "";
    panelEl.hidden = true;
  },
};

engine.workspace = workspace;
engine.ui = ui;
$("panel-close").addEventListener("click", () => ui.closePanels());
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !panelEl.hidden) ui.closePanels();
});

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
  let opened;
  try {
    opened = await getOpenedFile();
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
    if (startupDone && !confirmDiscard()) return true; // declined: the shared files are dropped
    try {
      await openNativeSelection(shared);
    } catch (e) {
      console.error("shared files open failed", e);
      engine.notificationSink.error(t("notify.readFailed", { what: t("notify.documentWord") }));
    }
    return true;
  }
  // Already running: the launch queue's discard guard. Declined, the file is dropped and the
  // current document (and its recovery copy) stays.
  if (startupDone && !confirmDiscard()) return true;
  // Opened from the file explorer with write access: the same link a picked document gets,
  // so Save writes back to the file rather than offering a copy to share.
  if (opened.uri && opened.writable) {
    const key = opened.key || opened.uri;
    await openPicked({ ...opened, uri: opened.uri, key, writable: true }, { source: "intent", remember: opened.persisted });
  } else {
    await openLocalFile(opened.file, "intent", null);
  }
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
  void store.prune(session?.id ?? null).catch(() => undefined); // old crash-recovery snapshots go at boot

  // Fullscreen (a video, a slideshow) should own the whole screen on the phone: the
  // WebView leaves the system bars on top of it unless the app is told to hide them.
  document.addEventListener("fullscreenchange", () => void setImmersive(!!document.fullscreenElement));

  // Android back steps out one level (fullscreen, a popup, the document); false lets the app close.
  window.omnitextBack = androidBack;

  // A file opened while the app is already running arrives on the next resume; pull it then.
  document.addEventListener("visibilitychange", () => {
    if (startupDone && document.visibilityState === "visible") void maybeOpenPendingFile();
  });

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
}

/** Recovered work from a picked Android document still saves back to that document. */
function keepNativeLink(last: DocSnapshot): void {
  if (!session || !last.nativeUri) return;
  session.nativeUri = last.nativeUri;
  session.nativeWritable = !!last.nativeWritable;
  session.dirty = true; // it is unsaved work by definition, or it would not have been kept
  updateUI();
}

/** Put the crash-recovery snapshot back on screen; false if there was nothing to restore. */
async function mountRecovered(last: DocSnapshot): Promise<boolean> {
  // A recovered read-only viewer (media/image/archive) has nothing to restore; skip it
  // so it does not auto-reopen a large file that collides with the users own open.
  const recDesc = last.formatId ? engine.formats.byId(last.formatId) : null;
  const recReadOnly = !!(recDesc && engine.resolve(recDesc)?.editor?.manifest?.readOnly);
  if (last.binary && last.bytes?.length && !recReadOnly) {
    session = { id: last.id } as Session;
    if (await mountDoc({
      bytes: last.bytes,
      binary: true,
      filename: last.filename,
      encoding: last.encoding,
      uri: last.uri,
      formatId: last.formatId,
      mime: last.mime,
      recovered: true,
    })) keepNativeLink(last);
    return true;
  }
  if (last.text) {
    session = { id: last.id } as Session;
    if (await mountDoc({
      text: last.text,
      filename: last.filename,
      encoding: last.encoding,
      uri: last.uri,
      formatId: last.formatId,
      recovered: true,
    })) keepNativeLink(last);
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
