import { Capacitor, registerPlugin } from "@capacitor/core";

// Platform helpers. On the web isNative() is false, so every web code path stays
// exactly as before; the native branches only run inside the Android/iOS app.

export function isNative(): boolean {
  return Capacitor.isNativePlatform();
}

// Native "Open with": the FileOpener plugin (android/.../FileOpenerPlugin.java) copies the
// file the OS handed us (a content:// URI the WebView itself cannot read) into the app cache
// and reports where. We pull that via getPendingFile() on startup and on resume (a pull model
// avoids the race where an onNewIntent fires before JS has a listener), then fetch it as a
// Blob so it takes the same streaming path a dropped file does.
//
// It used to come across as base64 in the bridge message. That cannot carry a video: the file
// is held in memory whole, a third larger encoded, as one JSON string - and when it failed the
// app opened an empty document, with nothing said about the file that had been asked for.
interface OpenedPayload {
  name?: string;
  mime?: string;
  /** An http URL the WebView can fetch, pointing at the staged copy. */
  url?: string;
  size?: number;
  /** The content:// URI, kept to write back and to reopen later. Absent with no write grant. */
  uri?: string;
  /** One identity per file, whichever URI the provider handed out. */
  key?: string;
  writable?: boolean;
  /** True when the grant outlives this run, so the file is worth a recent-list entry. */
  persisted?: boolean;
  /** Several files shared at once, described and not yet copied. */
  files?: NativeDoc[];
}

/** A document the OS offered, described without having been copied: it is staged when it plays. */
export interface NativeDoc {
  uri: string;
  name: string;
  mime?: string;
  size?: number;
}
interface FileOpenerPlugin {
  getPendingFile(): Promise<OpenedPayload>;
  pickDocument(): Promise<OpenedPayload>;
  pickDocuments(): Promise<{ files?: NativeDoc[] }>;
  pickFolder(): Promise<{ files?: NativeDoc[]; name?: string }>;
  stageDocument(options: { uri: string }): Promise<OpenedPayload>;
  createDocument(options: { name: string; mime: string }): Promise<OpenedPayload>;
  reopenDocument(options: { uri: string }): Promise<OpenedPayload>;
  writeDocument(options: { uri: string; path: string }): Promise<void>;
  deleteDocument(options: { uri: string }): Promise<void>;
  forgetDocument(options: { uri: string }): Promise<void>;
  statDocument(options: { uri: string }): Promise<{ size?: number; modified?: number }>;
}
const FileOpener = registerPlugin<FileOpenerPlugin>("FileOpener");

interface SecretPlugin {
  setSecure(o: { value: boolean }): Promise<void>;
  copy(o: { text: string; seconds: number }): Promise<void>;
}
const Secret = registerPlugin<SecretPlugin>("Secret");

/** Blocks screenshots and the recent-apps picture while secrets are on screen (Android app only). */
export async function setSecure(value: boolean): Promise<void> {
  if (isNative()) await Secret.setSecure({ value }).catch(() => undefined);
}

/** Copies a secret, to be cleared after a while; Android is told not to show it. */
export async function copySecret(text: string, seconds: number): Promise<void> {
  if (isNative()) {
    await Secret.copy({ text, seconds });
    return;
  }
  await navigator.clipboard.writeText(text);
  const at = Date.now();
  const clear = async (): Promise<void> => {
    // A browser only lets the page in front touch the clipboard. Long after, it likely holds something else.
    if (document.hasFocus()) await navigator.clipboard.writeText("").catch(() => undefined);
    else window.addEventListener("focus", () => {
      if (Date.now() - at < 120_000) void navigator.clipboard.writeText("").catch(() => undefined);
    }, { once: true });
  };
  setTimeout(() => void clear(), seconds * 1000);
}

interface HandoffPlugin {
  addEvent(o: { title: string; place: string; notes: string; start: number; end: number; allDay: boolean; rule: string; zone: string }): Promise<void>;
  addContact(o: { name: string; company: string; job: string; phones: string[]; emails: string[]; address: string; notes: string }): Promise<void>;
}
/** Filled-in forms of the phone's own calendar and contacts apps (native only). */
export const Handoff = registerPlugin<HandoffPlugin>("Handoff");

