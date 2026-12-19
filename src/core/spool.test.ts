import { afterEach, describe, expect, it, vi } from "vitest";
import { canSpool, spoolStream, SpoolSpaceError, sweepSpool } from "./spool";

// A minimal origin private file system: enough for the spool's calls.
function fakeOpfs(quota = 1e9) {
  const files = new Map<string, Blob>();
  const dir = {
    async getFileHandle(name: string) {
      return {
        async createWritable() {
          const parts: BlobPart[] = [];
          return new WritableStream<Uint8Array>({ write: (c) => void parts.push(c.slice()), close: () => void files.set(name, new Blob(parts)) });
        },
        getFile: async () => new File([files.get(name) ?? new Blob([])], name),
      };
    },
    async removeEntry(name: string) {
      files.delete(name);
    },
    async *keys() {
      yield* [...files.keys()];
    },
  };
  vi.stubGlobal("FileSystemFileHandle", class { createWritable() {} });
  vi.stubGlobal("navigator", {
    storage: { getDirectory: async () => ({ getDirectoryHandle: async () => dir }), estimate: async () => ({ quota, usage: 0 }) },
    locks: undefined,
  });
  return files;
}

const streamOf = (s: string) => new Blob([s]).stream() as ReadableStream<Uint8Array>;

describe("spool", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is unavailable without a private file system, and then gives null", async () => {
    vi.stubGlobal("navigator", {});
    expect(canSpool()).toBe(false);
    expect(await spoolStream(streamOf("x"), "a.log")).toBeNull();
  });

  it("writes the stream to disk and gives it back as a named file", async () => {
    const files = fakeOpfs();
    const file = (await spoolStream(streamOf("hello\nworld"), "a.log", 11))!;
    expect(file.name).toBe("a.log");
    expect(await file.text()).toBe("hello\nworld");
    expect(files.size).toBe(1);
  });

  it("refuses when free storage cannot hold it", async () => {
    fakeOpfs(10 * 1024 * 1024);
    await expect(spoolStream(streamOf("x"), "big.log", 50 * 1024 * 1024)).rejects.toBeInstanceOf(SpoolSpaceError);
  });

  it("sweeps files no page holds", async () => {
    const files = fakeOpfs();
    files.set("left-by-a-crash", new Blob(["old"]));
    await sweepSpool();
    expect(files.has("left-by-a-crash")).toBe(false);
  });
});
