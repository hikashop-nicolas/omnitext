import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// The native "Open with" bridge. What matters here is that the file comes across as something
// STREAMABLE: it used to arrive as base64 inside the bridge message, which cannot carry a
// video (held in memory whole, a third larger encoded, one JSON string) and failed silently,
// leaving the app on a blank document as though no file had been asked for.

const pending = vi.fn();
let native = true;

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => native },
  registerPlugin: () => ({ getPendingFile: pending }),
}));

const { getOpenedFile, OpenedFileError } = await import("./platform");

const originalFetch = globalThis.fetch;

beforeEach(() => {
  native = true;
  pending.mockReset();
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("getOpenedFile", () => {
  it("is inert on the web", async () => {
    native = false;
    expect(await getOpenedFile()).toBeNull();
    expect(pending).not.toHaveBeenCalled();
  });

  it("is null when nothing was opened", async () => {
    pending.mockResolvedValue({});
    expect(await getOpenedFile()).toBeNull();
  });

  it("fetches the staged copy as a File, keeping the name and type", async () => {
    pending.mockResolvedValue({ name: "clip.mp4", mime: "video/mp4", url: "http://localhost/_capacitor_file_/tmp/clip.mp4" });
    globalThis.fetch = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "video/mp4" } })) as typeof fetch;
    const opened = (await getOpenedFile())!;
    expect(opened.name).toBe("clip.mp4");
    expect(opened.mime).toBe("video/mp4");
    // A File, not bytes: this is what lets a video stream instead of being held in memory.
    expect(opened.file).toBeInstanceOf(File);
    expect(opened.file.name).toBe("clip.mp4");
    expect(opened.file.type).toBe("video/mp4");
    expect(opened.file.size).toBe(3);
  });

  it("falls back to the blob's own type when the OS gave none", async () => {
    pending.mockResolvedValue({ name: "clip.webm", mime: "", url: "http://localhost/staged" });
    globalThis.fetch = vi.fn(async () => new Response(new Uint8Array([1]), { headers: { "Content-Type": "video/webm" } })) as typeof fetch;
    expect((await getOpenedFile())!.file.type).toBe("video/webm");
  });

  it("reports a file it could not read, rather than pretending none was asked for", async () => {
    // A blank document with no explanation is how this failed before: the OS had asked for a
    // file and the app simply opened empty.
    pending.mockResolvedValue({ name: "big.mkv", mime: "video/x-matroska" }); // no url: staging failed
    await expect(getOpenedFile()).rejects.toBeInstanceOf(OpenedFileError);

    pending.mockResolvedValue({ name: "big.mkv", url: "http://localhost/gone" });
    globalThis.fetch = vi.fn(async () => new Response("", { status: 404 })) as typeof fetch;
    await expect(getOpenedFile()).rejects.toMatchObject({ filename: "big.mkv" });
  });

  it("stays quiet when the plugin itself is unavailable", async () => {
    pending.mockRejectedValue(new Error("no such plugin"));
    expect(await getOpenedFile()).toBeNull();
  });

  // A file opened from the Android file explorer used to arrive as a nameless copy, so Save
  // had nothing to write to and offered the share sheet instead of saving the file.
  it("carries the document to write back to when the OS granted write access", async () => {
    pending.mockResolvedValue({
      name: "notes.md",
      url: "http://localhost/staged",
      uri: "content://docs/notes.md",
      key: "path:Documents/notes.md",
      writable: true,
      persisted: true,
    });
    globalThis.fetch = vi.fn(async () => new Response(new Uint8Array([1]))) as typeof fetch;
    const opened = (await getOpenedFile())!;
    expect(opened.uri).toBe("content://docs/notes.md");
    expect(opened.key).toBe("path:Documents/notes.md");
    expect(opened.writable).toBe(true);
    expect(opened.persisted).toBe(true);
  });

  it("leaves no document link when there was no write grant", async () => {
    pending.mockResolvedValue({ name: "notes.md", url: "http://localhost/staged" });
    globalThis.fetch = vi.fn(async () => new Response(new Uint8Array([1]))) as typeof fetch;
    const opened = (await getOpenedFile())!;
    expect(opened.uri).toBeUndefined();
    expect(opened.writable).toBeUndefined();
  });
});

describe("direct Android document reads", () => {
  it("uses the response bytes once and keeps a File for reading position", async () => {
    pending.mockResolvedValue({ name: "sample.txt", url: "http://localhost/staged" });
    const res = new Response("abc", { headers: { "Content-Type": "text/plain; charset=utf-8", "Content-Length": "3" } });
    const blob = vi.spyOn(res, "blob");
    globalThis.fetch = vi.fn(async () => res) as typeof fetch;
    const opened = await getOpenedFile((name, mime) => name === "sample.txt" && mime === "text/plain");
    expect(blob).not.toHaveBeenCalled();
    expect(new TextDecoder().decode(opened?.buffer)).toBe("abc");
    expect(await opened?.file.text()).toBe("abc");
  });

  it.each([["video.mp4", "3"], ["archive.zip", "3"], ["large.txt", "33554433"], ["unknown.txt", ""]])(
    "keeps %s on the Blob path", async (name, size) => {
      pending.mockResolvedValue({ name, url: "http://localhost/staged" });
      globalThis.fetch = vi.fn(async () => new Response("abc", { headers: { "Content-Length": size } })) as typeof fetch;
      const opened = await getOpenedFile(filename => filename.endsWith(".txt"));
      expect(opened?.buffer).toBeUndefined();
      expect(await opened?.file.text()).toBe("abc");
    });
});
