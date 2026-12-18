import type { PdfCraftInstance } from "./pdfcraft.impl";
import type { Box } from "craftbridge/pdf";
import { keyLabel } from "./pdfcraft-keys";
import { t } from "../i18n";
import { el } from "./ui/dom";
import { currentPage, fitPageZoom, fitZoom, layoutPages, renderScale, visibleRange } from "./pdfcraft-layout";
import { MIN_ZOOM, MAX_ZOOM, GAP, icon } from "./pdfcraft-shared";
import { darkenPixels, darkPagesOn, pictureBoxes } from "./pdfcraft-dark";

// Page layout, zoom and drawing the visible pages.
export const renderMethods = {
  buildSlots(this: PdfCraftInstance): void {
    this.cancelEdit();
    this.selEl = null;
    this.content.replaceChildren();
    this.slots = this.sizes.map(() => {
      const box = el("div", "ot-pc-slot");
      this.content.appendChild(box);
      return { box, canvas: null, drawn: null };
    });
    this.placeMediaButtons();
    this.applyLayout();
  },

  applyLayout(this: PdfCraftInstance): void {
    this.layout = layoutPages(this.sizes, this.zoom, GAP);
    const widest = this.layout.widths.reduce((m, w) => Math.max(m, w), 0);
    // Pages sit in the middle of a content box at least as wide as the view, so a page wider than
    // the view scrolls from its left edge instead of being cut off.
    const width = Math.max(widest + 2 * GAP, this.scroller.clientWidth);
    this.content.style.width = `${width}px`;
    this.content.style.height = `${this.layout.total}px`;
    this.slots.forEach((slot, i) => {
      const s = slot.box.style;
      s.top = `${this.layout.tops[i]}px`;
      s.width = `${this.layout.widths[i]}px`;
      s.height = `${this.layout.heights[i]}px`;
      s.left = `${(width - this.layout.widths[i]!) / 2}px`;
    });
    this.updatePageLabel();
    this.renderSelection();
    this.paintAll();
    this.scheduleRender();
  },

  updatePageLabel(this: PdfCraftInstance): void {
    if (!this.sizes.length) return;
    const n = currentPage(this.layout, this.scroller.scrollTop, this.scroller.clientHeight) + 1;
    this.pill.hidden = false;
    this.pill.textContent = `${n} / ${this.sizes.length}`;
    this.pill.setAttribute("aria-label", t("pdfcraft.page", { n, total: this.sizes.length }));
  },

  fit(this: PdfCraftInstance, kind: "page" | "width", cap = Infinity): void {
    this.fitKind = kind;
    this.fitCap = cap;
    const w = this.scroller.clientWidth || 360;
    const h = this.scroller.clientHeight || 640;
    const page = this.sizes[kind === "page" ? this.currentIndex() : 0] ?? this.sizes[0] ?? { w: 612, h: 792 };
    this.setZoom(Math.min(cap, kind === "page" ? fitPageZoom(w, h, page) : fitZoom(w, this.sizes)), false);
    if (kind === "page") this.scroller.scrollTop = Math.max(0, (this.layout.tops[this.currentIndex()] ?? GAP) - GAP);
    const b = this.buttons.fit;
    if (b) {
      const next = kind === "page" ? "fitWidth" : "fit";
      b.innerHTML = icon(next);
      const label = t(kind === "page" ? "pdfcraft.fit" : "pdfcraft.fitPage");
      b.setAttribute("aria-label", label);
      b.title = `${label} (${keyLabel(kind === "page" ? "Mod+2" : "Mod+0", this.mac)})`;
    }
  },

  setZoom(this: PdfCraftInstance, next: number, keepCenter: boolean, anchor?: { cx: number; cy: number }): void {
    const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
    if (zoom === this.zoom && this.layout.tops.length) {
      this.applyLayout();
      return;
    }
    const before = this.zoom;
    // The document point under the anchor (default: the middle of the view) stays under it.
    const cx = anchor?.cx ?? this.scroller.clientWidth / 2;
    const cy = anchor?.cy ?? this.scroller.clientHeight / 2;
    const docY = (this.scroller.scrollTop + cy) / before;
    const docX = (this.scroller.scrollLeft + cx) / before;
    this.zoom = zoom;
    for (const slot of this.slots) {
      if (slot.drawn?.tile) {
        slot.canvas?.remove();
        slot.canvas = null;
        slot.drawn = null;
      }
    }
    this.zoomRange.value = String(Math.round(zoom * 100));
    this.zoomNum.value = String(Math.round(zoom * 100));
    this.cancelEdit();
    this.applyLayout();
    if (keepCenter || anchor) {
      this.scroller.scrollTop = docY * zoom - cy;
      this.scroller.scrollLeft = docX * zoom - cx;
    }
  },

  scheduleRender(this: PdfCraftInstance): void {
    if (this.raf || this.disposed) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.updatePageLabel();
      void this.pump();
    });
  },

  /** Draws the pages near the viewport that are missing or stale, one at a time, and frees far ones. */
  async pump(this: PdfCraftInstance): Promise<void> {
    if (this.rendering || !this.doc || this.disposed) return;
    this.rendering = true;
    try {
      for (;;) {
        const viewport = this.scroller.clientHeight;
        const range = visibleRange(this.layout, this.scroller.scrollTop, viewport, viewport);
        this.release(visibleRange(this.layout, this.scroller.scrollTop, viewport, viewport * 3));
        if (!range) return;
        const stale = (i: number) => {
          const d = this.slots[i]?.drawn;
          if (!d || d.zoom !== this.zoom || d.gen !== this.gen || !!d.dark !== darkPagesOn()) return true;
          if (!d.tile) return false;
          const need = this.visibleRegion(i, 0);
          return need[0] < d.tile[0] - 1 || need[1] < d.tile[1] - 1 || need[2] > d.tile[2] + 1 || need[3] > d.tile[3] + 1;
        };
        let target = -1;
        for (let i = range[0]; i <= range[1]; i++) {
          if (stale(i)) {
            target = i;
            break;
          }
        }
        if (target < 0) return;
        if (!(await this.draw(target))) return;
      }
    } finally {
      this.rendering = false;
    }
  },

  release(this: PdfCraftInstance, keep: [number, number] | null): void {
    this.slots.forEach((slot, i) => {
      if (slot.canvas && (!keep || i < keep[0] || i > keep[1])) {
        slot.canvas.width = 0;
        slot.canvas.remove();
        slot.canvas = null;
        slot.drawn = null;
      }
    });
  },

  /** The part of a page in view (CSS px from its top-left), widened by `margin` times the view's size. */
  visibleRegion(this: PdfCraftInstance, page: number, margin: number): Box {
    const slot = this.slots[page]!.box;
    const w = this.layout.widths[page] ?? 0;
    const h = this.layout.heights[page] ?? 0;
    const mx = this.scroller.clientWidth * margin;
    const my = this.scroller.clientHeight * margin;
    const x0 = this.scroller.scrollLeft - slot.offsetLeft - mx;
    const y0 = this.scroller.scrollTop - (this.layout.tops[page] ?? 0) - my;
    const x1 = x0 + this.scroller.clientWidth + 2 * mx;
    const y1 = y0 + this.scroller.clientHeight + 2 * my;
    return [Math.max(0, x0), Math.max(0, y0), Math.min(w, x1), Math.min(h, y1)];
  },

  async draw(this: PdfCraftInstance, page: number): Promise<boolean> {
    const doc = this.doc;
    const slot = this.slots[page];
    const size = this.sizes[page];
    if (!doc || !slot || !size) return false;
    const zoom = this.zoom;
    const gen = this.gen;
    try {
      const dpr = window.devicePixelRatio || 1;
      const wanted = Math.min(400, Math.max(0.1, zoom * dpr));
      // A page drawn whole is capped by a pixel budget; past that, draw only the part in view, sharp.
      const tiled = renderScale(zoom, dpr, size) < wanted - 1e-6;
      let tile: [number, number, number, number] | undefined;
      let area: Box | undefined;
      if (tiled) {
        area = this.visibleRegion(page, 0.5);
        const x = Math.floor(area[0] * dpr);
        const y = Math.floor(area[1] * dpr);
        const w = Math.max(1, Math.min(4096, Math.ceil((area[2] - area[0]) * dpr), Math.floor(size.w * wanted) - x));
        const h = Math.max(1, Math.min(4096, Math.ceil((area[3] - area[1]) * dpr), Math.floor(size.h * wanted) - y));
        tile = [x, y, w, h];
      }
      const scale = tiled ? wanted : renderScale(zoom, dpr, size);
      const dark = darkPagesOn();
      const [r, objects] = await Promise.all([doc.render(page, scale, tile), dark ? this.objects(page).catch(() => []) : []]);
      if (this.disposed || zoom !== this.zoom || gen !== this.gen || this.slots[page] !== slot) return true;
      const canvas = el("canvas");
      canvas.width = r.width;
      canvas.height = r.height;
      const c2d = canvas.getContext("2d");
      if (!c2d) return false;
      const px = new Uint8ClampedArray(r.rgba.buffer as ArrayBuffer);
      if (dark) {
        // The page's own scale: a whole page may be drawn a little smaller than asked, to fit the pixel budget.
        const k = tile ? scale : r.width / size.w;
        darkenPixels(px, r.width, r.height, pictureBoxes(objects, size, k, tile?.[0] ?? 0, tile?.[1] ?? 0));
        canvas.dataset.dark = "";
      }
      c2d.putImageData(new ImageData(px, r.width, r.height), 0, 0);
      let covered: Box | undefined;
      if (tile) {
        const [x, y] = tile;
        canvas.style.cssText = `position:absolute;left:${x / dpr}px;top:${y / dpr}px;width:${r.width / dpr}px;height:${r.height / dpr}px`;
        covered = [x / dpr, y / dpr, (x + r.width) / dpr, (y + r.height) / dpr];
      }
      slot.canvas?.remove();
      slot.box.prepend(canvas);
      slot.canvas = canvas;
      slot.drawn = { zoom, gen, dark, ...(covered ? { tile: covered } : {}) };
      this.paintOverlays(page);
      void this.extras(page).then(() => this.paintOverlays(page));
      return true;
    } catch (e) {
      if (!this.disposed) console.warn("pdfcraft: page", page + 1, "did not draw", e);
      // Do not retry this page until something changes, or a bad page would spin forever.
      slot.drawn = { zoom, gen, dark: darkPagesOn() };
      return true;
    }
  },
};

type RenderMethods = typeof renderMethods;
declare module "./pdfcraft.impl" {
  interface PdfCraftInstance extends RenderMethods {}
}
