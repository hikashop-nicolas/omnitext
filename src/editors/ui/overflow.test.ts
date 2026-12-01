// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { hideToFit, type BarItem } from "./overflow";

/** A row whose content width is the sum of its visible items' widths (happy-dom does no layout). */
function row(width: number, items: { w: number; sep?: boolean }[]): { bar: HTMLElement; list: BarItem[]; more: HTMLElement } {
  const bar = document.createElement("div");
  const list = items.map((it) => {
    const e = document.createElement("span");
    e.setAttribute("data-w", String(it.w));
    return { el: e, sep: it.sep };
  });
  const more = document.createElement("button");
  more.setAttribute("data-w", "10");
  bar.append(...list.map((i) => i.el), more);
  const visible = () => [...bar.children].filter((c) => (c as HTMLElement).style.display !== "none").reduce((n, c) => n + Number(c.getAttribute("data-w")), 0);
  Object.defineProperty(bar, "scrollWidth", { get: visible });
  Object.defineProperty(bar, "clientWidth", { get: () => width });
  return { bar, list, more };
}

const shown = (list: BarItem[]) => list.map((i) => i.el.style.display !== "none");

describe("hideToFit", () => {
  it("shows everything and hides the more button when the row fits", () => {
    const { bar, list, more } = row(100, [{ w: 30 }, { w: 30 }]);
    hideToFit(bar, list, more);
    expect(shown(list)).toEqual([true, true]);
    expect(more.style.display).toBe("none");
  });

  it("hides from the end and drops a trailing separator", () => {
    const { bar, list, more } = row(50, [{ w: 20 }, { w: 2, sep: true }, { w: 20 }, { w: 20 }]);
    hideToFit(bar, list, more);
    expect(shown(list)).toEqual([true, false, false, false]);
    expect(more.style.display).toBe("");
  });
});
