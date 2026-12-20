import { describe, expect, it, vi } from "vitest";
import { diskWatch, sameStamp, type DiskStamp } from "./disk-change";

const doc = { id: "a", filename: "notes.md" };
const stamp = (size: number, modified: number | null = 1000): DiskStamp => ({ size, modified });

function watch(stats: (DiskStamp | null | Error)[], answer: "copy" | "overwrite" | null = null) {
  const stat = vi.fn(async () => {
    const next = stats.shift();
    if (next instanceof Error) throw next;
    return next ?? null;
  });
  const ask = vi.fn(async () => answer);
  return { w: diskWatch({ stat, ask }), stat, ask };
}

describe("sameStamp", () => {
  it("compares size and, when both know it, the modification time", () => {
    expect(sameStamp(stamp(5), stamp(5))).toBe(true);
    expect(sameStamp(stamp(5), stamp(6))).toBe(false);
    expect(sameStamp(stamp(5, 1), stamp(5, 2))).toBe(false);
    expect(sameStamp(stamp(5, null), stamp(5, 2))).toBe(true);
  });
});

describe("a file changed by another app", () => {
  it("saves without asking when the file is as it was opened", async () => {
    const { w, ask } = watch([stamp(5), stamp(5)]);
    w.opened(doc);
    expect(await w.beforeSave(doc)).toBe("save");
    expect(ask).not.toHaveBeenCalled();
  });

  it("asks when the file changed, and follows the answer", async () => {
    for (const [answer, verdict] of [["copy", "copy"], ["overwrite", "save"], [null, "cancel"]] as const) {
      const { w, ask } = watch([stamp(5, 1), stamp(5, 2)], answer);
      w.opened(doc);
      expect(await w.beforeSave(doc)).toBe(verdict);
      expect(ask).toHaveBeenCalledWith("notes.md");
    }
  });

  it("a save of ours becomes the version compared with", async () => {
    const { w, ask } = watch([stamp(5, 1), stamp(5, 1), stamp(9, 3), stamp(9, 3)]);
    w.opened(doc);
    expect(await w.beforeSave(doc)).toBe("save");
    await w.note(doc); // written: the file now has our stamp
    expect(await w.beforeSave(doc)).toBe("save");
    expect(ask).not.toHaveBeenCalled();
  });

  it("a view switch keeps the stamp from the open", async () => {
    const { w, stat, ask } = watch([stamp(5, 1), stamp(5, 2)], "overwrite");
    w.opened(doc);
    w.opened(doc);
    expect(stat).toHaveBeenCalledTimes(1);
    expect(await w.beforeSave(doc)).toBe("save");
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("does not ask when either stat cannot tell", async () => {
    for (const stats of [[null, stamp(5)], [new Error("no stat"), stamp(5)], [stamp(5), null], [stamp(5), new Error("gone")]]) {
      const { w, ask } = watch(stats);
      w.opened(doc);
      expect(await w.beforeSave(doc)).toBe("save");
      expect(ask).not.toHaveBeenCalled();
    }
  });

  it("a document never stamped saves as before, with no stat", async () => {
    const { w, stat } = watch([stamp(5)]);
    expect(await w.beforeSave(doc)).toBe("save");
    expect(stat).not.toHaveBeenCalled();
  });

  it("waits for a stamp still being taken at open", async () => {
    let release!: (s: DiskStamp) => void;
    const first = new Promise<DiskStamp>((r) => (release = r));
    const stat = vi.fn().mockReturnValueOnce(first).mockResolvedValueOnce(stamp(7, 2));
    const ask = vi.fn(async () => null);
    const w = diskWatch({ stat, ask });
    w.opened(doc);
    const verdict = w.beforeSave(doc);
    release(stamp(5, 1));
    expect(await verdict).toBe("cancel");
  });

  it("forget drops the stamp", async () => {
    const { w, ask } = watch([stamp(5, 1), stamp(5, 2)]);
    w.opened(doc);
    w.forget(doc.id);
    expect(await w.beforeSave(doc)).toBe("save");
    expect(ask).not.toHaveBeenCalled();
  });
});

describe("coming back to the window", () => {
  it("reloads an unedited document another app changed", async () => {
    const { w } = watch([stamp(5), stamp(5), stamp(9)]);
    w.opened(doc);
    expect(await w.onReturn(doc, false)).toBeNull();
    expect(await w.onReturn(doc, false)).toBe("reload");
  });

  it("warns once per change about an edited one, and Save still asks", async () => {
    const { w, ask } = watch([stamp(5), stamp(9), stamp(9), stamp(12), stamp(12)], "overwrite");
    w.opened(doc);
    expect(await w.onReturn(doc, true)).toBe("warn");
    expect(await w.onReturn(doc, true)).toBeNull();
    expect(await w.onReturn(doc, true)).toBe("warn");
    expect(await w.beforeSave(doc)).toBe("save");
    expect(ask).toHaveBeenCalledOnce();
  });

  it("does nothing without a stamp or when the file cannot be read", async () => {
    const { w } = watch([stamp(5), null]);
    expect(await w.onReturn(doc, false)).toBeNull();
    w.opened(doc);
    expect(await w.onReturn(doc, false)).toBeNull();
  });
});