interface PrinterPlugin {
  print(options: { name: string }): Promise<void>;
  printFile(options: { path: string; name: string }): Promise<void>;
  exportPdf(options: { width: number; height: number }): Promise<{ path: string }>;
}
const Printer = registerPlugin<PrinterPlugin>("Printer");

interface SystemBarsPlugin {
  setImmersive(options: { value: boolean }): Promise<void>;
}
const SystemBars = registerPlugin<SystemBarsPlugin>("SystemBars");

export interface PlaybackInfo {
  title: string;
  artist: string;
  playing: boolean;
  hasNext: boolean;
  hasPrevious: boolean;
  /** Seconds. */
  position: number;
  duration: number;
  rate: number;
}
export interface MediaPlaybackPlugin {
  update(info: PlaybackInfo): Promise<void>;
  stop(): Promise<void>;
  addListener(event: "action", fn: (e: { action: string; position?: number }) => void): Promise<{ remove(): Promise<void> }>;
}
const MediaPlayback = registerPlugin<MediaPlaybackPlugin>("MediaPlayback");

/** What keeps music playing with the screen off; null on the web, where the browser does it. */
export function mediaPlaybackNative(): MediaPlaybackPlugin | null {
  return isNative() ? MediaPlayback : null;
}

/**
 * Hide the Android status and navigation bars while something is fullscreen. The WebView
 * does not react to the page's Fullscreen API, so without this a fullscreen video still
 * has the three system buttons sitting on it. No-op on the web and on older app builds.
 */
export async function setImmersive(value: boolean): Promise<void> {
  if (!isNative()) return;
  try {
    await SystemBars.setImmersive({ value });
  } catch {
    /* build without the plugin */
  }
}

/**
 * Print through Android's PrintManager, returning false on the web so the caller falls back
 * to window.print(). A WebView does not implement window.print() at all, so without this the
 * app's print command did nothing on the phone and said nothing about why.
 *
 * The native side prints the WebView's own rendering, which means the print stylesheet that
 * shapes a printed page in the browser shapes it here too.
 */
/**
 * Print an already-printable document (a PDF) through Android's printer, so its pages go
 * out as the file describes them rather than as the canvases they are drawn on.
 *
 * Staged in the app cache and handed over as a path: the native side streams it from
 * there. The alternative, sending the document across the bridge, is the thing that broke
 * on real files when opening used to work that way.
 */
