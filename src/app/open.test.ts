// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { OpenedFileError, type NativeDoc, type OpenedFile, type PickedDocument } from "../core/platform";
import { opener, type OpenDeps, type Picked } from "./open";
import type { QueueTests } from "./queue-head";

const isMedia = (name: string) => /\.(mp3|mp4)$/.test(name);
const tests = <T,>(name: (x: T) => string, _mime: (x: T) => string | undefined, sortKey: (x: T) => string): QueueTests<T> => ({
  name,
  sortKey,
  isPlaylist: (x) => name(x).endsWith(".m3u"),
  isMedia: (x) => isMedia(name(x)),
  isSidecar: (n) => n.endsWith(".srt"),
  compare: (a, b) => a.localeCompare(b),
});
const staged = (uri: string): PickedDocument => ({ uri, key: uri, writable: true, name: uri.split("/").pop()!, file: new File(["x"], uri.split("/").pop()!) }) as PickedDocument;
const doc = (name: string): NativeDoc => ({ uri: `content://x/${name}`, name, mime: "" }) as NativeDoc;
const pick = (name: string): Picked => ({ file: new File(["x"], name), handle: null });

function deps(over: Partial<OpenDeps> = {}): OpenDeps & { order: string[] } {
  const order: string[] = [];
  return {
    order,
    openLocalFile: vi.fn(async () => true),
    openedFromDisk: vi.fn(),
    keepingCurrent: vi.fn((fn) => fn()) as OpenDeps["keepingCurrent"],
    loading: { begin: vi.fn((n) => void order.push(`begin:${n}`)), end: vi.fn(() => void order.push("end")) },
    handOverFiles: vi.fn(),
    queueTests: tests,
    relativePath: (f) => f.name,
    stage: vi.fn(async (uri: string) => staged(uri)),
    stagedBlob: vi.fn(async () => new Blob()),
    pendingFile: vi.fn(async () => null),
    takeSharedSelection: vi.fn(() => null),
    error: vi.fn(),
    t: (key, vars) => (vars ? `${key}:${Object.values(vars).join(",")}` : key),
    ...over,
  };
}

describe("opening a selection", () => {
  it("opens one file as it is", async () => {
    const d = deps();
    const p = pick("a.txt");
    expect(await opener(d).openSelection([p], "upload")).toBe(p);
    expect(d.openLocalFile).toHaveBeenCalledWith(p.file, "upload", null);
    expect(d.handOverFiles).not.toHaveBeenCalled();
  });

  it("steps through several documents in path order", async () => {
    const d = deps();
    const opened = await opener(d).openSelection([pick("b.txt"), pick("a.txt")], "fs");
    expect(opened?.file.name).toBe("a.txt");
    const links = vi.mocked(d.openLocalFile).mock.calls[0]![3]!;
    expect(links.siblings?.at).toBe(0);
  });

  it("hands media over as a queue and takes it back after", async () => {
    const d = deps();
    const opened = await opener(d).openSelection([pick("b.mp3"), pick("a.mp3")], "upload");
    expect(opened?.file.name).toBe("a.mp3");
    expect(vi.mocked(d.handOverFiles).mock.calls.map((c) => c[0]?.length ?? null)).toEqual([2, null]);
  });

  it("returns null for nothing", async () => {
    expect(await opener(deps()).openSelection([], "upload")).toBeNull();
  });
});

describe("Android selections", () => {
  it("stages one document under the spinner and remembers it", async () => {
    const d = deps();
    await opener(d).openNativeSelection([doc("a.txt")]);
    expect(d.order).toEqual(["begin:a.txt", "end"]);
    expect(d.stage).toHaveBeenCalledWith("content://x/a.txt");
    expect(d.openedFromDisk).toHaveBeenCalledWith(expect.objectContaining({ kind: "android", uri: "content://x/a.txt" }), expect.any(File), true);
  });

  it("queues several media files, staging only the first and not remembering it", async () => {
    const d = deps();
    await opener(d).openNativeSelection([doc("b.mp3"), doc("a.mp3")]);
    expect(d.order[0]).toBe("begin:null");
    expect(d.stage).toHaveBeenCalledTimes(1);
    expect(d.stage).toHaveBeenCalledWith("content://x/a.mp3");
    expect(vi.mocked(d.openedFromDisk).mock.calls[0]![2]).toBe(false);
    const handed = vi.mocked(d.handOverFiles).mock.calls[0]![0]!;
    await handed[0]!.load!();
    expect(d.stagedBlob).toHaveBeenCalledWith("content://x/b.mp3");
    expect(vi.mocked(d.handOverFiles).mock.calls.at(-1)![0]).toBeNull();
  });

  it("opens the first of several documents that are not a queue", async () => {
    const d = deps();
    await opener(d).openNativeSelection([doc("a.txt"), doc("b.txt")]);
    expect(d.stage).toHaveBeenCalledWith("content://x/a.txt");
    expect(d.handOverFiles).not.toHaveBeenCalled();
  });

  it("ends the spinner when staging fails", async () => {
    const d = deps({ stage: vi.fn().mockRejectedValue(new Error("gone")) });
    await expect(opener(d).openNativeSelection([doc("a.txt")])).rejects.toThrow("gone");
    expect(d.order).toEqual(["begin:a.txt", "end"]);
  });
});

