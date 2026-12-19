import { describe, expect, it, vi } from "vitest";
import type { PickedDocument } from "../core/platform";
import { nativeSaver, type NativeSaveDeps } from "./native-save";

const picked = (name = "copy.txt"): PickedDocument => ({ uri: `content://x/${name}`, key: name, writable: true, name, file: new File([], name) }) as PickedDocument;
const bytes = new Uint8Array([1, 2, 3]);
const fail = (code?: string) => Object.assign(new Error("write failed"), code ? { code } : {});

function deps(over: Partial<NativeSaveDeps> = {}): NativeSaveDeps {
  return {
    create: vi.fn(async (name: string) => picked(name)),
    write: vi.fn(async () => {}),
    remove: vi.fn(),
    share: vi.fn(async () => true),
    remember: vi.fn(),
    wrongType: vi.fn(() => false),
    ...over,
  };
}

describe("Android saves", () => {
  it("writes in place when the document came with a write grant", async () => {
    const d = deps();
    const s = { nativeUri: "content://x/a.txt", nativeWritable: true, filename: "a.txt" };
    expect(await nativeSaver(d).save(s, bytes, "a.txt", "text/plain", true)).toBe(true);
    expect(d.write).toHaveBeenCalledWith("content://x/a.txt", bytes);
    expect(d.create).not.toHaveBeenCalled();
  });

  it("asks where to save when writing in place is refused, then saves there from then on", async () => {
    const d = deps({ write: vi.fn().mockRejectedValueOnce(fail("not writable")).mockResolvedValue(undefined) });
    const s = { nativeUri: "content://x/a.txt", nativeWritable: true, filename: "a.txt" };
    expect(await nativeSaver(d).save(s, bytes, "a.txt", "text/plain", true)).toBe(true);
    expect(d.create).toHaveBeenCalledWith("a.txt", "text/plain");
    expect(s).toEqual({ nativeUri: "content://x/a.txt", nativeWritable: true, filename: "a.txt" });
    expect(d.remember).toHaveBeenCalled();
  });

  it("reports a write that broke off instead of offering the sheet", async () => {
    for (const code of ["restored", "partial"]) {
      const d = deps({ write: vi.fn().mockRejectedValue(fail(code)) });
      const s = { nativeUri: "content://x/a.txt", nativeWritable: true, filename: "a.txt" };
      await expect(nativeSaver(d).save(s, bytes, "a.txt", "text/plain", true)).rejects.toMatchObject({ code });
      expect(d.create).not.toHaveBeenCalled();
    }
  });

  it("saves nothing when the sheet is dismissed", async () => {
    const d = deps({ create: vi.fn(async () => null) });
    const s = { filename: "a.txt" };
    expect(await nativeSaver(d).save(s, bytes, "a.txt", "text/plain", false)).toBe(false);
    expect(d.write).not.toHaveBeenCalled();
    expect(s).toEqual({ filename: "a.txt" });
  });

  it("clears away a document it created but could not use", async () => {
    const wrong = deps({ wrongType: vi.fn(() => true) });
    expect(await nativeSaver(wrong).saveAs({ filename: "a.docx" }, bytes, "a.docx", "x")).toBe(false);
    expect(wrong.remove).toHaveBeenCalledWith("content://x/a.docx");
    expect(wrong.write).not.toHaveBeenCalled();

    const failing = deps({ write: vi.fn().mockRejectedValue(fail()) });
    const s = { filename: "a.txt" };
    await expect(nativeSaver(failing).saveAs(s, bytes, "a.txt", "text/plain")).rejects.toThrow("write failed");
    expect(failing.remove).toHaveBeenCalledWith("content://x/a.txt");
    expect(s).toEqual({ filename: "a.txt" });
  });

  it("opens one sheet at a time", async () => {
    let answer!: (p: PickedDocument | null) => void;
    const d = deps({ create: vi.fn(() => new Promise<PickedDocument | null>((ok) => (answer = ok))) });
    const saver = nativeSaver(d);
    const first = saver.saveAs({ filename: "a.txt" }, bytes, "a.txt", "text/plain");
    expect(await saver.saveAs({ filename: "a.txt" }, bytes, "a.txt", "text/plain")).toBe(false);
    answer(null);
    expect(await first).toBe(false);
    expect(d.create).toHaveBeenCalledTimes(1);
  });

  it("falls back to the share sheet on a build without a document creator", async () => {
    const d = deps({ create: vi.fn().mockRejectedValue(new Error("unavailable")) });
    expect(await nativeSaver(d).saveAs({ filename: "a.txt" }, bytes, "a.txt", "text/plain")).toBe(true);
    expect(d.share).toHaveBeenCalledWith(bytes, "a.txt");
  });
});
