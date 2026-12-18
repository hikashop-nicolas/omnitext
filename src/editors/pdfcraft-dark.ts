import type { Box, PageObject } from "craftbridge/pdf";
import { SOFT } from "../dark-pages";

// Dark PDF pages: a hue-keeping lightness inversion of the drawn page, pictures left as they are.

/** Whether pages are to be shown dark (the "Dark document pages" setting, while the app is dark). */
export function darkPagesOn(): boolean {
  return typeof document !== "undefined" && document.documentElement.dataset.docCanvas === "dark";
}

const span = (lo: number, hi: number) => Uint8ClampedArray.from({ length: 256 }, (_, c) => Math.round(lo + (c * (hi - lo)) / 255));
const SOFT_RG = span(SOFT.lo[0], SOFT.hi);
const SOFT_B = span(SOFT.lo[2], SOFT.hi);

/** Recolours RGBA pixels in place like dark-pages (flip, soften) plus a luminance cap no filter can do.
 *  Pixels inside `keep` (pixel boxes) stay as drawn. */
export function darkenPixels(px: Uint8ClampedArray, width: number, height: number, keep: Box[] = []): void {
  const rects = keep
    .map(([x0, y0, x1, y1]) => [Math.max(0, Math.floor(x0)), Math.max(0, Math.floor(y0)), Math.min(width, Math.ceil(x1)), Math.min(height, Math.ceil(y1))] as const)
    .filter(([x0, y0, x1, y1]) => x1 > x0 && y1 > y0);
  const runs: number[] = [];
  const words = new Int32Array(px.buffer, px.byteOffset, width * height);
  let lastIn = 0x00ffffff; // a transparent white, never matched by an opaque pixel
  let lastOut = 0;
  for (let y = 0; y < height; y++) {
    // The parts of this row outside every kept box.
    runs.length = 0;
    const holes = rects.filter((r) => y >= r[1] && y < r[3]).sort((a, b) => a[0] - b[0]);
    let x = 0;
    for (const [x0, , x1] of holes) {
      if (x0 > x) runs.push(x, x0);
      x = Math.max(x, x1);
    }
    if (x < width) runs.push(x, width);
    for (let k = 0; k < runs.length; k += 2) {
      const end = y * width + runs[k + 1]!;
      for (let i = y * width + runs[k]!; i < end; i++) {
        const v = words[i]!;
        // Pages are mostly runs of one colour (the paper): reuse the last answer.
        if (v === lastIn) {
          words[i] = lastOut;
          continue;
        }
        const r = v & 255, g = (v >>> 8) & 255, b = (v >>> 16) & 255;
        const mx = r > g ? (r > b ? r : b) : g > b ? g : b;
        const mn = r < g ? (r < b ? r : b) : g < b ? g : b;
        const s = 255 - mx - mn;
        let r2 = r + s, g2 = g + s, b2 = b + s;
        // A bright mid-lightness colour (yellow) would stay bright under light text: cap its luminance.
        const lumIn = 77 * r + 150 * g + 29 * b;
        const lumOut = 77 * r2 + 150 * g2 + 29 * b2;
        const cap = 65280 - lumIn;
        if (lumOut > cap) {
          const k = cap / lumOut;
          r2 = Math.round(r2 * k);
          g2 = Math.round(g2 * k);
          b2 = Math.round(b2 * k);
        }
        lastOut = (v & 0xff000000) | (SOFT_B[b2]! << 16) | (SOFT_RG[g2]! << 8) | SOFT_RG[r2]!;
        words[i] = lastOut;
        lastIn = v;
      }
    }
  }
}

/** A page's picture boxes in a drawing at `scale` px per point whose top-left is page pixel (ox, oy).
 *  A picture covering most of the page is a scan, so it is darkened like the page. */
export function pictureBoxes(objects: PageObject[], page: { w: number; h: number }, scale: number, ox = 0, oy = 0): Box[] {
  const area = page.w * page.h;
  return objects
    .filter((o) => o.type === "image")
    .map(({ view: [a, b, c, d] }): Box => [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)])
    .filter(([x0, y0, x1, y1]) => (x1 - x0) * (y1 - y0) < area * 0.7)
    .map(([x0, y0, x1, y1]) => [x0 * scale - ox, y0 * scale - oy, x1 * scale - ox, y1 * scale - oy] as Box);
}
