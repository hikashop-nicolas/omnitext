// @vitest-environment happy-dom
import { gzipSync, strToU8 } from "fflate";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OmnitextEngine } from "../core/engine";
import type { ParkedDoc } from "./doc-list";
import { fileOpener, type FileOpenDeps } from "./open-file";
import type { Session } from "./session";
import { state } from "./state";

function deps(over: Partial<FileOpenDeps> = {}) {
  return {
    formats: new OmnitextEngine({ fallbackEditorId: "codemirror" }).formats,
    mountDoc: vi.fn(async () => true),
    dirtyCopy: vi.fn((): ParkedDoc | undefined => undefined),
    switchToDoc: vi.fn(async () => undefined),
    pendingEdits: vi.fn(async () => undefined),
    newNavRoot: vi.fn(),
    loading: { begin: vi.fn(), end: vi.fn() },
    isNative: () => false,
    setStatus: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    formatSize: (mb: number | undefined) => `${mb} MB`,
    t: (key: string) => key,
    ...over,
  } satisfies FileOpenDeps;
}

beforeEach(() => {
  state.session = null;
});

describe("opening a file", () => {
  it("shows the unsaved copy already on screen for the same Android document, now writable", async () => {
    state.session = { dirty: true, nativeUri: "content://a", nativeWritable: false } as Session;
    const d = deps();
    expect(await fileOpener(d).openLocalFile(new File(["x"], "a.txt"), "content", null, { nativeUri: "content://a", nativeWritable: true })).toBe(true);
    expect(d.mountDoc).not.toHaveBeenCalled();
    expect(state.session.nativeWritable).toBe(true);
  });

  it("switches back to a kept unsaved copy of it rather than reading it again", async () => {
    const d = deps({ dirtyCopy: vi.fn(() => ({ id: "kept" }) as ParkedDoc) });
    expect(await fileOpener(d).openLocalFile(new File(["x"], "a.txt"), "content", null, { nativeUri: "content://a" })).toBe(true);
    expect(d.switchToDoc).toHaveBeenCalledWith("kept");
    expect(d.mountDoc).not.toHaveBeenCalled();
  });

  it("decodes text and mounts it with its bytes, as a new Back root", async () => {
    const d = deps();
    await fileOpener(d).openLocalFile(new File(["hello"], "a.txt"), "fs", null);
    expect(d.newNavRoot).toHaveBeenCalled();
    expect(d.mountDoc).toHaveBeenCalledWith(expect.objectContaining({ text: "hello", filename: "a.txt", uri: "fs://a.txt", gzipName: null }));
  });

  const gz = (s: string | Uint8Array) => gzipSync(typeof s === "string" ? strToU8(s) : s, { mtime: 0 }) as Uint8Array<ArrayBuffer>;

  it("unpacks gzip under an ordinary name and keeps it to compress again on save (issue #115)", async () => {
    const d = deps();
    await fileOpener(d).openLocalFile(new File([gz("hello")], "a1b2.body"), "fs", null);
    expect(d.mountDoc).toHaveBeenCalledWith(expect.objectContaining({ text: "hello", filename: "a1b2.body", gzipName: "a1b2.body" }));
  });

  it("unpacks such a file once, and shows a damaged one as it is without a notice about .gz", async () => {
    const d = deps();
    const once = gz(gz("hello"));
    await fileOpener(d).openLocalFile(new File([once], "a.body"), "fs", null);
    expect(d.mountDoc).toHaveBeenLastCalledWith(expect.objectContaining({ binary: true, bytes: new Uint8Array(gz("hello")), gzipName: "a.body" }));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = gz("hello world, hello world").slice(0, 20);
    await fileOpener(d).openLocalFile(new File([broken], "b.body"), "fs", null);
    expect(d.mountDoc).toHaveBeenLastCalledWith(expect.objectContaining({ binary: true, bytes: broken, gzipName: null }));
    expect(d.warn).not.toHaveBeenCalled();
  });

  it("keeps the Back trail when drilling into an archive entry", async () => {
    const d = deps();
    await fileOpener(d).openBuffer(new TextEncoder().encode("x").buffer as ArrayBuffer, "e.txt", "archive", null);
    expect(d.newNavRoot).not.toHaveBeenCalled();
    expect(d.mountDoc).toHaveBeenCalledWith(expect.objectContaining({ uri: "archive://e.txt" }));
  });

  it("passes the superseded result through", async () => {
    const d = deps({ mountDoc: vi.fn(async () => false) });
    expect(await fileOpener(d).openLocalFile(new File(["hello"], "a.txt"), "fs", null)).toBe(false);
  });
});
