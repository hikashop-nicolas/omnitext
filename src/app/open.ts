import { OpenedFileError, type NativeDoc, type OpenedFile, type PickedDocument } from "../core/platform";
import type { HandedFile } from "../core/media-handoff";
import type { NewRecent } from "../core/recent-files";
import { queueHead, type QueueTests } from "./queue-head";
import { fileOrder, fileSiblings } from "./siblings";
import type { FsHandle, SessionLinks } from "./session";

/** A file chosen or dropped, with the handle that lets Save write back where it came from. */
export interface Picked {
  file: File;
  handle: FsHandle | null;
}

/** What opening needs from the app and the platform, passed in so it can be tested on its own. */
export interface OpenDeps {
  openLocalFile(file: File, scheme: string, handle: FsHandle | null, links?: SessionLinks, buffer?: ArrayBuffer): Promise<boolean>;
  openedFromDisk(entry: NewRecent, file: File, remember: boolean): void;
  keepingCurrent<T>(fn: () => Promise<T>): Promise<T | undefined>;
  loading: { begin(name: string | null): void; end(): void };
  handOverFiles(files: HandedFile[] | null): void;
  /** The queue rule's tests for one kind of selected item. */
  queueTests<T>(name: (x: T) => string, mime: (x: T) => string | undefined, sortKey: (x: T) => string): QueueTests<T>;
  relativePath(file: File): string;
  /** Android: copy a described document to the app; its staged copy as a blob. */
  stage(uri: string): Promise<PickedDocument>;
  stagedBlob(uri: string): Promise<Blob>;
  /** Android "Open with": the pending file, null when none, OpenedFileError when unreadable. */
  pendingFile(): Promise<OpenedFile | null>;
  takeSharedSelection(): NativeDoc[] | null;
  error(message: string): void;
  t(key: string, vars?: Record<string, string>): string;
}

export function opener(deps: OpenDeps) {
  /**
   * Several files at once. Audio or video among them, or a playlist file, becomes one queue: the
   * first file is the document and the rest are handed to the media editor that mounts for it.
   * Anything else keeps the old rule, that the first file is the one that opens. Returns the one
   * that opened, so the caller can remember it.
   */
  async function openSelection(picked: Picked[], scheme: string): Promise<Picked | null> {
    const [only] = picked;
    if (!only) return null;
    const first = queueHead(picked, deps.queueTests((p) => p.file.name, (p) => p.file.type, (p) => deps.relativePath(p.file)));
    if (!first) {
      // Files that came together (a dropped folder) step from one to the next, in path order.
      const ordered = fileOrder(picked);
      const set = fileSiblings(ordered);
      if (!set) {
        await deps.openLocalFile(only.file, scheme, only.handle);
        return only;
      }
      const start = ordered[0]!;
      await deps.openLocalFile(start.file, scheme, start.handle, { siblings: { set, at: 0 } });
      return start;
    }
    deps.handOverFiles(picked.map((p) => p.file));
    try {
      await deps.openLocalFile(first.file, scheme, first.handle);
    } finally {
      deps.handOverFiles(null);
    }
    return first;
  }

  async function openPicked(picked: PickedDocument, opts: { source?: string; remember?: boolean } = {}): Promise<void> {
    await deps.openLocalFile(picked.file, opts.source ?? "content", null, { nativeUri: picked.uri, nativeWritable: picked.writable }, picked.buffer);
    // A grant that dies with this run would leave a recent entry that cannot be reopened.
    deps.openedFromDisk({ kind: "android", name: picked.name, uri: picked.uri, key: picked.key }, picked.file, opts.remember !== false);
  }

  /**
   * What Android's pickers and share sheet hand over, described and not yet copied. One document
   * opens as it always did. Several become a queue whose files are copied out of their provider
   * one at a time, as they play, so a long queue costs the cache one file and not all of them.
   */
  async function openNativeSelection(docs: NativeDoc[]): Promise<void> {
    deps.loading.begin(docs.length === 1 ? docs[0]!.name : null);
    try {
      await openNativeDocs(docs);
    } finally {
      deps.loading.end();
    }
  }
  async function openNativeDocs(docs: NativeDoc[]): Promise<void> {
    const [only] = docs;
    if (!only) return;
    if (docs.length === 1) {
      await openPicked(await deps.stage(only.uri));
      return;
    }
    const first = queueHead(docs, deps.queueTests((d) => d.name, (d) => d.mime, (d) => d.name));
    if (!first) {
      await openPicked(await deps.stage(only.uri));
      return;
    }
    deps.handOverFiles(docs.map((d) => ({ name: d.name, type: d.mime, load: () => deps.stagedBlob(d.uri) })));
    try {
      await openPicked(await deps.stage(first.uri), { remember: false });
    } finally {
      deps.handOverFiles(null);
    }
  }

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
      await deps.openLocalFile(new File([blob], name, type ? { type } : {}), "intent", null);
      return true;
    } catch (e) {
      console.error("shared file open failed", e);
      return false;
    }
  }

  // Open a file handed to us via the OS "Open with"; returns true if one was pending.
  // It goes through openLocalFile, the same path a dropped file takes, so a video or an archive
  // streams from the staged copy instead of being read into memory whole.
  async function maybeOpenPendingFile(): Promise<boolean> {
    // Reading a large file from its content URI takes a while: the spinner covers that too.
    deps.loading.begin(null);
    try {
      return await openPendingFile();
    } finally {
      deps.loading.end();
    }
  }
  async function openPendingFile(): Promise<boolean> {
    let opened: OpenedFile | null;
    try {
      opened = await deps.pendingFile();
    } catch (e) {
      // The OS did ask us to open something. Say that it failed rather than showing a blank
      // document and letting it look as though nothing had been asked for.
      const name = e instanceof OpenedFileError ? e.filename : "";
      console.error("opened-file read failed", e);
      deps.error(deps.t("notify.readFailed", { what: name || deps.t("notify.documentWord") }));
      return false;
    }
    if (!opened) {
      const shared = deps.takeSharedSelection();
      if (!shared) return false;
      try {
        await deps.keepingCurrent(() => openNativeSelection(shared));
      } catch (e) {
        console.error("shared files open failed", e);
        deps.error(deps.t("notify.readFailed", { what: deps.t("notify.documentWord") }));
      }
      return true;
    }
    const file = opened;
    // Already running: the document on screen is kept in Previous documents, not discarded.
    // Opened from the file explorer with write access: the same link a picked document gets,
    // so Save writes back to the file rather than offering a copy to share.
    await deps.keepingCurrent(async () => {
      if (file.uri && file.writable) {
        const key = file.key || file.uri;
        await openPicked({ ...file, uri: file.uri, key, writable: true }, { source: "intent", remember: file.persisted });
      } else {
        // Read-only: the link cannot save, but it tells a second open of the same file.
        await deps.openLocalFile(file.file, "intent", null, file.uri ? { nativeUri: file.uri, nativeWritable: false } : undefined, file.buffer);
        if (file.uri) deps.openedFromDisk({ kind: "android", name: file.name, uri: file.uri, key: file.key || file.uri }, file.file, false);
      }
    });
    return true;
  }

  return { openSelection, openPicked, openNativeSelection, maybeOpenSharedFile, maybeOpenPendingFile };
}
