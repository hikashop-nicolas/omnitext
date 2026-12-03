import type { PdfCraftInstance } from "./pdfcraft.impl";
import { type Box, type FieldInfo, type MarkupKind, type ObjectRef, type PageObject, type TextStyle } from "craftbridge/pdf";
import { pictureFromFile, PDF_PICTURES } from "../formats/picture-convert";
import { t } from "../i18n";
import { el } from "./ui/dom";
import { boxBetween, heldDistance, MAX_HELD_STEP, resizeBox, stepInside, type Handle } from "./pdfcraft-layout";
import { placeIcon, PLACE_MARGIN, PLACES, type IconName, icon, hex, rgb, message, type Selection, SIZES, bounds } from "./pdfcraft-shared";

// Selecting text and marking it up; selecting an object, its floating bar, moving and resizing it.
export const selectionMethods = {
  clearTextSelection(this: PdfCraftInstance): void {
    const had = this.textSel?.page;
    // the floating bar may belong to a selected object, not to the text selection
    if (this.textSel) {
      this.floatEl?.remove();
      this.floatEl = null;
    }
    this.textSel = null;
    this.selDrag = null;
    if (had !== undefined) this.paintOverlays(had);
  },

  async updateSelection(this: PdfCraftInstance, to: [number, number]): Promise<void> {
    const drag = this.selDrag;
    if (!drag || !this.doc) return;
    if (drag.busy) {
      drag.pending = to;
      return;
    }
    drag.busy = true;
    try {
      const res = await this.doc.selectText(drag.page, drag.from, to);
      this.textSel = { page: drag.page, text: res.text, rects: res.rects };
      this.paintOverlays(drag.page);
    } catch {
      // a point outside the text: keep what was selected
    }
    drag.busy = false;
    const next = drag.pending;
    drag.pending = null;
    if (next && this.selDrag === drag) void this.updateSelection(next);
  },

  async finishSelection(this: PdfCraftInstance, drag: { page: number; from: [number, number] }, to: [number, number]): Promise<void> {
    if (!this.doc) return;
    try {
      const res = await this.doc.selectText(drag.page, drag.from, to);
      this.textSel = res.text.trim() ? { page: drag.page, text: res.text, rects: res.rects } : null;
    } catch {
      this.textSel = null;
    }
    this.paintOverlays(drag.page);
    this.renderTextFloat();
  },

  /** The tools for the selected text: mark it up, copy it, or link it. */
  renderTextFloat(this: PdfCraftInstance): void {
    this.floatEl?.remove();
    this.floatEl = null;
    const sel = this.textSel;
    const slot = sel && this.slots[sel.page];
    if (!sel || !slot || !sel.rects.length) return;
    const bar = el("div", "ot-pc-float");
    const row = el("div", "ot-pc-row"); // the bar is a column of rows
    bar.appendChild(row);
    const add = (glyph: IconName, label: string, cb: () => void) => {
      const b = el("button", "btn icon");
      b.type = "button";
      b.innerHTML = icon(glyph);
      b.title = label;
      b.setAttribute("aria-label", label);
      b.addEventListener("click", cb);
      row.appendChild(b);
    };
    if (this.reading || this.viewOnly) {
      add("copy", t("pdfcraft.copy"), () => void this.copyText(sel.text));
      add("close", t("pdfcraft.cancel"), () => this.clearTextSelection());
      slot.box.appendChild(bar);
      this.floatEl = bar;
      this.placeFloat(bar, sel.page, bounds(sel.rects));
      return;
    }
    const mark = (kind: MarkupKind) => () => void this.markSelection(kind);
    add("highlight", t("pdfcraft.highlight"), mark("highlight"));
    add("underline", t("pdfcraft.underline"), mark("underline"));
    add("strike", t("pdfcraft.strikeout"), mark("strikeout"));
    add("redact", t("pdfcraft.redactMarkText"), () => void this.redactSelection());
    add("copy", t("pdfcraft.copy"), () => void navigator.clipboard?.writeText(sel.text).catch(() => {}));
    add("link", t("pdfcraft.addLink"), () => this.askLink(bar));
    add("close", t("pdfcraft.cancel"), () => this.clearTextSelection());
    slot.box.appendChild(bar);
    this.floatEl = bar;
    this.placeFloat(bar, sel.page, bounds(sel.rects));
  },

  async copyText(this: PdfCraftInstance, text: string): Promise<void> {
    let failure: unknown = null;
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      failure = e;
      // the clipboard API can be refused (permissions, older WebViews): the old copy command still works there
      const area = el("textarea");
      area.value = text;
      area.style.cssText = "position:fixed; top:0; left:0; opacity:0;";
      this.root.appendChild(area);
      area.select();
      if (document.execCommand("copy")) failure = null;
      area.remove();
    }
    if (failure) {
      this.host.notifications.error(t("pdfcraft.copyFailed", { message: message(failure) }));
      return;
    }
    this.clearTextSelection();
    this.host.notifications.info(t("pdfcraft.copied"));
  },

  async markSelection(this: PdfCraftInstance, kind: MarkupKind): Promise<void> {
    const sel = this.textSel;
    if (!sel || !this.doc) return;
    this.clearTextSelection();
    await this.run(sel.page, () => this.commit({ op: "markup", page: sel.page, kind, rects: sel.rects }));
  },

  /** Swaps the selection's tools for a box to type the link's address in. */
  askLink(this: PdfCraftInstance, bar: HTMLElement): void {
    const sel = this.textSel;
    if (!sel) return;
    bar.replaceChildren();
    const row = el("form", "ot-pc-link-entry");
    const input = el("input");
    input.type = "text";
    input.placeholder = "https://";
    input.setAttribute("aria-label", t("pdfcraft.addLink"));
    const ok = el("button", "btn icon");
    ok.type = "submit";
    ok.innerHTML = icon("check");
    ok.title = ok.ariaLabel = t("pdfcraft.done");
    const no = el("button", "btn icon");
    no.type = "button";
    no.innerHTML = icon("close");
    no.title = no.ariaLabel = t("pdfcraft.cancel");
    no.addEventListener("click", () => this.renderTextFloat());
    row.addEventListener("submit", (e) => {
      e.preventDefault();
      const target = input.value.trim();
      if (target) void this.linkSelection(target);
    });
    row.append(input, ok, no);
    bar.appendChild(row);
    this.placeFloat(bar, sel.page, bounds(sel.rects));
    input.focus();
  },

  async linkSelection(this: PdfCraftInstance, target: string): Promise<void> {
    const sel = this.textSel;
    if (!sel || !this.doc) return;
    this.clearTextSelection();
    await this.run(sel.page, () => this.commit({ op: "addLink", page: sel.page, view: bounds(sel.rects), target }));
  },

  select(this: PdfCraftInstance, sel: Selection | null): void {
    this.sel = this.reading || this.viewOnly ? null : sel;
    this.renderSelection();
  },

  /** Draws the box and handles of the selected object over its page. */
  renderSelection(this: PdfCraftInstance): void {
    this.selEl?.remove();
    this.selEl = null;
    this.floatEl?.remove();
    this.floatEl = null;
    const sel = this.sel;
    const slot = sel && this.slots[sel.page];
    if (!sel || !slot) return;
    const z = this.zoom;
    const [x0, y0, x1, y1] = sel.obj.view;
    const box = el("div", sel.ann ? "ot-pc-sel ann" : "ot-pc-sel");
    box.style.cssText += `left:${x0 * z}px;top:${y0 * z}px;width:${(x1 - x0) * z}px;height:${(y1 - y0) * z}px`;
    if (sel.ann) {
      slot.box.appendChild(box);
      this.selEl = box;
      this.buildFloat(sel, slot.box);
      return;
    }
    const isText = sel.obj.type === "text";
    // existing text only rewraps to a new width; images keep their proportions from the corners
    // and stretch from the sides; everything else resizes from its corners
    const corners: [Handle, string][] = [["nw", "0 0"], ["ne", "100% 0"], ["sw", "0 100%"], ["se", "100% 100%"]];
    const sides: [Handle, string][] = [["n", "50% 0"], ["s", "50% 100%"], ["w", "0 50%"], ["e", "100% 50%"]];
    const handles = sel.obj.kind === "text" ? [sides[3]!] : sel.obj.type === "image" ? [...corners, ...sides] : corners;
    for (const [handle, pos] of handles) {
      const h = el("div", "ot-pc-handle");
      const [px, py] = pos.split(" ") as [string, string];
      h.style.left = px;
      h.style.top = py;
      h.addEventListener("pointerdown", (ev) => this.dragHandle(ev, handle, sel, box));
      box.appendChild(h);
    }
    box.addEventListener("pointerdown", (ev) => {
      if ((ev.target as HTMLElement).classList.contains("ot-pc-handle")) return;
      this.dragMove(ev, sel, box, isText);
    });
    slot.box.appendChild(box);
    this.selEl = box;
    this.buildFloat(sel, slot.box);
  },

  /** The tools for the selected object, floating next to it so the top bar stays short. */
  buildFloat(this: PdfCraftInstance, sel: Selection, slot: HTMLElement): void {
    const bar = el("div", "ot-pc-float");
    const main = el("div", "ot-pc-row");
    const extra = el("div", "ot-pc-row");
    extra.hidden = !this.floatMore;
    bar.append(main, extra);
    // what folds away behind the "more" button when the bar does not fit on one line
    const folds: HTMLElement[] = [];
    let folding = false;
    const style = sel.obj.style;
    const add = (glyph: IconName, label: string, onClick: () => void, on = false): HTMLButtonElement => {
      const b = el("button", `btn icon${on ? " on" : ""}`);
      b.type = "button";
      b.innerHTML = icon(glyph);
      b.title = label;
      b.setAttribute("aria-label", label);
      b.addEventListener("click", onClick);
      main.appendChild(b);
      if (folding) folds.push(b);
      return b;
    };
    const swatch = (glyph: IconName, label: string, value: string, apply: (hexColor: string) => void): void => {
      const b = add(glyph, label, () => {});
      const input = el("input");
      input.type = "color";
      input.value = value;
      input.setAttribute("aria-label", label);
      const stripe = el("span", "ot-pc-stripe");
      stripe.style.background = value;
      input.addEventListener("input", () => (stripe.style.background = input.value));
      input.addEventListener("change", () => apply(input.value));
      b.append(input, stripe);
    };
    if (sel.field) {
      const field = sel.field;
      if (field.kind === "button") add("play", t("pdfcraft.press"), () => void this.useField(sel.page, field));
      if (field.kind === "text" || field.kind === "choice") add("edit", t("pdfcraft.editText"), () => void this.useField(sel.page, field));
      if (field.kind === "text" || field.kind === "choice") add("code", t("pdfcraft.fieldScripts"), () => void this.fieldScripts(sel.page, field));
      if (field.kind === "check" || field.kind === "radio") add("check", t("pdfcraft.choose"), () => void this.useField(sel.page, field), !!field.on);
      if (field.kind === "radio") {
        add("plus", t("pdfcraft.radioAdd"), () => {
          const count = (this.extraCache.get(sel.page)?.fields ?? []).filter((f) => f.name === field.name).length;
          this.startPlacing({ group: "form", kind: "field", field: "radio", sticky: true });
          this.radioGroup = { name: field.name, count };
        });
      }
      add("sliders", t("pdfcraft.fieldProps"), () => void this.fieldProperties(sel.page, field));
    } else if (sel.ann) {
      const ann = sel.ann;
      if (ann.subtype === "Text" || ann.subtype === "FreeText" || ann.contents) add("edit", t("pdfcraft.editComment"), () => void this.editComment(sel.page, ann));
      // a text box draws in a chosen face, or in its own standard one
      if (ann.subtype === "FreeText") {
        main.append(
          this.fonts.create({
            current: ann.font ?? "helvetica",
            pageFonts: [],
            bold: false,
            italic: false,
            standard: ["Helvetica"],
            apply: (c) => void this.run(sel.page, () => this.commit({ op: "setAnnotationFont", page: sel.page, index: ann.index, ...("font" in c ? { font: c.font } : {}) }), sel),
          }),
        );
      }
    } else if (sel.obj.type === "text" && style) {
      add("edit", t("pdfcraft.editText"), () => this.editSelection());
      // a page font of existing text names its standard family the way the engine does
      const own = style.font && !/^(Helvetica|Times|Courier)/i.test(style.font) ? style.font : null;
      const pageFonts: { resource: string; face: string }[] = [];
      const family = this.fonts.create({
        current: own ?? style.family,
        pageFonts,
        bold: style.bold,
        italic: style.italic,
        apply: (choice) => void this.styleSelection(choice),
      });
      if (sel.obj.kind === "text" && this.doc) {
        void this.doc.textFonts(sel.page).then((list) => {
          if (this.sel !== sel) return;
          pageFonts.push(...list.filter((f) => !f.choice));
          this.fonts.refresh();
        }).catch(() => undefined);
      }
      const size = el("select");
      size.setAttribute("aria-label", t("pdfcraft.size"));
      size.title = t("pdfcraft.size");
      const now = Math.round(style.size);
      for (const n of [...new Set([...SIZES, now])].sort((a, b) => a - b)) size.add(new Option(String(n), String(n), false, n === now));
      size.addEventListener("change", () => void this.styleSelection({ size: Number(size.value) }));
      main.append(family, size);
      add("bold", t("pdfcraft.bold"), () => void this.toggle("bold"), style.bold);
      add("italic", t("pdfcraft.italic"), () => void this.toggle("italic"), style.italic);
      swatch("textColor", t("pdfcraft.color"), hex(style.color), (v) => void this.styleSelection({ color: rgb(v) }));
      folding = true;
      add("alignLeft", t("pdfcraft.alignLeft"), () => void this.styleSelection({ align: "left" }), style.align === "left" || style.align === null);
      add("alignCenter", t("pdfcraft.alignCenter"), () => void this.styleSelection({ align: "center" }), style.align === "center");
      add("alignRight", t("pdfcraft.alignRight"), () => void this.styleSelection({ align: "right" }), style.align === "right");
      add("alignJustify", t("pdfcraft.alignJustify"), () => void this.styleSelection({ align: "justify" }), style.align === "justify");
    } else if (sel.obj.type === "image" && !sel.ann) {
      add("rotateLeft", t("pdfcraft.rotateLeft"), () => void this.turnPicture(sel, -1));
      add("rotate", t("pdfcraft.rotateRight"), () => void this.turnPicture(sel, 1));
    }
    // annotations do not move with the arrow keys either
    if (!sel.ann) {
      const at = add("move", t("pdfcraft.position"), () => {
        this.floatPos = !this.floatPos;
        pos.hidden = !this.floatPos;
        at.classList.toggle("on", this.floatPos);
        this.placeFloat(bar, sel.page, sel.obj.view);
      }, this.floatPos);
    }
    add("delete", t("pdfcraft.deleteObject"), () => void this.deleteSelection());
    const pos = el("div", "ot-pc-row ot-pc-pos");
    pos.hidden = !this.floatPos;
    if (!sel.ann) {
      const places = el("div");
      PLACES.forEach((name, i) => {
        const b = el("button", "btn icon");
        b.type = "button";
        b.innerHTML = placeIcon(i % 3, Math.floor(i / 3));
        b.title = t(`pdfcraft.place${name}`);
        b.setAttribute("aria-label", b.title);
        b.addEventListener("click", () => void this.placeSelection(i % 3, Math.floor(i / 3)));
        places.appendChild(b);
      });
      const arrows = el("div");
      const steps: Record<number, [IconName, string, number, number]> = {
        1: ["chevUp", "nudgeUp", 0, -1], 3: ["chevLeft", "nudgeLeft", -1, 0], 5: ["chevRight", "nudgeRight", 1, 0], 7: ["chevDown", "nudgeDown", 0, 1],
      };
      for (let i = 0; i < 9; i++) {
        const step = steps[i];
        if (!step) {
          arrows.appendChild(el("span"));
          continue;
        }
        const [glyph, key, dx, dy] = step;
        const b = el("button", "btn icon");
        b.type = "button";
        b.innerHTML = icon(glyph);
        b.title = t(`pdfcraft.${key}`);
        b.setAttribute("aria-label", b.title);
        b.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          this.holdMove(dx, dy);
        });
        // Enter or Space: one step (a pointer already moved on pointerdown)
        b.addEventListener("click", (e) => {
          if (e.detail === 0) void this.stepSelection(dx, dy);
        });
        b.addEventListener("contextmenu", (e) => e.preventDefault());
        arrows.appendChild(b);
      }
      pos.append(places, arrows);
      bar.appendChild(pos);
    }
    slot.appendChild(bar);
    this.floatEl = bar;
    if (folds.length && bar.offsetWidth > this.scroller.clientWidth - 12) {
      folding = false;
      extra.hidden = !this.floatMore;
      extra.append(...folds);
      const more = add("more", t("pdfcraft.more"), () => {
        this.floatMore = !this.floatMore;
        extra.hidden = !this.floatMore;
        more.classList.toggle("on", this.floatMore);
        this.placeFloat(bar, sel.page, sel.obj.view);
      }, this.floatMore);
    } else extra.remove();
    this.placeFloat(bar, sel.page, sel.obj.view);
  },

  /** Puts a floating bar above `box` on its page, or below when there is no room above; kept inside the page. */
  placeFloat(this: PdfCraftInstance, bar: HTMLElement, page: number, box: Box): void {
    const z = this.zoom;
    const w = bar.offsetWidth;
    const h = bar.offsetHeight;
    const pageW = this.layout.widths[page] ?? 0;
    let left = Math.min(Math.max(0, box[0] * z), Math.max(0, pageW - w));
    // and always inside what is on screen, whatever the page's own width
    const slotLeft = bar.parentElement?.getBoundingClientRect().left ?? 0;
    const view = this.scroller.getBoundingClientRect();
    left = Math.max(view.left + 4 - slotLeft, Math.min(left, view.right - 4 - w - slotLeft));
    bar.style.left = `${left}px`;
    const above = box[1] * z - h - 10;
    bar.style.top = `${above >= 0 ? above : box[3] * z + 10}px`;
  },

  dragMove(this: PdfCraftInstance, ev: PointerEvent, sel: Selection, box: HTMLElement, isText: boolean): void {
    ev.preventDefault();
    ev.stopPropagation();
    const start = { x: ev.clientX, y: ev.clientY };
    let moved = false;
    box.setPointerCapture(ev.pointerId);
    const move = (e: PointerEvent) => {
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (Math.hypot(dx, dy) > 4) moved = true;
      if (moved) box.style.transform = `translate(${dx}px, ${dy}px)`;
    };
    const up = (e: PointerEvent) => {
      box.removeEventListener("pointermove", move);
      box.removeEventListener("pointerup", up);
      box.removeEventListener("pointercancel", up);
      box.style.transform = "";
      const dx = (e.clientX - start.x) / this.zoom;
      const dy = (e.clientY - start.y) / this.zoom;
      if (moved && (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5)) void this.commitMove(sel, dx, dy);
      else if (isText) this.editSelection(); // a tap on the selected text edits it
      else if (sel.field) void this.useField(sel.page, sel.field); // and a tap on the selected field fills it
    };
    box.addEventListener("pointermove", move);
    box.addEventListener("pointerup", up);
    box.addEventListener("pointercancel", up);
  },

  dragHandle(this: PdfCraftInstance, ev: PointerEvent, handle: Handle, sel: Selection, box: HTMLElement): void {
    ev.preventDefault();
    ev.stopPropagation();
    const target = ev.currentTarget as HTMLElement;
    const start = { x: ev.clientX, y: ev.clientY };
    const page = this.sizes[sel.page]!;
    let next: Box = sel.obj.view;
    target.setPointerCapture(ev.pointerId);
    const move = (e: PointerEvent) => {
      const keepRatio = sel.obj.type === "image" && !e.shiftKey;
      next = resizeBox(sel.obj.view, handle, (e.clientX - start.x) / this.zoom, (e.clientY - start.y) / this.zoom, 12, page, keepRatio);
      box.style.left = `${next[0] * this.zoom}px`;
      box.style.top = `${next[1] * this.zoom}px`;
      box.style.width = `${(next[2] - next[0]) * this.zoom}px`;
      box.style.height = `${(next[3] - next[1]) * this.zoom}px`;
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      if (next !== sel.obj.view) void this.commitResize(sel, next);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  },

  ref(this: PdfCraftInstance, sel: Selection): ObjectRef {
    return { kind: sel.obj.kind, index: sel.obj.index };
  },

  /** A form field as something that can be selected, drawn like any other object. */
  fieldSelection(this: PdfCraftInstance, page: number, field: FieldInfo): Selection {
    return { page, field, obj: { kind: "added", index: -1, type: "image", text: null, view: field.view, style: null } };
  },

  /** Moves the selected object so it sits in a corner, on a side or in the middle of its page. */
  async placeSelection(this: PdfCraftInstance, col: number, row: number): Promise<void> {
    const sel = this.sel;
    if (!sel || sel.ann) return;
    const [x0, y0, x1, y1] = sel.obj.view;
    const page = this.sizes[sel.page] ?? { w: 612, h: 792 };
    const at = (start: number, end: number, size: number, where: number): number => {
      const free = size - (end - start);
      const margin = Math.max(0, Math.min(PLACE_MARGIN, free / 2));
      return (where === 0 ? margin : where === 1 ? free / 2 : free - margin) - start;
    };
    const dx = at(x0, x1, page.w, col);
    const dy = at(y0, y1, page.h, row);
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return;
    await this.commitMove(sel, dx, dy);
  },

  /** One point in a direction, on the current selection; skipped while the previous step runs. */
  async stepSelection(this: PdfCraftInstance, dx: number, dy: number): Promise<void> {
    const sel = this.sel;
    if (!sel || sel.ann || this.stepBusy) return;
    this.stepBusy = true;
    try {
      await this.commitMove(sel, dx, dy);
    } finally {
      this.stepBusy = false;
    }
  },

  /** A held arrow: one point now, then faster and faster until the pointer lifts or the page ends. */
  holdMove(this: PdfCraftInstance, dx: number, dy: number): void {
    void this.stepSelection(dx, dy);
    let since = 0;
    let done = 0;
    const again = (): void => {
      timer = window.setTimeout(again, 50);
      since ||= performance.now();
      // Each step is drawn before the next one: the time that took counts in the next step's length.
      if (this.stepBusy || !this.sel) return;
      const due = heldDistance(performance.now() - since);
      const step = Math.min(Math.floor(due - done), MAX_HELD_STEP);
      if (step < 1) return;
      done = due - Math.min(due - done - step, 1);
      const [x0, y0, x1, y1] = this.sel.obj.view;
      const page = this.sizes[this.sel.page] ?? { w: 612, h: 792 };
      const mx = stepInside(dx * step, x0, x1, page.w);
      const my = stepInside(dy * step, y0, y1, page.h);
      if (mx || my) void this.stepSelection(mx, my);
    };
    let timer = window.setTimeout(again, 400);
    const stop = (): void => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("blur", stop);
    };
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("blur", stop);
  },

  async commitMove(this: PdfCraftInstance, sel: Selection, dx: number, dy: number): Promise<void> {
    if (!this.doc) return;
    if (sel.field) {
      const [x0, y0, x1, y1] = sel.obj.view;
      const page = this.sizes[sel.page] ?? { w: 612, h: 792 };
      const mx = Math.min(Math.max(dx, -x0), page.w - x1);
      const my = Math.min(Math.max(dy, -y0), page.h - y1);
      await this.commitField(sel, [x0 + mx, y0 + my, x1 + mx, y1 + my]);
      return;
    }
    await this.run(sel.page, () => this.commit({ op: "moveObjects", page: sel.page, targets: [this.ref(sel)], dx, dy }), sel);
  },

  async commitField(this: PdfCraftInstance, sel: Selection, box: Box): Promise<void> {
    const field = sel.field;
    if (!field) return;
    await this.run(sel.page, () => this.commit({ op: "setFieldProps", name: field.name, change: { box, widget: field.widget } }), sel);
  },

  async commitResize(this: PdfCraftInstance, sel: Selection, box: Box): Promise<void> {
    if (!this.doc) return;
    if (sel.field) {
      await this.commitField(sel, box);
      return;
    }
    await this.run(sel.page, () => this.commit({ op: "resizeObject", page: sel.page, target: this.ref(sel), view: box }), sel);
  },

  /**
   * Runs an edit on a page, then draws it again and keeps the object selected when it can still be
   * found where it was (existing paragraphs are grouped again after an edit, so their index can move).
   */
  async run(this: PdfCraftInstance, page: number, edit: () => Promise<void>, keep: Selection | null = null, pick?: (list: PageObject[]) => PageObject | undefined): Promise<void> {
    try {
      await edit();
    } catch (e) {
      this.host.notifications.error(t("pdfcraft.editFailed", { message: message(e) }));
      this.renderSelection();
      return;
    }
    this.afterEdit([page]);
    if (!keep && !pick) return;
    if (keep?.field) {
      const name = keep.field.name;
      const widget = keep.field.widget;
      const now = (await this.extras(page)).fields.find((f) => f.name === name && f.widget === widget);
      this.select(now ? this.fieldSelection(page, now) : null);
      return;
    }
    const list = await this.objects(page);
    const found = pick ? pick(list) : list.find((o) => o.kind === keep!.obj.kind && o.index === keep!.obj.index && o.type === keep!.obj.type);
    this.select(found ? { page, obj: found } : null);
  },

  async styleSelection(this: PdfCraftInstance, style: TextStyle): Promise<void> {
    const sel = this.sel;
    if (!sel || !this.doc || sel.obj.type !== "text") return;
    await this.run(sel.page, () => this.commit({ op: "setText", page: sel.page, target: this.ref(sel), style }), sel);
  },

  async toggle(this: PdfCraftInstance, which: "bold" | "italic"): Promise<void> {
    const style = this.sel?.obj.style;
    if (style) await this.styleSelection({ [which]: !style[which] });
  },

  async turnPicture(this: PdfCraftInstance, sel: Selection, quarterTurns: number): Promise<void> {
    await this.run(sel.page, () => this.commit({ op: "rotateObject", page: sel.page, target: this.ref(sel), quarterTurns }), sel);
  },

  async deleteSelection(this: PdfCraftInstance): Promise<void> {
    const sel = this.sel;
    if (!sel || !this.doc) return;
    this.select(null);
    const ann = sel.ann;
    const field = sel.field;
    if (field) await this.run(sel.page, () => this.commit({ op: "deleteFieldWidget", name: field.name, widget: field.widget }));
    else if (ann) await this.run(sel.page, () => this.commit({ op: "deleteAnnotation", page: sel.page, index: ann.index }));
    else await this.run(sel.page, () => this.commit({ op: "deleteObject", page: sel.page, target: this.ref(sel) }));
  },

  startRubber(this: PdfCraftInstance, page: number, from: [number, number]): void {
    const rubber = el("div", "ot-pc-rubber");
    this.slots[page]!.box.appendChild(rubber);
    this.rubber = { page, from, el: rubber };
    this.drawRubber(from);
  },

  drawRubber(this: PdfCraftInstance, to: [number, number]): void {
    if (!this.rubber) return;
    const [x0, y0, x1, y1] = boxBetween(this.rubber.from, to, this.sizes[this.rubber.page]!);
    const s = this.rubber.el.style;
    s.left = `${x0 * this.zoom}px`;
    s.top = `${y0 * this.zoom}px`;
    s.width = `${(x1 - x0) * this.zoom}px`;
    s.height = `${(y1 - y0) * this.zoom}px`;
  },

  cancelRubber(this: PdfCraftInstance): void {
    this.rubber?.el.remove();
    this.rubber = null;
  },

  async finishRubber(this: PdfCraftInstance, to: [number, number]): Promise<void> {
    const rubber = this.rubber;
    this.cancelRubber();
    if (!rubber || !this.doc) return;
    const box = boxBetween(rubber.from, to, this.sizes[rubber.page]!);
    if (this.tool === "place") {
      const small = box[2] - box[0] < 6 && box[3] - box[1] < 6;
      if (small) await this.placeAt(rubber.page, rubber.from);
      else await this.placeBox(rubber.page, box, rubber.from, to);
      return;
    }
    if (box[2] - box[0] < 4 || box[3] - box[1] < 4) return;
    await this.run(rubber.page, () => this.commit({ op: "cover", page: rubber.page, view: box }));
    this.setTool("select");
  },

  async pickedImage(this: PdfCraftInstance): Promise<void> {
    const file = this.fileInput.files?.[0];
    this.fileInput.value = "";
    if (!file || !this.doc) return;
    const page = this.currentIndex();
    let pic: { name: string; bytes: Uint8Array };
    try {
      pic = await pictureFromFile(file, PDF_PICTURES);
    } catch (e) {
      this.host.notifications.error(t("pdfcraft.editFailed", { message: message(e) }));
      return;
    }
    // the new picture is the last added item: select it so it can be moved and sized straight away
    await this.run(page, () => this.commit({ op: "addImage", page, name: pic.name, bytes: pic.bytes }), null, (list) => [...list].reverse().find((o) => o.kind === "added" && o.type === "image"));
    this.setTool("select");
  },
};

type SelectionMethods = typeof selectionMethods;
declare module "./pdfcraft.impl" {
  interface PdfCraftInstance extends SelectionMethods {}
}