describe("Open with", () => {
  const silent = () => vi.spyOn(console, "error").mockImplementation(() => {});
  afterEach(() => vi.restoreAllMocks());

  it("has nothing to do without a pending file, under the spinner", async () => {
    const d = deps();
    expect(await opener(d).maybeOpenPendingFile()).toBe(false);
    expect(d.order).toEqual(["begin:null", "end"]);
    expect(d.openLocalFile).not.toHaveBeenCalled();
  });

  it("says which file could not be read", async () => {
    silent();
    const d = deps({ pendingFile: vi.fn().mockRejectedValue(new OpenedFileError("big.pdf")) });
    expect(await opener(d).maybeOpenPendingFile()).toBe(false);
    expect(d.error).toHaveBeenCalledWith("notify.readFailed:big.pdf");
    expect(d.order).toEqual(["begin:null", "end"]);
  });

  it("says a document could not be read when the error has no name", async () => {
    silent();
    const d = deps({ pendingFile: vi.fn().mockRejectedValue(new Error("bridge")) });
    expect(await opener(d).maybeOpenPendingFile()).toBe(false);
    expect(d.error).toHaveBeenCalledWith("notify.readFailed:notify.documentWord");
  });

  it("falls back to a shared selection, keeping the current document", async () => {
    const d = deps({ takeSharedSelection: vi.fn(() => [doc("a.txt")]) });
    expect(await opener(d).maybeOpenPendingFile()).toBe(true);
    expect(d.keepingCurrent).toHaveBeenCalledTimes(1);
    expect(d.stage).toHaveBeenCalledWith("content://x/a.txt");
    expect(d.order).toEqual(["begin:null", "begin:a.txt", "end", "end"]);
  });

  it("reports a shared selection that fails and still counts it as handled", async () => {
    silent();
    const d = deps({ takeSharedSelection: vi.fn(() => [doc("a.txt")]), stage: vi.fn().mockRejectedValue(new Error("gone")) });
    expect(await opener(d).maybeOpenPendingFile()).toBe(true);
    expect(d.error).toHaveBeenCalledWith("notify.readFailed:notify.documentWord");
  });

  it("opens a writable file with its link, remembered as the OS said", async () => {
    const file = new File(["x"], "a.txt");
    const opened: OpenedFile = { file, name: "a.txt", uri: "content://x/a.txt", writable: true, persisted: false };
    const d = deps({ pendingFile: vi.fn(async () => opened) });
    expect(await opener(d).maybeOpenPendingFile()).toBe(true);
    expect(d.openLocalFile).toHaveBeenCalledWith(file, "intent", null, { nativeUri: "content://x/a.txt", nativeWritable: true }, undefined);
    expect(d.openedFromDisk).toHaveBeenCalledWith({ kind: "android", name: "a.txt", uri: "content://x/a.txt", key: "content://x/a.txt" }, file, false);
  });

  it("opens a read-only file with a link that cannot save", async () => {
    const file = new File(["x"], "a.txt");
    const d = deps({ pendingFile: vi.fn(async () => ({ file, name: "a.txt", uri: "content://x/a.txt", key: "k" })) });
    await opener(d).maybeOpenPendingFile();
    expect(d.openLocalFile).toHaveBeenCalledWith(file, "intent", null, { nativeUri: "content://x/a.txt", nativeWritable: false }, undefined);
    expect(d.openedFromDisk).toHaveBeenCalledWith({ kind: "android", name: "a.txt", uri: "content://x/a.txt", key: "k" }, file, false);
  });

  it("opens a file with no URI without a recent entry", async () => {
    const file = new File(["x"], "a.txt");
    const d = deps({ pendingFile: vi.fn(async () => ({ file, name: "a.txt" })) });
    await opener(d).maybeOpenPendingFile();
    expect(d.openLocalFile).toHaveBeenCalledWith(file, "intent", null, undefined, undefined);
    expect(d.openedFromDisk).not.toHaveBeenCalled();
  });
});

describe("PWA share target", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    history.replaceState(null, "", "/");
  });

  it("ignores a launch without the marker", async () => {
    const d = deps();
    expect(await opener(d).maybeOpenSharedFile()).toBe(false);
  });

  it("opens the cached file and clears the marker", async () => {
    history.replaceState(null, "", "/app/?share-target=1");
    const res = new Response(new Blob(["hello"]), { headers: { "X-Filename": encodeURIComponent("my notes.txt"), "Content-Type": "text/plain" } });
    const cache = { match: vi.fn(async () => res), delete: vi.fn(async () => true) };
    vi.stubGlobal("caches", { open: vi.fn(async () => cache) });
    const d = deps();
    expect(await opener(d).maybeOpenSharedFile()).toBe(true);
    expect(location.search).toBe("");
    expect(cache.delete).toHaveBeenCalledWith("shared-file");
    const file = vi.mocked(d.openLocalFile).mock.calls[0]![0];
    expect([file.name, file.type, file.size]).toEqual(["my notes.txt", "text/plain", 5]);
  });

  it("opens nothing when the cache is empty", async () => {
    history.replaceState(null, "", "/?share-target");
    vi.stubGlobal("caches", { open: vi.fn(async () => ({ match: vi.fn(async () => undefined) })) });
    const d = deps();
    expect(await opener(d).maybeOpenSharedFile()).toBe(false);
    expect(d.openLocalFile).not.toHaveBeenCalled();
  });
});
