// Page geometry for the new PDF editor, kept free of the DOM so it can be tested.

export interface PageSize {
  w: number;
  h: number;
}

export interface Layout {
  tops: number[];
  widths: number[];
  heights: number[];
  total: number;
}

/** The zoom at which the widest page fills `containerWidth` (less `padding` on each side). */
export function fitZoom(containerWidth: number, pages: PageSize[], padding = 12): number {
  const widest = pages.reduce((m, p) => Math.max(m, p.w), 0);
  if (!(widest > 0) || !(containerWidth > 0)) return 1;
  return Math.max(0.05, (containerWidth - 2 * padding) / widest);
}

/** Pages stacked top to bottom with `gap` between them; sizes in CSS pixels at `zoom`. */
export function layoutPages(pages: PageSize[], zoom: number, gap = 12): Layout {
  const tops: number[] = [];
  const widths: number[] = [];
  const heights: number[] = [];
  let y = gap;
  for (const p of pages) {
    tops.push(y);
    widths.push(p.w * zoom);
    heights.push(p.h * zoom);
    y += p.h * zoom + gap;
  }
  return { tops, widths, heights, total: y };
}

/** The first and last page that touch the viewport widened by `margin` on both sides, or null. */
export function visibleRange(l: Layout, scrollTop: number, viewport: number, margin = 0): [number, number] | null {
  const from = scrollTop - margin;
  const to = scrollTop + viewport + margin;
  let first = -1;
  let last = -1;
  for (let i = 0; i < l.tops.length; i++) {
    const top = l.tops[i]!;
    const bottom = top + l.heights[i]!;
    if (bottom >= from && top <= to) {
      if (first < 0) first = i;
      last = i;
    }
  }
  return first < 0 ? null : [first, last];
}

/** The page whose middle is nearest the middle of the viewport. */
export function currentPage(l: Layout, scrollTop: number, viewport: number): number {
  const mid = scrollTop + viewport / 2;
  let best = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < l.tops.length; i++) {
    const d = Math.abs(l.tops[i]! + l.heights[i]! / 2 - mid);
    if (d < bestDistance) {
      bestDistance = d;
      best = i;
    }
  }
  return best;
}

/** Device pixels per point for a render: the zoom times the screen density, held under `maxPixels`. */
export function renderScale(zoom: number, dpr: number, page: PageSize, maxPixels = 16_000_000): number {
  const wanted = Math.max(0.1, zoom * dpr);
  const pixels = page.w * wanted * (page.h * wanted);
  return pixels > maxPixels ? wanted * Math.sqrt(maxPixels / pixels) : wanted;
}

type Box = [number, number, number, number];

/** The smallest block containing the point (x, y), in the same units as the boxes, or -1. */
export function hitBlock(boxes: readonly (Box | null)[], x: number, y: number, slop = 2): number {
  let best = -1;
  let bestArea = Infinity;
  boxes.forEach((b, i) => {
    if (!b) return;
    if (x >= b[0] - slop && x <= b[2] + slop && y >= b[1] - slop && y <= b[3] + slop) {
      const area = (b[2] - b[0]) * (b[3] - b[1]);
      if (area < bestArea) {
        best = i;
        bestArea = area;
      }
    }
  });
  return best;
}

/** The zoom at which a whole page fits the view, width and height (less `padding` around it). */
export function fitPageZoom(containerWidth: number, containerHeight: number, page: PageSize, padding = 12): number {
  if (!(page.w > 0 && page.h > 0) || !(containerWidth > 0) || !(containerHeight > 0)) return 1;
  return Math.max(0.05, Math.min((containerWidth - 2 * padding) / page.w, (containerHeight - 2 * padding) / page.h));
}

export type Handle = "nw" | "ne" | "sw" | "se" | "n" | "s" | "e" | "w";

/**
 * A box dragged by one of its handles by (dx, dy). The opposite corner or edge stays put, and the
 * box never gets smaller than `min` or leaves the page `bounds`. With `keepRatio`, a corner scales
 * the box without changing its proportions.
 */