export async function printFileNative(bytes: Uint8Array, filename: string): Promise<boolean> {
  if (!isNative()) return false;
  try {
    const { Filesystem, Directory } = await import("@capacitor/filesystem");
    const path = `print/${filename || "document.pdf"}`;
    await writeCacheFile(path, bytes, true);
    const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache });
    await Printer.printFile({ path: uri.replace(/^file:\/\//, ""), name: filename || "document" });
    return true;
  } catch (e) {
    console.error("[omnitext] native file print failed", e);
    return false;
  }
}

export async function printNative(name: string): Promise<boolean> {
  if (!isNative()) return false;
  try {
    await Printer.print({ name });
    return true;
  } catch (e) {
    console.error("[omnitext] native print failed", e);
    return false;
  }
}

/** What printNative would print, as the bytes of a PDF on paper of that size in CSS pixels, without Android's print screen (native only). */
export async function printedPdfNative(paper: { width: number; height: number }): Promise<Uint8Array> {
  const mils = (px: number): number => Math.round((px / 96) * 1000);
  const { path } = await Printer.exportPdf({ width: mils(paper.width), height: mils(paper.height) });
  try {
    const res = await fetch(Capacitor.convertFileSrc(path));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  } finally {
    const { Filesystem } = await import("@capacitor/filesystem");
    await Filesystem.deleteFile({ path: `file://${path}` }).catch(() => undefined);
  }
}

type NeedsBytes = (name: string, mime?: string) => boolean;

export interface OpenedFile {
  /** Already read from the WebView response for a non-streaming editor. */
  buffer?: ArrayBuffer;
  /** The file itself, streamed from the staged copy rather than copied through the bridge. */
  file: File;
  name: string;
  mime?: string;
  /** Set when the OS granted write access: what Save writes back to. */
  uri?: string;
  key?: string;
  writable?: boolean;
  persisted?: boolean;
}

/** Raised when the OS asked us to open something and we could not: better said than swallowed. */
export class OpenedFileError extends Error {
  constructor(readonly filename: string, cause?: unknown) {
    super(`could not read ${filename}`, cause === undefined ? undefined : { cause });
    this.name = "OpenedFileError";
  }
}

/**
 * A file opened via "Open with", if one is pending (null on the web or a normal launch).
 * Throws OpenedFileError when one WAS pending and could not be read, so the caller can say so
 * instead of quietly showing a blank document.
 */
export async function getOpenedFile(needsBytes?: NeedsBytes): Promise<OpenedFile | null> {
  if (!isNative()) return null;
  let p: OpenedPayload;
  try {
    p = await FileOpener.getPendingFile();
  } catch {
    return null;
  }
  if (p?.files?.length) {
    // Several files were shared: no single file to open, the app opens them as a queue.
    sharedSelection = p.files;
    return null;
  }
  if (!p?.name) return null;
  return fetchStaged(p, needsBytes);
}

let sharedSelection: NativeDoc[] | null = null;

/** The files of a multiple share that getOpenedFile just saw, once. */
export function takeSharedSelection(): NativeDoc[] | null {
  const files = sharedSelection;
  sharedSelection = null;
  return files;
}

/** The system picker with several documents allowed (native only). Empty when cancelled. */
export async function pickDocumentsNative(): Promise<NativeDoc[]> {
  const p = await FileOpener.pickDocuments();
  return p?.files ?? [];
}

/** The system folder picker (native only): the folder's own files, empty when cancelled. */
export async function pickFolderNative(): Promise<NativeDoc[]> {
  const p = await FileOpener.pickFolder();
  return p?.files ?? [];
}

/** Copy one described document to the app and hand it back, as a picked one would be. */
export async function stageDocumentNative(uri: string, needsBytes?: NeedsBytes): Promise<PickedDocument> {
  const p = await FileOpener.stageDocument({ uri });
  if (!p?.name) throw new OpenedFileError(uri);
  return { ...(await fetchStaged(p, needsBytes)), uri, key: p.key || uri, writable: !!p.writable };
}

/** A staged document's bytes as a Blob, for a queue entry that plays it later. */
export async function stagedBlob(uri: string): Promise<Blob> {
  return (await stageDocumentNative(uri)).file;
}

/** Turn a staged payload into a File the app can open (it streams from the cache copy). */
async function fetchStaged(p: OpenedPayload, needsBytes?: NeedsBytes): Promise<OpenedFile> {
  const name = p.name ?? "file";
  if (!p.url) throw new OpenedFileError(name);
  try {
    const res = await fetch(p.url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    // Avoid response -> Blob -> arrayBuffer on Android. Keep a File for
    // fingerprinting. Bound the temporary copy and leave streams alone.
    const size = Number(res.headers.get("content-length"));
    const mime = p.mime || res.headers.get("content-type")?.split(";")[0]?.trim() || undefined;
    const direct = size > 0 && size <= 32 * 1024 * 1024 && needsBytes?.(name, mime);
    const body = direct ? await res.arrayBuffer() : await res.blob();
    return {
      ...(body instanceof ArrayBuffer ? { buffer: body } : {}),
      file: new File([body], name, mime ? { type: mime } : {}),
      name,
      ...(mime ? { mime } : {}),
      ...(p.uri ? { uri: p.uri, key: p.key || p.uri, writable: !!p.writable, persisted: !!p.persisted } : {}),
    };
  } catch (e) {
    throw new OpenedFileError(name, e);
  }
}

/** A document picked through Android's own picker, with what is needed to save to it and reopen it. */
export interface PickedDocument extends OpenedFile {
  uri: string;
  /** Stable identity for the recent list (the same file can come back under another URI). */
  key: string;
  writable: boolean;
}

/** Thrown when the phone has no app to create documents with; callers offer the share sheet. */
export class NoDocumentCreatorError extends Error {}

/** The system "create document" sheet, for Save As (native only). Null when cancelled. */
export async function createDocumentNative(name: string, mime: string): Promise<PickedDocument | null> {
  let p: OpenedPayload;
  try {
    p = await FileOpener.createDocument({ name, mime });
  } catch (e) {
    if ((e as { code?: string })?.code === "unavailable") throw new NoDocumentCreatorError(String(e));
    throw e;
  }
  if (!p?.name || !p.uri) return null;
  return { ...(await fetchStaged(p)), uri: p.uri, key: p.key || p.uri, writable: !!p.writable };
}

/** The system document picker (native only). Null when cancelled. */
export async function pickDocumentNative(): Promise<PickedDocument | null> {
  const p = await FileOpener.pickDocument();
  if (!p?.name || !p.uri) return null;
  return { ...(await fetchStaged(p)), uri: p.uri, key: p.key || p.uri, writable: !!p.writable };
}

/** Reopen a document picked earlier. Null when its permission is gone (moved, deleted, or revoked). */
export async function reopenDocumentNative(uri: string, needsBytes?: NeedsBytes): Promise<PickedDocument | null> {
  let p: OpenedPayload;
  try {
    p = await FileOpener.reopenDocument({ uri });
  } catch {
    return null;
  }
  if (!p?.name) return null;
  return { ...(await fetchStaged(p, needsBytes)), uri, key: p.key || uri, writable: !!p.writable };
}

/** Write bytes back to a picked document, through a cache file so no bytes cross the bridge twice. */
export async function writeDocumentNative(uri: string, bytes: Uint8Array | Blob): Promise<void> {
  const { Filesystem, Directory } = await import("@capacitor/filesystem");
  const path = `writeback-${Date.now()}`;
  await writeCacheFile(path, bytes);
  const { uri: fileUri } = await Filesystem.getUri({ path, directory: Directory.Cache });
  await FileOpener.writeDocument({ uri, path: decodeURIComponent(fileUri.replace(/^file:\/\//, "")) });
}

/** A document's size and last change as its provider reports them, without reading it. Null when it says neither. */
export async function statDocumentNative(uri: string): Promise<{ size: number; modified: number | null } | null> {
  const p = await FileOpener.statDocument({ uri }); // an older app build without it throws: no check
  const size = typeof p?.size === "number" && p.size >= 0 ? p.size : -1;
  const modified = typeof p?.modified === "number" && p.modified > 0 ? p.modified : null;
  return size < 0 && modified === null ? null : { size, modified };
}

/** Remove a document, to clear away one just created that could not be written. */
export async function deleteDocumentNative(uri: string): Promise<void> {
  try {
    await FileOpener.deleteDocument({ uri });
  } catch {
    /* an empty file left behind is better than a failed save reported twice */
  }
}

/** Release the lasting permission of a document the user removed from the recent list. */
export async function forgetDocumentNative(uri: string): Promise<void> {
  try {
    await FileOpener.forgetDocument({ uri });
  } catch {
    /* nothing to give back */
  }
}

// A multiple of 3, so every piece encodes to base64 without padding and the pieces join cleanly.
export const CACHE_WRITE_CHUNK = 3 * 256 * 1024;

/**
 * Write bytes to the app cache in pieces. One message holding a whole file as base64 costs the
 * native side 6 to 8 times its size and crashed low-memory phones with OutOfMemoryError.
 */
export async function writeCacheFile(path: string, bytes: Uint8Array | Blob, recursive = false): Promise<void> {
  const channel = (globalThis as { omnitextBinary?: BinaryChannel }).omnitextBinary;
  if (channel && !path.includes("/")) {
    try {
      return await (channelQueue = channelQueue.catch(() => undefined).then(() => writeThroughChannel(channel, path, bytes)));
    } catch (e) {
      console.warn("binary channel write failed, using the bridge", e);
    }
  }
  const { Filesystem, Directory } = await import("@capacitor/filesystem");
  // A Blob (a large file and its edits) is read a piece at a time, never whole.
  const size = bytes instanceof Blob ? bytes.size : bytes.length;
  const piece = async (i: number): Promise<Uint8Array> =>
    bytes instanceof Blob ? new Uint8Array(await bytes.slice(i, i + CACHE_WRITE_CHUNK).arrayBuffer()) : bytes.subarray(i, i + CACHE_WRITE_CHUNK);
  await Filesystem.writeFile({ path, data: bytesToBase64(await piece(0)), directory: Directory.Cache, recursive });
  for (let i = CACHE_WRITE_CHUNK; i < size; i += CACHE_WRITE_CHUNK) {
    await Filesystem.appendFile({ path, data: bytesToBase64(await piece(i)), directory: Directory.Cache });
  }
}

/** The app's binary channel (BinaryChannel.java): ArrayBuffers in, one reply per message. */
interface BinaryChannel {
  postMessage(message: string | ArrayBuffer): void;
  addEventListener(type: "message", fn: (e: { data: unknown }) => void): void;
  removeEventListener(type: "message", fn: (e: { data: unknown }) => void): void;
}

// The native side writes one file at a time: writes take turns.
let channelQueue: Promise<void> = Promise.resolve();
export const CHANNEL_CHUNK = 4 * 1024 * 1024;

/** Bytes straight into a cache file, with no base64: several times faster than the plugin bridge. */
export async function writeThroughChannel(channel: BinaryChannel, path: string, bytes: Uint8Array | Blob): Promise<void> {
  const waiting: ((answer: string) => void)[] = [];
  const onReply = (e: { data: unknown }) => waiting.shift()?.(String(e.data));
  const send = (message: string | ArrayBuffer) =>
    new Promise<string>((resolve) => {
      waiting.push(resolve);
      channel.postMessage(message);
    }).then((answer) => {
      if (answer !== "ok") throw new Error(answer);
    });
  channel.addEventListener("message", onReply);
  try {
    await send(`begin:${path}`);
    const size = bytes instanceof Blob ? bytes.size : bytes.length;
    for (let i = 0; i < size; i += CHANNEL_CHUNK) {
      await send(bytes instanceof Blob ? await bytes.slice(i, i + CHANNEL_CHUNK).arrayBuffer() : bytes.slice(i, i + CHANNEL_CHUNK).buffer);
    }
    await send("end");
  } finally {
    channel.removeEventListener("message", onReply);
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  // Recent WebViews encode the typed-array slice directly, avoiding a large
  // spread and a temporary binary string for each Android bridge message.
  const view = bytes as Uint8Array & { toBase64?(): string };
  if (typeof view.toBase64 === "function") return view.toBase64();
  let binary = "";
  const chunk = 0x8000; // chunk to avoid String.fromCharCode arg limits on big files
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Native "Save": a WebView ignores the blob-download trick, so write the bytes to
 * a temp file and hand it to the Android share/save sheet, letting the user place
 * it (Files, Drive, email, ...). The plugins load lazily so the web bundle is
 * unaffected. A rejected share (including dismissal) leaves the document unsaved.
 */
export async function saveBytesNative(bytes: Uint8Array | Blob, filename: string): Promise<boolean> {
  if (!isNative()) return false;
  const { Filesystem, Directory } = await import("@capacitor/filesystem");
  const { Share } = await import("@capacitor/share");
  const path = filename || "untitled";
  await writeCacheFile(path, bytes);
  const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache });
  try {
    await Share.share({ title: path, url: uri });
  } catch (error) {
    if ((error as Error)?.message !== "Share canceled") console.error("share failed", error);
    return false;
  }
  return true;
}
