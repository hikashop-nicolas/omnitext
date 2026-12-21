import { describe, expect, it } from "vitest";
import { loosePosition, newerPosition, saveLoosePosition } from "./loose-positions";
import type { StoredPosition } from "./recent-files";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const pos = (fp: string, page: number, savedAt = page): StoredPosition => ({ editor: "pdfcraft", at: { page, off: 0 }, fp, savedAt });

describe("loose positions", () => {
  it("finds a file's position by its content, the last save winning", () => {
    const s = memory();
    saveLoosePosition(pos("a", 3), s);
    saveLoosePosition(pos("b", 7), s);
    saveLoosePosition(pos("a", 12), s);
    expect(loosePosition("a", s)?.at).toEqual({ page: 12, off: 0 });
    expect(loosePosition("b", s)?.at).toEqual({ page: 7, off: 0 });
    expect(loosePosition("c", s)).toBeUndefined();
  });

  it("keeps the most recent files only", () => {
    const s = memory();
    for (let i = 0; i < 5; i++) saveLoosePosition(pos(`f${i}`, i), s, 3);
    expect(loosePosition("f0", s)).toBeUndefined();
    expect(loosePosition("f1", s)).toBeUndefined();
    expect(loosePosition("f4", s)?.at).toEqual({ page: 4, off: 0 });
  });

  it("reads damaged storage as empty", () => {
    const s = memory();
    s.setItem("omnitext-positions", "{not json");
    expect(loosePosition("a", s)).toBeUndefined();
    saveLoosePosition(pos("a", 1), s);
    expect(loosePosition("a", s)?.at).toEqual({ page: 1, off: 0 });
  });

  it("works without storage", () => {
    expect(loosePosition("a", null)).toBeUndefined();
    expect(() => saveLoosePosition(pos("a", 1), null)).not.toThrow();
  });

  it("prefers the position saved last", () => {
    expect(newerPosition(pos("a", 1, 10), pos("a", 2, 20))?.at).toEqual({ page: 2, off: 0 });
    expect(newerPosition(pos("a", 1, 30), pos("a", 2, 20))?.at).toEqual({ page: 1, off: 0 });
    expect(newerPosition(undefined, pos("a", 2))?.at).toEqual({ page: 2, off: 0 });
    expect(newerPosition(pos("a", 1), undefined)?.at).toEqual({ page: 1, off: 0 });
  });
});
