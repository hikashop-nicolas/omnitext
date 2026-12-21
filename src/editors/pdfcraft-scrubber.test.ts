import { describe, expect, it } from "vitest";
import { longEnough, scrollForThumb, thumbTop } from "./pdfcraft-scrubber";

describe("page scroller", () => {
  it("puts the handle along its track as the pages scroll", () => {
    expect(thumbTop(0, 10_000, 648, 48)).toBe(0);
    expect(thumbTop(5_000, 10_000, 648, 48)).toBe(300);
    expect(thumbTop(10_000, 10_000, 648, 48)).toBe(600);
    expect(thumbTop(20_000, 10_000, 648, 48), "past the end").toBe(600);
    expect(thumbTop(-50, 10_000, 648, 48), "overscroll").toBe(0);
  });

  it("scrolls to where the handle is dragged, the inverse of thumbTop", () => {
    expect(scrollForThumb(0, 10_000, 648, 48)).toBe(0);
    expect(scrollForThumb(300, 10_000, 648, 48)).toBe(5_000);
    expect(scrollForThumb(900, 10_000, 648, 48), "dragged below the track").toBe(10_000);
    expect(scrollForThumb(-10, 10_000, 648, 48)).toBe(0);
    for (const y of [1_234, 7_777]) expect(Math.abs(scrollForThumb(thumbTop(y, 10_000, 648, 48), 10_000, 648, 48) - y)).toBeLessThan(10_000 / 600);
  });

  it("has nothing to do on a track too short or pages that fit", () => {
    expect(thumbTop(100, 0, 648, 48)).toBe(0);
    expect(scrollForThumb(100, 10_000, 40, 48)).toBe(0);
  });

  it("shows only on long documents", () => {
    expect(longEnough(20_000, 700, 40)).toBe(true);
    expect(longEnough(2_000, 700, 3), "a few pages").toBe(false);
    expect(longEnough(2_000, 700, 10), "small pages, zoomed out").toBe(false);
  });
});
