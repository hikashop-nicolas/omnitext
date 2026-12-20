import { describe, expect, it } from "vitest";
import { scrollToShow } from "./keep-caret";

describe("keeping the caret above the keyboard", () => {
  const box = { top: 50, bottom: 580 };
  it("leaves a visible caret alone", () => {
    expect(scrollToShow({ top: 300, bottom: 318 }, box)).toBe(0);
  });
  it("scrolls a caret under the keyboard up into view, with a margin", () => {
    expect(scrollToShow({ top: 642, bottom: 657 }, box)).toBe(657 - 580 + 12);
  });
  it("scrolls a caret above the pane down into view", () => {
    expect(scrollToShow({ top: 20, bottom: 38 }, box)).toBe(20 - 50 - 12);
  });
  it("keeps the top of a field taller than the room in view", () => {
    expect(scrollToShow({ top: 400, bottom: 1400 }, box)).toBe(400 - 50 - 12);
  });
});
