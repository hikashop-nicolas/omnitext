// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { archiveSiblings } from "../app/siblings";
import { createSiblingNav, type SiblingNavPlace } from "./sibling-nav";

function place(): SiblingNavPlace {
  const group = document.createElement("span");
  group.hidden = true;
  const prev = document.createElement("button");
  const next = document.createElement("button");
  const pos = document.createElement("span");
  group.append(prev, pos, next);
  document.body.append(group);
  return { group, prev, next, pos };
}

function setup(fits: boolean) {
  const toolbar = place();
  const bar = place();
  const state = { fits };
  const step = vi.fn();
  const placeBar = vi.fn();
  const nav = createSiblingNav({
    toolbar,
    bar,
    t: (k, p) => (p ? `${k} ${p.index}/${p.count}` : k),
    shortcutLabel: (k) => k,
    step,
    fitsToolbar: () => state.fits,
    placeBar,
  });
  return { nav, toolbar, bar, state, step, placeBar };
}

const link = (at: string) => archiveSiblings(["a", "b", "c"], async () => new Uint8Array(), at);

describe("sibling nav placement", () => {
  it("shows in the toolbar when it fits, never in both places", () => {
    const { nav, toolbar, bar } = setup(true);
    nav.update(link("b"));
    expect(nav.where()).toBe("toolbar");
    expect(toolbar.group.hidden).toBe(false);
    expect(bar.group.hidden).toBe(true);
  });

  it("moves to the bottom bar when the toolbar has no room, and back on refit", () => {
    const { nav, toolbar, bar, state, placeBar } = setup(false);
    nav.update(link("b"));
    expect(nav.where()).toBe("bar");
    expect(toolbar.group.hidden).toBe(true);
    expect(bar.group.hidden).toBe(false);
    expect(placeBar).toHaveBeenCalled();
    state.fits = true;
    nav.refit();
    expect(nav.where()).toBe("toolbar");
    expect(bar.group.hidden).toBe(true);
  });

  it("hides both without a set", () => {
    const { nav } = setup(false);
    nav.update(link("b"));
    nav.update(undefined);
    expect(nav.where()).toBeNull();
  });

  it("labels both places alike and disables at the ends", () => {
    const { nav, toolbar, bar } = setup(false);
    nav.update(link("a"));
    for (const p of [toolbar, bar]) {
      expect(p.pos.textContent).toBe("1 / 3");
      expect(p.group.getAttribute("aria-label")).toBe("app.filePosition 1/3");
      expect(p.prev.getAttribute("aria-label")).toBe("app.prevFile");
      expect(p.next.getAttribute("aria-label")).toBe("app.nextFile");
      expect(p.prev.disabled).toBe(true);
      expect(p.next.disabled).toBe(false);
    }
    nav.update(link("c"));
    expect(bar.next.disabled).toBe(true);
  });

  it("steps from either place", () => {
    const { nav, toolbar, bar, step } = setup(false);
    nav.update(link("b"));
    bar.next.click();
    toolbar.prev.click();
    expect(step.mock.calls).toEqual([[1], [-1]]);
  });
});
