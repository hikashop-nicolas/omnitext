import type { ArchiveLock } from "./sevenzip";
// Omnitext core contracts.
//
// These types ARE the structure the project commits to from day one: any text format
// is supported via Format modules, the editing surface is swappable via Editor
// modules, cross-cutting features (diff, history, export, and later collaboration)
// are Tool modules, and the document model is format-owned and opaque to the core.
// The core depends on no parser and no DOM editor widget; those live in modules.

export interface Disposable {
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Document content + encoding (preserved for byte-exact round-trip)
// ---------------------------------------------------------------------------

export interface TextEncoding {
  /** Label such as "utf-8" or "utf-16le". */
  label: string;
  /** Whether the original bytes began with a byte-order mark. */
  bom: boolean;
  /** Invalid source bytes were replaced while decoding. Require consent before writing. */
  malformed?: boolean;
}

export interface Diagnostic {
  severity: "error" | "warning" | "info";
  message: string;
  /** Text offsets, when the diagnostic maps to the canonical text. */
  from?: number;
  to?: number;
}

export interface DetectInput {
  filename?: string;
  /** A prefix of the document text; detectors must not assume the whole file. */
  sample: string;
}

// ---------------------------------------------------------------------------
// Generic, explicitly-lossy view contracts shared by formats and generic editors
// ---------------------------------------------------------------------------

/** The view a generic table editor consumes. Trivia stays inside the format. */
export interface TableView {
  rows: string[][];
}

export type ViewEdit =
  | { type: "cell"; row: number; col: number; value: string }
  | { type: "insertRow"; at: number }
  | { type: "deleteRow"; at: number }
  | { type: "insertCol"; at: number }
  | { type: "deleteCol"; at: number };

/** The view a read-only preview editor consumes. */
export interface PreviewView {
  /** Ready-to-display HTML, or a promise of it. If sandbox is false, the format must have sanitized it. */
  html: string | Promise<string>;
  /** Render in a sandboxed iframe (untrusted HTML) instead of inline. */
  sandbox: boolean;
}

/** The view a tree editor consumes for structured (JSON-like) editing. */
export interface TreeView {
  value: unknown;
  /** Serialize an edited value back to canonical text (reformats the document). */
  stringify: (value: unknown) => string;
}

/** Identifies the editing surface a format projects to. Open set (string). */
export type ViewKind = "text" | "table" | "tree" | (string & {});

// ---------------------------------------------------------------------------
// Format modules
// ---------------------------------------------------------------------------

export interface ParseResult {
  ok: boolean;
  /** Opaque, format-owned model. The core never inspects it. */
  model: unknown;
  diagnostics: Diagnostic[];
}

export interface FormatManifest {
  kind: "format";
  id: string;
  extensions: string[];
  mimeTypes?: string[];
  /** An editor id that understands this format's model natively (highest fidelity). */
  nativeEditor?: string;
  /** Generic views this format can project to and reconcile from (lossy convenience). */
  viewAdapters?: ViewKind[];
  /**
   * Editor id to open this format with by default (the "nicest" surface), overriding
   * the native-first order. Must be reachable via nativeEditor or a viewAdapter. The
   * user can still switch, and their per-format choice takes precedence.
   */
  defaultEditor?: string;
  /** Content is binary (bytes), not text: use parseBinary/serializeBinary. */
  binary?: boolean;
  /** Suppress the universal CodeMirror text fallback: the native editor is the only
   *  surface (e.g. geospatial files edited only on the interactive map). */
  soleEditor?: boolean;
  /** Its extension is shared by many dialects (.xml, .json): a dialect recognised by content wins over it. */
  sharedExtension?: boolean;
  /** Documents of this format are shown, never saved back (a score read from a PDF). */
  readOnly?: boolean;
  /** Open a *new blank* document in this format's default editor rather than the usual
   *  blank-in-CodeMirror. For formats whose native editor handles empty content well and
   *  is the point of the format (e.g. subtitles open straight in the cue editor). */
  blankInDefaultEditor?: boolean;
}

/**
 * Format behavior, loaded lazily (it may pull in a heavy parser / CodeMirror
 * language). Metadata and detection live on FormatDescriptor so the registry can
 * detect and resolve without importing the implementation.
 */
export interface FormatModule {
  /** The model is the source string. Mount can skip validation when the view parses it itself. */
  textModel?: boolean;
  /** Canonical text to an opaque model. For text-model formats, model === text. */
  parse(text: string): ParseResult;
  /** Opaque model back to canonical text. Must be byte-exact for untouched regions. */
  serialize(model: unknown): string;
  validate?(model: unknown, text: string): Diagnostic[];
  /** Project the model to a generic view (lossy). Returns e.g. a TableView. */
  toView?(model: unknown, view: ViewKind): unknown;
  /** Reconcile a generic view edit back into the model, returning a new model. */
  applyViewEdit?(model: unknown, edit: ViewEdit): unknown;
  /** Binary formats: bytes -> opaque model. */
  parseBinary?(bytes: Uint8Array): ParseResult;
  /** Binary formats: opaque model -> bytes. */
  serializeBinary?(model: unknown): Uint8Array;
  /**
   * Optional CodeMirror language extension(s) for the text editor. Typed as unknown
   * so the core never imports CodeMirror; only the editor module casts and uses it.
   */
  language?(): unknown;
}

/** Cheap, eagerly-registered handle to a format. The implementation loads on demand. */
export interface FormatDescriptor {
  manifest: FormatManifest;
  /** 0..1 confidence from a lightweight content sniff (no heavy parser import). */
  detect(input: DetectInput): number;
  /** A binary format sharing its extension with another: whether these first bytes are its own. */
  sniffBytes?(head: Uint8Array): boolean;
  load(): Promise<FormatModule>;
}

// ---------------------------------------------------------------------------
// Editor modules
// ---------------------------------------------------------------------------

export interface EditorManifest {
  kind: "editor";
  id: string;
  /** View kinds this editor can edit (e.g. ["text"], ["table"]). */
  consumesViews: ViewKind[];
  /** A view-only surface (e.g. Preview, image/media/archive viewers): the app hides Save. */
  readOnly?: boolean;
  /** Nothing here belongs on paper (subtitles, media): the app hides Print. */
  unprintable?: boolean;
  /** The editor shows the whole document its own way: the app offers no view switch from it. */
  soleView?: boolean;
  /** The editor has its own bars: the app writes no "ready" line in the status bar for it. */
  quietStatus?: boolean;
  /** Holds secrets: no version history, and screenshots are blocked in the Android app. */
  secret?: boolean;
  /** A text encoding means nothing to the reader here: the app hides the encoding pill. */
  hidesEncoding?: boolean;
  /** Long documents get a handle on the right edge to drag through them (src/ui/scrubber). */
  scrubber?: boolean;
}

export interface EditorMountContext {
  /** Canonical text (empty string for binary documents). */
  text: string;
  /** Raw bytes for binary documents, else null. */
  bytes: Uint8Array | null;
  /** The on-disk Blob/File, when the document was opened without materializing its bytes
      (large media/archives). Editors that can stream from it (archive viewer) should prefer
      this over `bytes`; it may be null when only in-memory bytes are available. */
  blob?: Blob | null;
  /** Whether this is a binary document. */
  binary: boolean;
  /** The document's MIME type when known (used by the image/media viewers). */
  mime?: string;
  /** The document's file name (editors use it to name derived artifacts). */
  filename?: string;
  /** Set on the hex fallback when a supported format failed to read this file. */
  readFailure?: { format: string; message: string };
  /** The format's parsed model (from text or bytes), pre-computed by the host. */
  model: unknown;
  /** The active format, for highlighting/validation and view adapters. May be null. */
  format: FormatModule | null;
  /** The view kind the resolver picked for this editor. */
  view: ViewKind;
  /** Per-document editor options chosen at creation (e.g. richdoc pagination). */
  docOptions?: { paginated?: boolean };
  /** Just made from the New dialog: editors with a view mode open ready to edit. */
  created?: boolean;
  /** Editor calls this after a user edit so the host can mark dirty + autosave. */
  onChange(): void;
  /** The host cannot write this document back (a large file inside an archive): show it, no edits. */
  readOnly?: boolean;
  /** Crash recovery: edits from recoveryEdits() to put back over the file once it is read. */
  restoreEdits?: unknown;
  /** Those edits did not fit the file: the host forgets its stored copy of them. */
  restoreFailed?(): void;
}

// ---------------------------------------------------------------------------
// Collaboration: a session is core-owned, a binding is editor-owned
// ---------------------------------------------------------------------------

/**
 * What the core hands an editor when a session starts.
 *
 * There is no generic "apply this remote change" call, because a CRDT binds to the
 * editing surface's own model and our surfaces have nothing in common: a character
 * sequence, a list of cues, an address-keyed grid, a contenteditable body. So the core
 * supplies the shared document and the presence channel, and each editor decides what to
 * mirror into them.
 */
export interface CollabContext {
  /** The shared document. Typed loosely so the core does not depend on Yjs at runtime. */
  doc: YDocLike;
  /** The presence channel (a y-protocols Awareness), for names, colours and cursors. */
  awareness: AwarenessLike;
  /** True for exactly one peer: the one that started the session. Joiners must not seed,
   *  or the document doubles. */
  seed: boolean;
  /** A view-only session: mirror remote edits in, publish nothing out. */
  readOnly: boolean;
  /**
   * Content-addressed bytes, for edits that carry a payload rather than text.
   *
   * An image belongs here and not in the CRDT: a CRDT never forgets, so one pasted and
   * then deleted would weigh on the session for as long as it lasts. Put the bytes, share
   * the hash, fetch by hash on the other side.
   */
  blobs?: {
    put(bytes: Uint8Array): Promise<string>;
    get(sha: string): Uint8Array | undefined;
    has(sha: string): boolean;
    fetch(sha: string): Promise<Uint8Array | null>;
  };
  /**
   * Who this peer is to the others, for edits that carry an author: a tracked change, a
   * comment, a suggestion.
   *
   * Not the host's configured name. A session deduplicates names on arrival, so the peer
   * who set nothing is "Guest 2" to everyone else, and an editor left to read the setting
   * itself would attribute two people's work to one name. `onChanged` fires when this
   * peer's name moves, which happens on a clash and on a rename mid-session.
   */
  me?: {
    name: string;
    colour: string;
    onChanged(handler: (me: { name: string; colour: string }) => void): { dispose(): void };
  };
  /** Other peers' clocks, for things that must happen at the same moment everywhere. */
  clock?: CollabClock;
  /** For operations that cannot be merged and must be put in one order for everyone.
   *  Absent when the session does not offer it. */
  ordered?: {
    propose(op: unknown): void;
    onOrdered(handler: (op: unknown, seq: number) => void): { dispose(): void };
  };
}

/** Peers' performance.now() clocks, measured against ours. */
export interface CollabClock {
  /** This peer's id, for others to measure against. */
  selfId(): string;
  /** Starts measuring a peer's clock; `onFirst` runs once there is an estimate. */
  track(peerId: string, onFirst?: () => void): { dispose(): void };
  /** A time on the peer's clock as a time on ours (ms), or null before any estimate. */
  toLocal(peerId: string, theirs: number): number | null;
  /** The estimate (their clock minus ours, and the round trip it came from), for measuring. */
  estimate(peerId: string): { offset: number; rtt: number } | null;
}

/** The shape of a Y.Doc the core needs to know about; bindings cast to the real type. */
export interface YDocLike {
  clientID: number;
  getText(name: string): unknown;
  getMap(name: string): unknown;
  getArray(name: string): unknown;
  transact<T>(fn: () => T, origin?: unknown): T;
}

/** The shape of an Awareness the core needs to know about. */
export interface AwarenessLike {
  clientID: number;
  getStates(): Map<number, Record<string, unknown>>;
  setLocalStateField(field: string, value: unknown): void;
  on(event: "update", handler: (changes: unknown, origin: unknown) => void): void;
  off(event: "update", handler: (changes: unknown, origin: unknown) => void): void;
}

/**
 * Teardown rule: the session calls unbind() before the document or editor is replaced, and an
 * editor's dispose() also releases whatever its binding observes, so unbind() must be idempotent.
 */
export interface CollabBinding {
  /** Told when the editor blocked something because a session is running, so the host can
   *  explain it. Not every binding has such a case. */
  onBlocked?(explain: (reason: "structural") => void): void;
  /** Mirror local edits into the shared document, and remote ones back into the editor.
   *  May be async: a binding is free to load its CRDT adapter only when a session starts. */
  bind(ctx: CollabContext): void | Promise<void>;
  unbind(): void;
}

/** A format the document can be exported as (Export as…). */
export interface ExportTarget {
  /** The format's name as people know it: "MusicXML", "PDF". */
  label: string;
  /** The file extension, with its dot. */
  ext: string;
  mime: string;
  /** Added to the document's name: "-3" for slide 3. */
  suffix?: string;
  /** The exported file, or null when the person backed out of the editor's own options. Slow
   *  exports report how far they are (0 to 1) and the host shows it. */
  build(progress?: (fraction: number) => void): Promise<Uint8Array | string | null>;
}

/** An editor's own reading-position data, kept with the recent file. Only that editor reads it. */
export type ViewPosition = Record<string, unknown>;

/** One editor on one document. Mount once, maybe hidden and shown, dispose once: see
 *  "Editor lifecycle" in docs/DEVELOPING.md for what each step must do. */
export interface EditorInstance {
  mount(container: HTMLElement, ctx: EditorMountContext): void;
  /** Current content as canonical text (used for save and editor switching). */
  getText(): string;
  /** Optional fast comparison against the saved text without serializing the document. */
  matchesText?(saved: string): boolean;
  /** Expensive structured serializers compare the saved text at the autosave boundary. */
  readonly deferTextComparison?: boolean;
  /** Finish an edit still open in the editor (a PDF text box being typed into), so that a save
   *  or a switch to another document takes it. Autosave does not call it, to leave typing alone. */
  commitPending?(): Promise<void>;
  /** The content as a Blob for a document too large to hold: slices of the file and the edits, written
   *  out without building the whole file in memory. Save prefers it to getBytes. */
  getBlob?(): Promise<Blob>;
  /** A recovery copy that holds only the edits, for a document too large to store whole; null when it
   *  matches what was last saved, undefined while that is not yet known. */
  recoveryEdits?(): unknown;
  /** Called after getBlob() was written: `file` is the new file on disk when the old one is no longer
   *  readable (written in place by the browser), else null. */
  savedBlob?(file: File | null): void;
  /** Current content as bytes (binary editors); may be async; undefined if N/A. */
  getBytes?(): Uint8Array | Promise<Uint8Array> | undefined;
  /** A serialisable editing-session snapshot for lossless history (editors whose export is
   *  not cleanly re-importable, e.g. PDF). Returns null/undefined if not supported. */
  getState?(): unknown;
  /** Restore a snapshot from getState (re-render + replay edits, in place). */
  setState?(state: unknown): void;
  /** How many edits a getState snapshot holds, for tools that describe one. Only this
   *  editor knows the shape, so only it can count. */
  countStateChanges?(state: unknown): number;
  /** How this editor joins a collaboration session, or null if it cannot yet. */
  collab?(): CollabBinding | null;
  /** The file a session starts from, when that is not simply the current bytes (see Workspace.getCollabBase). */
  collabBase?(): Promise<Uint8Array | undefined>;
  /**
   * A complete rendering of the document for printing, or null to print the live surface.
   *
   * Only an editor that virtualizes needs this. Printing renders the DOM as it stands, and
   * a surface that keeps just the visible rows in the DOM prints just those: a long file
   * came out as its first page and nothing else.
   */
  printable?(): HTMLElement | null | Promise<HTMLElement | null>;
  /**
   * The document as an already-printable file, or null. A PDF is the case that matters:
   * its pages are drawn to screen-resolution canvases, and printing those prints
   * photographs of pages the file itself describes exactly, this session's edits included.
   * The host picks how to send it, which differs between the browser and the app.
   */
  printableFile?(): Promise<{ bytes: Uint8Array; mime: string } | null>;
  /** Other formats this editor can write the document as; the open file stays as it is. */
  exports?(): ExportTarget[];
  /** What saving in the open format will not keep, one sentence each; the host confirms first. */
  saveWarnings?(): string[];
  /** The document was opened with its password (an encrypted .xls): no copy of it is stored. */
  unlockedWithPassword?(): boolean;
  /** Called before a save with the file as it now is on disk: the editor takes in what changed there.
   *  False stops the save (the editor has said why). */
  takeDisk?(disk: Uint8Array): Promise<boolean>;
  /** Called after a save that was read back and is what was written. */
  savedToDisk?(bytes: Uint8Array): void;
  /** The open file is never written back from this view (a spreadsheet read from an XML or web page
   *  export): Save writes getBytes() as a new file of this type, and the notice is shown once first. */
  saveConverts?(): { ext: string; mime: string; notice: string | null } | null;
  /** Opaque, editor-owned selection token; only this editor interprets it. */
  selection(): unknown;
  focus(): void;
  /**
   * Where the view switcher goes when this editor has a bottom bar of its own (on the phone, where that
   * bar takes the status bar's place), or null to leave the switcher in the status bar. The host moves
   * the button there while the editor is shown and puts it back before any other one is.
   */
  viewSwitcherSlot?(): HTMLElement | null;
  /** Controls this editor adds to the app's status bar while it is shown (the text editor's zoom). */
  statusItems?(): HTMLElement | null;
  /** One Android Back step inside the editor (a form over its list); false when there is none left. */
  back?(): boolean;
  /** Where the reader is (a page, a line, a scroll fraction) as small JSON, or null before it is known. */
  getPosition?(): ViewPosition | null;
  /** Go back to a getPosition() result; the editor waits for its first render itself. */
  setPosition?(pos: ViewPosition): void;
  dispose(): void;
}

/** Editor behavior, loaded lazily (it may pull in CodeMirror or a grid library). */
export interface EditorModule {
  create(host: HostAPI): EditorInstance;
}

/** Cheap, eagerly-registered handle to an editor. The implementation loads on demand. */
export interface EditorDescriptor {
  manifest: EditorManifest;
  load(): Promise<EditorModule>;
}

// ---------------------------------------------------------------------------
// Tool modules (collaboration is a Tool that binds per-editor)
// ---------------------------------------------------------------------------

export interface ToolManifest {
  kind: "tool";
  id: string;
  capabilities?: string[];
}

export interface ToolModule {
  manifest: ToolManifest;
  activate(host: HostAPI): Disposable;
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

export interface CommandDescriptor {
  id: string;
  title: string;
  keybinding?: string;
  run(...args: unknown[]): unknown | Promise<unknown>;
}

// ---------------------------------------------------------------------------
// Events (notifications) and hooks (awaitable, vetoable)
// ---------------------------------------------------------------------------

export interface CoreEvents {
  documentOpened: { sessionId: string; uri: string | null; formatId: string | null; historyBytes?: Uint8Array };
  contentChanged: { sessionId: string };
  documentSaved: { sessionId: string; uri: string; historyBytes?: Uint8Array };
}

export interface CoreHooks {
  beforeSave: { sessionId: string; text: string; cancel: boolean };
  willChangeEditor: { sessionId: string; toEditor: string; cancel: boolean };
}

export interface EventBus {
  on<E extends keyof CoreEvents>(event: E, handler: (p: CoreEvents[E]) => void): Disposable;
  emit<E extends keyof CoreEvents>(event: E, payload: CoreEvents[E]): void;
  hook<H extends keyof CoreHooks>(
    name: H,
    handler: (ctx: CoreHooks[H]) => void | Promise<void>,
  ): Disposable;
  runHook<H extends keyof CoreHooks>(name: H, ctx: CoreHooks[H]): Promise<CoreHooks[H]>;
}

// ---------------------------------------------------------------------------
// Registries (read-only views are what modules receive via the host)
// ---------------------------------------------------------------------------

export interface FormatRegistryReadonly {
  byId(id: string): FormatDescriptor | undefined;
  byExtension(ext: string): FormatDescriptor[];
  detect(input: DetectInput): { descriptor: FormatDescriptor; confidence: number } | null;
  list(): FormatDescriptor[];
}

export interface EditorRegistryReadonly {
  byId(id: string): EditorDescriptor | undefined;
  consumersOf(view: ViewKind): EditorDescriptor[];
  list(): EditorDescriptor[];
}

export interface ToolRegistryReadonly {
  byId(id: string): ToolModule | undefined;
  list(): ToolModule[];
}

export interface CommandRegistry {
  register(cmd: CommandDescriptor): Disposable;
  execute(id: string, ...args: unknown[]): Promise<unknown>;
  list(): CommandDescriptor[];
}

export interface Notifications {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

// ---------------------------------------------------------------------------
// Workspace + UI contributions (what tools use to reach the document and add UI)
// ---------------------------------------------------------------------------

export interface ActiveDocument {
  sessionId: string;
  /** Stable per-file key (uri when known, else the session id). */
  key: string;
  uri: string | null;
  filename: string | null;
  formatId: string | null;
  /** Canonical text; empty string for binary documents (their content is bytes). */
  text: string;
  /** True for binary documents (PDF/DOCX/ODT/XLSX/ODS): use the bytes API instead of text. */
  binary: boolean;
  /** A view-only surface (media/image/archive viewers): it has no edits to track or store. */
  readOnly: boolean;
  /** Holds secrets: nothing of it goes into the version history. */
  secret?: boolean;
  /** Unsaved changes. Collaboration refuses to replace a dirty document with a host's. */
  dirty: boolean;
  /** Which editor is rendering it. A collaboration binding belongs to one, so both peers
   *  must be in the same editor for a session to mean anything. */
  editorId: string | null;
}

/** An archive listing's files in order, each read on demand. */
export interface ArchiveEntryList {
  names: readonly string[];
  read(name: string): Promise<Uint8Array>;
  /** The entry to open: its bytes, or for a large one a temporary file on disk. */
  open?(name: string): Promise<Uint8Array | Blob>;
}

export interface Workspace {
  getActiveDocument(): ActiveDocument | null;
  /** Replace the active document's content (e.g. restore a version). */
  setActiveText(text: string): void;
  /** Current bytes for a binary document, else null (re-runs the editor's export). */
  getActiveBytes(): Promise<Uint8Array | null>;
  /** The bytes a collaboration session starts every peer from: the editor's own choice when it
   *  has one (an editor that bakes edits in sends the file as the session began, not as it is
   *  now), else the current bytes. */
  getCollabBase?(): Promise<Uint8Array | null>;
  /** Replace a binary document's content with raw bytes (e.g. restore a version). */
  setActiveBytes(bytes: Uint8Array): void;
  /** A lossless editing-session snapshot when the editor supports it (e.g. PDF), else null. */
  getActiveState(): unknown;
  /** Restore an editing-session snapshot from getActiveState. */
  setActiveState(state: unknown): void;
  /** Ask the active editor how many edits a state snapshot holds, or null if it cannot say. */
  countActiveStateChanges?(state: unknown): number | null;
  /** Open a new document from in-memory bytes (e.g. an entry from an archive). When
   *  archivePath is set, the new document is an entry of the current archive at that path,
   *  so saving it writes back into the archive and a back button returns to it. `entries` is the
   *  listing's files in order, so the opened entry can step to the previous / next one. */
  openFile?(name: string, bytes: Uint8Array | Blob, mime?: string, archivePath?: string, archiveLock?: ArchiveLock, entries?: ArchiveEntryList): void;
  /** Open a document an editor derived from the active one (e.g. a CSV converted to XLSX) as a
   *  new unsaved document, after the usual unsaved-changes check. */
  openDerived?(name: string, bytes: Uint8Array, mime?: string): void;
  /** Save/share in-memory bytes as a file (native share sheet, else browser download). */
  exportFile?(name: string, bytes: Uint8Array): void;
  /** Print the active document the app's way (a print frame, or Android's printer service). */
  print?(): void;
  /** Show another title for the active document, e.g. the file a playing queue is on. */
  setTitle?(title: string): void;
  /** Reopen the active binary document in the text editor: the escape hatch for a file the
   *  binary sniff called binary but a reader can see is text. */
  openActiveAsText?(): void;
  /** The active editor's collaboration binding, or null when it has none. */
  activeCollabBinding?(): CollabBinding | null;
  /** Show the document in another editor, without making it the preference for the
   *  format: a joiner follows the editor a collaboration session is shared through. */
  useEditor?(editorId: string): Promise<void>;
  /** Close the active document, leaving an empty one and no crash-recovery copy.
   *  Used when this peer is removed from a collaboration session. */
  closeActive?(): void;
}

export interface ToolbarButton {
  id: string;
  title: string;
  /** Optional inline SVG markup; when set the button is icon-only (title becomes the label). */
  icon?: string;
  /** Hide the button on a read-only document, for tools that act on edits (e.g. history). */
  hideWhenReadOnly?: boolean;
  onClick(): void;
}

export interface Panel {
  title: string;
  /** Fill the panel body; may return a cleanup function. */
  render(container: HTMLElement): void | (() => void);
}

export interface PanelHandle {
  close(): void;
}

export interface UIContributions {
  addToolbarButton(button: ToolbarButton): Disposable;
  /** Open a side panel (closes any currently-open one). */
  openPanel(panel: Panel): PanelHandle;
  closePanels(): void;
}

// ---------------------------------------------------------------------------
// Host API: the single capability object handed to every module
// ---------------------------------------------------------------------------

export interface HostAPI {
  readonly moduleId: string;
  readonly events: EventBus;
  readonly commands: CommandRegistry;
  readonly formats: FormatRegistryReadonly;
  readonly editors: EditorRegistryReadonly;
  readonly tools: ToolRegistryReadonly;
  readonly notifications: Notifications;
  readonly workspace: Workspace;
  readonly ui: UIContributions;
}

/** Resolution result: which editor renders a document and through which view. */
export interface EditorResolution {
  editor: EditorDescriptor;
  view: ViewKind;
  /** "native" | "view" | "fallback", for diagnostics and UI. */
  reason: "native" | "view" | "fallback";
}
