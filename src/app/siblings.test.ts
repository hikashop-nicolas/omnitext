import { describe, expect, it, vi } from "vitest";
import { archiveOrder } from "../core/archive";
import { archiveSiblings, fileOrder, fileSiblings, guardedStep, readSibling, stepKey, stepTarget, type ArchiveSiblings } from "./siblings";

const file = (path: string): File => {
  const f = new File(["x"], path.split("/").pop()!);
  Object.defineProperty(f, "webkitRelativePath", { value: path });
  return f;
};

describe("sibling order", () => {
  it("follows the archive listing: files only, by name", () => {
    const rows = archiveOrder([
      { name: "b.txt", dir: false },
      { name: "docs/", dir: true },
      { name: "a.md", dir: false },
      { name: "docs/c.png", dir: false },
    ]);
    expect(rows.map((r) => r.name)).toEqual(["a.md", "b.txt", "docs/c.png"]);
  });

  it("orders dropped files by path, numbers naturally", () => {
    const ordered = fileOrder([file("f/page10.txt"), file("f/page2.txt"), file("f/a.txt")].map((f) => ({ file: f, handle: null })));
    expect(fileSiblings(ordered)?.names).toEqual(["f/a.txt", "f/page2.txt", "f/page10.txt"]);
  });

  it("has no set for a single file or an entry missing from the listing", () => {
    expect(fileSiblings([{ file: file("a.txt"), handle: null }])).toBeNull();
    expect(archiveSiblings(["a"], async () => new Uint8Array(), "a")).toBeUndefined();
    expect(archiveSiblings(["a", "b"], async () => new Uint8Array(), "c")).toBeUndefined();
  });
});

describe("stepping", () => {
  const read = vi.fn(async (n: string) => new TextEncoder().encode(n));
  const link = archiveSiblings(["a", "b", "c"], read, "b")!;

  it("starts at the opened entry and stops at either end", () => {
    expect(link.at).toBe(1);
    expect(stepTarget(link, -1)).toBe(0);
    expect(stepTarget(link, 1)).toBe(2);
    expect(stepTarget({ ...link, at: 0 }, -1)).toBeNull();
    expect(stepTarget({ ...link, at: 2 }, 1)).toBeNull();
  });

  it("reads an entry only when stepped to, and prefers what was saved back", async () => {
    expect(read).not.toHaveBeenCalled();
    const set = link.set as ArchiveSiblings;
    expect(new TextDecoder().decode((await readSibling(set, "c")) as Uint8Array)).toBe("c");
    expect(read).toHaveBeenCalledWith("c");
    set.written.set("a", new Uint8Array([7]));
    expect(await readSibling(set, "a")).toEqual(new Uint8Array([7]));
    expect(read).toHaveBeenCalledTimes(1);
  });
});

describe("guardedStep", () => {
  const keepRuns = <T>(fn: () => Promise<T>): Promise<T | undefined> => fn();
  const keepRefuses = async <T>(): Promise<T | undefined> => undefined;

  let kept = 0;
  const keep = <T>(fn: () => Promise<T>): Promise<T | undefined> => {
    kept++;
    return keepRuns(fn);
  };

  it("replaces a clean file without the guard", async () => {
    kept = 0;
    const open = vi.fn(async () => true);
    expect(await guardedStep(false, keep, open)).toBe(true);
    expect(kept).toBe(0);
    expect(open).toHaveBeenCalledOnce();
  });

  it("sends an edited file through the open flow's guard", async () => {
    kept = 0;
    const open = vi.fn(async () => true);
    expect(await guardedStep(true, keep, open)).toBe(true);
    expect(kept).toBe(1);
    expect(open).toHaveBeenCalledOnce();
  });

  it("stays put when the guard says no", async () => {
    const open = vi.fn(async () => true);
    expect(await guardedStep(true, keepRefuses, open)).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });
});

describe("stepKey", () => {
  const key = (code: string, mods: Partial<KeyboardEvent> = {}, altGraph = false) => ({
    code,
    altKey: true,
    ctrlKey: true,
    metaKey: false,
    shiftKey: false,
    ...mods,
    getModifierState: (k: string) => altGraph && k === "AltGraph",
  });

  it("is Ctrl/Cmd+Alt with [ or ]", () => {
    expect(stepKey(key("BracketLeft"))).toBe(-1);
    expect(stepKey(key("BracketRight", { ctrlKey: false, metaKey: true }))).toBe(1);
  });

  it("leaves plain brackets, other modifiers and AltGr typing to the editors", () => {
    expect(stepKey(key("BracketLeft", { altKey: false }))).toBe(0);
    expect(stepKey(key("BracketLeft", { ctrlKey: false }))).toBe(0);
    expect(stepKey(key("BracketLeft", { shiftKey: true }))).toBe(0);
    expect(stepKey(key("BracketLeft", {}, true))).toBe(0);
    expect(stepKey(key("ArrowLeft"))).toBe(0);
  });
});
