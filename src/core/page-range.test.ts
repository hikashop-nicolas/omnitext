import { describe, expect, it } from "vitest";
import { pageIndices, parsePages } from "./page-range";

describe("parsePages", () => {
  it("reads single pages and ranges", () => {
    expect(parsePages("1, 3, 51, 7-18")).toEqual([[1, 1], [3, 3], [51, 51], [7, 18]]);
    expect(parsePages("2 4;6 - 8,")).toEqual([[2, 2], [4, 4], [6, 8]]);
    expect(parsePages("9-5")).toEqual([[5, 9]]);
  });

  it("takes empty text as every page", () => {
    expect(parsePages("  ")).toEqual([]);
  });

  it("reads other digits, commas and dashes", () => {
    expect(parsePages("١، ٣-٥")).toEqual([[1, 1], [3, 5]]);
    expect(parsePages("۲")).toEqual([[2, 2]]);
    expect(parsePages("１、３〜５")).toEqual([[1, 1], [3, 5]]);
    expect(parsePages("3\u20135")).toEqual([[3, 5]]);
  });

  it("refuses what names no page", () => {
    for (const bad of ["a", "0", "0-3", "1-", "-4", "1-2-3", "1.5", ","]) expect(parsePages(bad), bad).toBeNull();
  });
});

describe("pageIndices", () => {
  it("gives each page once, in document order", () => {
    expect(pageIndices([[3, 5], [1, 1], [4, 4]], 5)).toEqual([0, 2, 3, 4]);
  });

  it("refuses a page past the end", () => {
    expect(pageIndices([[1, 1], [7, 9999999]], 8)).toBeNull();
  });
});
