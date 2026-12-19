import { describe, expect, it } from "vitest";
import { marker, memoryBudget, openRisk, override } from "./heavy-open";

const MB = 1024 ** 2;
const storage = (): Storage => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 };
};

describe("heavy opens", () => {
  it("budgets an eighth of the device, less in the Android app", () => {
    expect(memoryBudget(8, false)).toBe(1024 * MB);
    expect(memoryBudget(4, false)).toBe(512 * MB);
    expect(memoryBudget(8, true)).toBe(512 * MB);
    expect(memoryBudget(undefined, false)).toBe(512 * MB);
  });

  it("asks for a large CSV in Sheet, watches a mid-sized one, ignores the Text view", () => {
    const budget = memoryBudget(4, true);
    expect(openRisk("sheet", 60 * MB, budget)).toBe("ask");
    expect(openRisk("sheet", 40 * MB, budget)).toBe("watch");
    expect(openRisk("sheet", 5 * MB, budget)).toBeNull();
    expect(openRisk("codemirror", 400 * MB, budget)).toBeNull();
  });

  it("finds the marker once after a crash", () => {
    const s = storage();
    marker.set(s, { name: "big.csv", size: 60 * MB, editorId: "sheet" });
    expect(marker.take(s)).toEqual({ name: "big.csv", size: 60 * MB, editorId: "sheet" });
    expect(marker.take(s)).toBeNull();
    marker.set(s, { name: "ok.csv", size: 1, editorId: "sheet" });
    marker.clear(s);
    expect(marker.take(s)).toBeNull();
    const first = { name: "a.csv", size: 1, editorId: "sheet" };
    marker.set(s, first);
    marker.set(s, { name: "b.csv", size: 2, editorId: "sheet" });
    marker.release(s, first);
    expect(marker.take(s)?.name).toBe("b.csv");
  });

  it("applies the chosen view to that file only, once", () => {
    const s = storage();
    override.set(s, "big.csv", "codemirror");
    expect(override.take(s, "other.csv")).toBeNull();
    expect(override.take(s, "big.csv")).toBe("codemirror");
    expect(override.take(s, "big.csv")).toBeNull();
  });
});
