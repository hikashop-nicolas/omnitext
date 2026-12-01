import { el } from "./dom";

// Two ways to keep a toolbar to one row. Both fold items away from the end until the row fits:
// hideToFit hides them (the editor lists them in a menu), overflowRow moves them into a panel.

const fits = (row: HTMLElement): boolean => row.scrollWidth <= row.clientWidth + 1;

/** Folds items from the end, skipping the ones `skip` names, until the row fits. */
function foldFromEnd<T>(row: HTMLElement, items: readonly T[], fold: (it: T) => void, skip: (it: T) => boolean = () => false): void {
  for (let i = items.length - 1; i >= 0 && !fits(row); i--) if (!skip(items[i]!)) fold(items[i]!);
}

export interface BarItem {
  el: HTMLElement;
  sep?: boolean;
}

/** Hides what does not fit and shows `more` only then; separators with nothing to separate go too. */
export function hideToFit(row: HTMLElement, items: readonly BarItem[], more: HTMLElement): void {
  for (const it of items) it.el.style.display = "";
  more.style.display = "none";
  if (fits(row)) return;
  more.style.display = "";
  foldFromEnd(row, items, (it) => (it.el.style.display = "none"), (it) => !!it.sep);
  let seen = false;
  for (const it of items) {
    if (!it.sep) {
      if (it.el.style.display !== "none") seen = true;
    } else it.el.style.display = seen ? "" : "none";
  }
  for (let i = items.length - 1, any = false; i >= 0; i--) {
    const it = items[i]!;
    if (it.sep) it.el.style.display = any ? it.el.style.display : "none";
    else if (it.el.style.display !== "none") any = true;
  }
  if (!items.some((it) => !it.sep && it.el.style.display === "none")) more.style.display = "none";
}

/** Moves what does not fit, in order, into a panel opened by a "more" button made by `makeMore`. */
export function overflowRow(host: HTMLElement, row: HTMLElement, items: () => HTMLElement[], makeMore: (onClick: () => void) => HTMLButtonElement, panelClass: string): { more: HTMLButtonElement; layout: () => void; close: () => void } {
  const panel = el("div", panelClass);
  panel.hidden = true;
  host.appendChild(panel);
  const more = makeMore(() => {
    if (!panel.hidden) return close();
    panel.hidden = false;
    const a = more.getBoundingClientRect();
    const h = host.getBoundingClientRect();
    panel.style.left = `${Math.max(4, Math.min(a.left - h.left, h.width - panel.offsetWidth - 4))}px`;
    panel.style.top = `${a.bottom - h.top + 4}px`;
    setTimeout(() => document.addEventListener("pointerdown", away, true));
  });
  more.hidden = true;
  row.appendChild(more);
  const home = new Map<HTMLElement, HTMLElement>();
  const away = (e: Event): void => {
    if (!panel.contains(e.target as Node) && !more.contains(e.target as Node)) close();
  };
  function close(): void {
    panel.hidden = true;
    document.removeEventListener("pointerdown", away, true);
  }
  panel.addEventListener("click", () => close());
  const layout = (): void => {
    for (const [it, parent] of home) {
      if (parent === row) row.insertBefore(it, more);
      else parent.appendChild(it);
    }
    close();
    const list = items();
    for (const it of list) if (!home.has(it)) home.set(it, it.parentElement as HTMLElement);
    more.hidden = true;
    if (fits(row) || !row.clientWidth) return;
    more.hidden = false;
    foldFromEnd(row, list, (it) => panel.insertBefore(it, panel.firstChild));
  };
  return { more, layout, close };
}
