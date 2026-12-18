// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { PptxCraftInstance } from "./pptxcraft.impl";

it("coalesces duplicate in-flight renders but allows a forced refresh", async () => {
  const render = vi.fn(async () => ({}));
  const deck = Object.assign(Object.create(PptxCraftInstance.prototype), {
    renderToken: 0, pendingKey: "", ov: {}, applySize: vi.fn(), session: { render },
  });
  const first = deck.renderMain("slide");
  void deck.renderMain("slide");
  expect(render).toHaveBeenCalledTimes(1);
  deck.invalidateRender();
  const next = deck.renderMain("slide");
  expect(render).toHaveBeenCalledTimes(2);
  deck.disposed = true;
  await Promise.all([first, next]);
  expect(deck.pendingKey).toBe("");
});

it("keeps offscreen thumbnails dirty and resumes when the strip opens", () => {
  const side = document.createElement("div");
  const deck = Object.assign(Object.create(PptxCraftInstance.prototype), {
    side, session: {}, ov: { slide: 0 }, thumbObserver: {}, visibleThumbs: new Set([3]),
    thumbDirty: new Set([0, 3]), thumbs: [],
  });
  side.classList.add("closed");
  deck.pumpThumbs();
  expect([...deck.thumbDirty]).toEqual([0, 3]);
  side.classList.remove("closed");
  deck.pumpThumbs();
  expect([...deck.thumbDirty]).toEqual([0]);
  deck.disposed = true;
});