export function resizeBox(box: Box, handle: Handle, dx: number, dy: number, min = 12, bounds?: PageSize, keepRatio = false): Box {
  let [x0, y0, x1, y1] = box;
  const left = handle.includes("w");
  const top = handle.startsWith("n");
  if (keepRatio && handle.length === 2) {
    const w = x1 - x0;
    const h = y1 - y0;
    if (w > 0 && h > 0) {
      // the drag projected on the box diagonal
      let k = 1 + ((left ? -dx : dx) * w + (top ? -dy : dy) * h) / (w * w + h * h);
      k = Math.max(k, min / Math.min(w, h));
      if (bounds) k = Math.min(k, (left ? x1 : bounds.w - x0) / w, (top ? y1 : bounds.h - y0) / h);
      if (left) x0 = x1 - w * k;
      else x1 = x0 + w * k;
      if (top) y0 = y1 - h * k;
      else y1 = y0 + h * k;
      return [x0, y0, x1, y1];
    }
  }
  if (left) x0 = Math.min(x0 + dx, x1 - min);
  if (handle.includes("e")) x1 = Math.max(x1 + dx, x0 + min);
  if (top) y0 = Math.min(y0 + dy, y1 - min);
  if (handle.startsWith("s")) y1 = Math.max(y1 + dy, y0 + min);
  if (bounds) {
    x0 = Math.max(0, x0);
    y0 = Math.max(0, y0);
    x1 = Math.min(bounds.w, x1);
    y1 = Math.min(bounds.h, y1);
  }
  return [x0, y0, x1, y1];
}

/** A box between two corners given in any order, kept inside the page. */
export function boxBetween(a: [number, number], b: [number, number], bounds: PageSize): Box {
  const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
  return [clamp(Math.min(a[0], b[0]), bounds.w), clamp(Math.min(a[1], b[1]), bounds.h), clamp(Math.max(a[0], b[0]), bounds.w), clamp(Math.max(a[1], b[1]), bounds.h)];
}

/** Where a new text box goes for a tap at (x, y): `width` wide, `height` tall, inside the page. */
export function newTextBox(x: number, y: number, page: PageSize, width = 160, height = 36, margin = 8): Box {
  const w = Math.min(width, page.w - 2 * margin);
  const left = Math.min(Math.max(margin, x), page.w - margin - w);
  const top = Math.min(Math.max(margin, y), page.h - margin - height);
  return [left, top, left + w, top + height];
}

/** How far a held arrow has gone, in points, `ms` after it began to repeat: slow at first (12 a
 *  second, for small moves), then faster up to 200 a second after two seconds. */
export function heldDistance(ms: number): number {
  const s = Math.max(0, ms) / 1000;
  const ramp = Math.min(s, 2);
  return 12 * ramp + 47 * ramp * ramp + 200 * Math.max(0, s - 2);
}

/** The longest single step of a held arrow: where drawing is slow, letting go must not overshoot. */
export const MAX_HELD_STEP = 30;

/** `step` along one axis, cut so that a held arrow stops at the page's edge. */
export function stepInside(step: number, from: number, to: number, size: number): number {
  return step < 0 ? -Math.min(-step, Math.max(0, from)) : Math.min(step, Math.max(0, size - to));
}

/** Pipeline independent worker queries without flooding the queue for huge documents. */
export async function readPageSizes(
  doc: { pageCount: number; pageSize(page: number): Promise<[number, number] | null> },
  current: () => boolean,
): Promise<PageSize[] | null> {
  const count = doc.pageCount;
  const sizes: PageSize[] = [];
  const batch = 32;
  for (let first = 0; first < count; first += batch) {
    const length = Math.min(batch, count - first);
    const results = await Promise.all(Array.from({ length }, (_, i) => doc.pageSize(first + i)));
    if (!current()) return null;
    for (const s of results) sizes.push(s ? { w: s[0], h: s[1] } : { w: 612, h: 792 });
  }
  return sizes;
}
