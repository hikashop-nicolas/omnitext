// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { findScroller, ScrollPosition, whenReady } from "./position";

/** happy-dom does no layout: give an element the sizes a browser would. */
function sized(el: HTMLElement, scrollHeight: number, clientHeight: number, scrolls = true): HTMLElement {
  Object.defineProperty(el, "scrollHeight", { configurable: true, get: () => scrollHeight });
  Object.defineProperty(el, "clientHeight", { configurable: true, get: () => clientHeight });
  if (scrolls) el.style.overflowY = "auto";
  return el;
}

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("findScroller", () => {
  it("picks the scrolling element with the most to scroll, not a clipped one", () => {
    const root = document.body.appendChild(document.createElement("div"));
    const small = sized(root.appendChild(document.createElement("div")), 300, 200);
    const clipped = sized(root.appendChild(document.createElement("div")), 9000, 200, false);
    const page = sized(root.appendChild(document.createElement("div")), 5000, 500);
    expect(findScroller(root)).toBe(page);
    expect([small, clipped]).not.toContain(findScroller(root));
  });
});

describe("ScrollPosition", () => {
  it("saves the scroll as a fraction and puts it back on a document of another height", () => {
    vi.useFakeTimers();
    const root = document.body.appendChild(document.createElement("div"));
    const doc = sized(root.appendChild(document.createElement("div")), 2100, 100);
    doc.scrollTop = 500;
    const place = new ScrollPosition(() => root);
    const pos = place.get()!;
    expect(pos.y).toBe(0.25);

    const root2 = document.body.appendChild(document.createElement("div"));
    const doc2 = sized(root2.appendChild(document.createElement("div")), 4100, 100);
    new ScrollPosition(() => root2).set(pos);
    expect(doc2.scrollTop).toBe(1000);
  });

  it("waits for the document to have height before restoring", () => {
    vi.useFakeTimers();
    const root = document.body.appendChild(document.createElement("div"));
    const doc = root.appendChild(document.createElement("div"));
    doc.style.overflowY = "auto";
    new ScrollPosition(() => root).set({ y: 0.5 });
    expect(doc.scrollTop).toBe(0);
    sized(doc, 1100, 100);
    vi.advanceTimersByTime(150);
    expect(doc.scrollTop).toBe(500);
  });
});

describe("ScrollPosition following late content", () => {
  it("keeps following while the document still grows, and stops when the reader scrolls", () => {
    vi.useFakeTimers();
    const root = document.body.appendChild(document.createElement("div"));
    const doc = root.appendChild(document.createElement("div"));
    let height = 1100;
    Object.defineProperty(doc, "scrollHeight", { configurable: true, get: () => height });
    Object.defineProperty(doc, "clientHeight", { configurable: true, get: () => 100 });
    doc.style.overflowY = "auto";
    new ScrollPosition(() => root).set({ y: 0.5 });
    expect(doc.scrollTop).toBe(500);
    vi.advanceTimersByTime(2000);
    height = 2100; // a later part arrives
    vi.advanceTimersByTime(600);
    expect(doc.scrollTop).toBe(1000);
    vi.advanceTimersByTime(1800);
    height = 10_100; // another one, 4.4 s after the restore (past the old 3 s limit)
    vi.advanceTimersByTime(600);
    expect(doc.scrollTop).toBe(5000);
    doc.scrollTop = 4000; // the reader moves
    height = 20_100;
    vi.advanceTimersByTime(600);
    expect(doc.scrollTop).toBe(4000);
  });
});

describe("whenReady", () => {
  it("gives up when cancelled", () => {
    vi.useFakeTimers();
    let ready = false;
    let cancelled = false;
    const apply = vi.fn();
    whenReady(() => ready, apply, () => cancelled);
    cancelled = true;
    ready = true;
    vi.advanceTimersByTime(500);
    expect(apply).not.toHaveBeenCalled();
  });
});
