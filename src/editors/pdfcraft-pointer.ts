import type { PdfCraftInstance } from "./pdfcraft.impl";
import { type AnnotationInfo, type Box, type FieldInfo, type LinkInfo, type PageObject } from "craftbridge/pdf";
import { formDialog } from "./ui/dialogs";
import { openExternal } from "../core/external";
import { t } from "../i18n";
import { hitBlock, newTextBox } from "./pdfcraft-layout";
import { MIN_ZOOM, MAX_ZOOM, GAP } from "./pdfcraft-shared";

// Pointer input on the pages: taps, drags, long presses, links and fields.
export const pointerMethods = {
  onWheel(this: PdfCraftInstance, e: WheelEvent): void {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    this.fitKind = null;
    const rect = this.scroller.getBoundingClientRect();
    this.setZoom(this.zoom * Math.exp(-e.deltaY / 200), true, { cx: e.clientX - rect.left, cy: e.clientY - rect.top });
  },

  pageAt(this: PdfCraftInstance, clientX: number, clientY: number): { page: number; x: number; y: number } | null {
    for (let i = 0; i < this.slots.length; i++) {
      const r = this.slots[i]!.box.getBoundingClientRect();
      if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
        return { page: i, x: (clientX - r.left) / this.zoom, y: (clientY - r.top) / this.zoom };
      }
    }
    return null;
  },

  onPointerDown(this: PdfCraftInstance, e: PointerEvent): void {
    if ((e.target as HTMLElement).closest(".ot-pc-sel, .ot-pc-edit, .ot-pc-edit-bar, .ot-pc-float")) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 1) this.tap = { x: e.clientX, y: e.clientY, time: Date.now(), moved: false };
    else this.tap = null;
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const rect = this.scroller.getBoundingClientRect();
      this.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: this.zoom, cx: (a.x + b.x) / 2 - rect.left, cy: (a.y + b.y) / 2 - rect.top };
      this.scroller.style.touchAction = "none";
      this.cancelRubber();
    } else if (this.fs) {
      // reading only: a finger scrolls, two fingers zoom
    } else if ((this.reading || this.viewOnly) && this.pointers.size === 1) {
      // view mode: a mouse drag selects text to copy; a finger scrolls, or held still selects
      const at = this.pageAt(e.clientX, e.clientY);
      if (at && e.pointerType === "mouse") {
        this.clearTextSelection();
        this.selDrag = { page: at.page, from: [at.x, at.y], busy: false, pending: null };
      } else if (at) {
        const tap = this.tap;
        this.pressTimer = window.setTimeout(() => {
          if (!tap || this.tap !== tap || tap.moved || this.pointers.size !== 1) return;
          this.clearTextSelection();
          this.touchSel = true;
          this.selDrag = { page: at.page, from: [at.x, at.y], busy: false, pending: null };
          navigator.vibrate?.(15);
        }, 450);
      }
    } else if (this.tool === "cover" && this.pointers.size === 1) {
      const at = this.pageAt(e.clientX, e.clientY);
      if (at) this.startRubber(at.page, [at.x, at.y]);
    } else if (this.tool === "textsel" && this.pointers.size === 1) {
      const at = this.pageAt(e.clientX, e.clientY);
      this.clearTextSelection();
      if (at) this.selDrag = { page: at.page, from: [at.x, at.y], busy: false, pending: null };
    } else if (this.tool === "place" && this.placing && this.pointers.size === 1) {
      const at = this.pageAt(e.clientX, e.clientY);
      if (!at) return;
      if (this.placing.kind === "ink") this.startStroke(at.page, [at.x, at.y]);
      else if (this.placing.kind !== "note" && this.placing.kind !== "typed" && this.placing.kind !== "mark") this.startRubber(at.page, [at.x, at.y]);
    }
  },

  onPointerMove(this: PdfCraftInstance, e: PointerEvent): void {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.tap && Math.hypot(e.clientX - this.tap.x, e.clientY - this.tap.y) > 8) this.tap.moved = true;
    if (this.rubber) {
      const r = this.slots[this.rubber.page]!.box.getBoundingClientRect();
      this.drawRubber([(e.clientX - r.left) / this.zoom, (e.clientY - r.top) / this.zoom]);
    }
    if (this.selDrag) {
      const r = this.slots[this.selDrag.page]!.box.getBoundingClientRect();
      void this.updateSelection([(e.clientX - r.left) / this.zoom, (e.clientY - r.top) / this.zoom]);
    }
    if (this.stroke) {
      const r = this.slots[this.stroke.page]!.box.getBoundingClientRect();
      this.extendStroke([(e.clientX - r.left) / this.zoom, (e.clientY - r.top) / this.zoom]);
    }
    if (this.pinch && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const ratio = (Math.hypot(a.x - b.x, a.y - b.y) || 1) / this.pinch.dist;
      // Scale the drawn pages while the fingers are down, and draw them again at the end.
      this.content.style.transformOrigin = `${this.scroller.scrollLeft + this.pinch.cx}px ${this.scroller.scrollTop + this.pinch.cy}px`;
      this.content.style.transform = `scale(${Math.min(MAX_ZOOM / this.pinch.zoom, Math.max(MIN_ZOOM / this.pinch.zoom, ratio))})`;
    }
  },

  onPointerUp(this: PdfCraftInstance, e: PointerEvent): void {
    const tap = this.tap;
    const rubber = this.rubber;
    const wasPinch = !!this.pinch;
    if (rubber) {
      const r = this.slots[rubber.page]!.box.getBoundingClientRect();
      void this.finishRubber([(e.clientX - r.left) / this.zoom, (e.clientY - r.top) / this.zoom]);
    }
    // in view mode a mouse click starts a text drag too: unmoved, it is a click
    const click = !!this.selDrag && !!tap && !tap.moved && (this.reading || this.viewOnly);
    const drag = click ? null : this.selDrag;
    this.selDrag = null;
    if (drag) {
      const r = this.slots[drag.page]!.box.getBoundingClientRect();
      void this.finishSelection(drag, [(e.clientX - r.left) / this.zoom, (e.clientY - r.top) / this.zoom]);
    }
    const stroked = !!this.stroke;
    if (stroked) void this.finishStroke();
    this.onPointerEnd(e);
    if (tap && !tap.moved && !rubber && !drag && !wasPinch && !stroked) {
      const held = Date.now() - tap.time;
      if (held < 500) void this.onTap(e.clientX, e.clientY);
      else void this.onLongPress(e.clientX, e.clientY);
    }
  },

  onPointerEnd(this: PdfCraftInstance, e: PointerEvent): void {
    this.pointers.delete(e.pointerId);
    this.tap = null;
    clearTimeout(this.pressTimer);
    this.touchSel = false;
    if (this.pinch && this.pointers.size < 2) {
      const pinch = this.pinch;
      this.pinch = null;
      const ratio = parseFloat(/scale\(([\d.]+)\)/.exec(this.content.style.transform)?.[1] ?? "1") || 1;
      this.content.style.transform = "";
      this.scroller.style.touchAction = "";
      this.fitKind = null;
      this.setZoom(pinch.zoom * ratio, true, { cx: pinch.cx, cy: pinch.cy });
    }
  },

  async objects(this: PdfCraftInstance, page: number): Promise<PageObject[]> {
    const cached = this.objectCache.get(page);
    if (cached) return cached;
    const list = this.doc ? await this.doc.objects(page) : [];
    this.objectCache.set(page, list);
    return list;
  },

  async onTap(this: PdfCraftInstance, clientX: number, clientY: number): Promise<void> {
    if (!this.doc || this.editing) return;
    const at = this.pageAt(clientX, clientY);
    if (!at) {
      this.select(null);
      return;
    }
    if (this.reading || this.viewOnly || this.fs) {
      await this.readingTap(at);
      return;
    }
    if (this.tool === "text") {
      this.startEdit(at.page, null, newTextBox(at.x, at.y, this.sizes[at.page]!));
      return;
    }
    if (this.tool === "place") {
      await this.placeAt(at.page, [at.x, at.y]);
      return;
    }
    if (this.tool === "textsel") {
      this.clearTextSelection();
      return;
    }
    if (this.tool !== "select") return;
    const objects = await this.objects(at.page);
    const extras = await this.extras(at.page);
    // the smallest thing under the finger wins; a mark beats the text it sits on when they are the same size
    const candidates: { view: Box; obj?: PageObject; ann?: AnnotationInfo; fld?: FieldInfo }[] = [
      ...extras.annotations.map((ann) => ({ view: ann.view, ann })),
      ...extras.fields.map((fld) => ({ view: fld.view, fld })),
      ...objects.map((obj) => ({ view: obj.view, obj })),
    ];
    const hit = hitBlock(candidates.map((c) => c.view), at.x, at.y);
    if (hit >= 0) {
      const c = candidates[hit]!;
      if (c.obj) this.select({ page: at.page, obj: c.obj });
      else if (c.fld) this.select(this.fieldSelection(at.page, c.fld));
      else if (c.ann) this.select({ page: at.page, ann: c.ann, obj: { kind: "added", index: -1, type: "image", text: null, view: c.ann.view, style: null } });
      return;
    }
    this.select(null);
    const link = hitBlock(extras.links.map((l) => l.view), at.x, at.y);
    if (link >= 0) this.followLink(extras.links[link]!);
  },

  /** View mode: a form field fills, a link opens, anything else clears the text selection. */
  async readingTap(this: PdfCraftInstance, at: { page: number; x: number; y: number }): Promise<void> {
    const media = this.mediaAt(at.page, at.x, at.y);
    if (media) {
      void this.playMedia(media);
      return;
    }
    const extras = await this.extras(at.page);
    const field = hitBlock(extras.fields.map((f) => f.view), at.x, at.y);
    if (field >= 0 && !this.fs) {
      this.clearTextSelection();
      await this.useField(at.page, extras.fields[field]!);
      return;
    }
    const link = hitBlock(extras.links.map((l) => l.view), at.x, at.y);
    if (link >= 0) {
      this.followLink(extras.links[link]!);
      return;
    }
    this.clearTextSelection();
  },

  /** A long press follows a link even where text sits under it, which a tap would select for editing. */
  async onLongPress(this: PdfCraftInstance, clientX: number, clientY: number): Promise<void> {
    if (!this.doc || this.tool !== "select") return;
    const at = this.pageAt(clientX, clientY);
    if (!at) return;
    if (this.reading || this.viewOnly) {
      // held still: the line under the finger, ready to copy (a tap already follows links)
      await this.finishSelection({ page: at.page, from: [0, at.y] }, [this.sizes[at.page]!.w, at.y]);
      return;
    }
    const extras = await this.extras(at.page);
    const link = hitBlock(extras.links.map((l) => l.view), at.x, at.y);
    if (link >= 0) this.followLink(extras.links[link]!);
  },

  followLink(this: PdfCraftInstance, link: LinkInfo): void {
    if (link.page !== undefined && this.layout.tops[link.page] !== undefined) {
      this.scroller.scrollTop = Math.max(0, this.layout.tops[link.page]! - GAP);
      return;
    }
    // only web and mail addresses leave the document; a script or file address in a PDF does not
    if (link.uri) openExternal(link.uri);
  },

  /** Fills a form field: a check box toggles, a radio button is chosen, a choice offers its options, text opens a box to type in. */
  async useField(this: PdfCraftInstance, page: number, field: FieldInfo): Promise<void> {
    if (!this.doc || this.viewOnly) return;
    const keep = this.fieldSelection(page, field);
    if (field.kind === "button") {
      await this.pressButton(page, field);
      return;
    }
    if (field.kind === "check") {
      await this.run(page, () => this.commit({ op: "setField", name: field.name, value: { check: !field.on } }), keep);
      await this.pressButton(page, field);
      return;
    }
    if (field.kind === "radio") {
      await this.run(page, () => this.commit({ op: "setField", name: field.name, value: { radio: field.export ?? null } }), keep);
      await this.pressButton(page, field);
      return;
    }
    if (field.kind === "choice" && field.options?.length) {
      const v = await formDialog(this.root, {
        title: field.name,
        ok: t("pdfcraft.ok"),
        cancel: t("pdfcraft.cancel"),
        fields: [{ key: "choice", label: field.name, kind: "select", value: field.value ?? undefined, options: field.options }],
      });
      if (v) await this.run(page, () => this.commit({ op: "setField", name: field.name, value: { choice: [String(v.choice)] } }), keep);
      return;
    }
    if (field.kind === "text" || field.kind === "choice") {
      this.startEdit(page, null, field.view, {
        value: field.value ?? "",
        info: field,
        save: async (text) => {
          await this.commit({ op: "setField", name: field.name, value: field.kind === "choice" ? { choice: [text] } : { text } });
        },
      });
    }
  },
};

type PointerMethods = typeof pointerMethods;
declare module "./pdfcraft.impl" {
  interface PdfCraftInstance extends PointerMethods {}
}
