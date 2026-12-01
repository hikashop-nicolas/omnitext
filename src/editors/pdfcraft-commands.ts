import type { PdfCraftInstance } from "./pdfcraft.impl";
import { type FieldActionInfo, type AnnotationInfo, type Box, type CommentSpec, type FieldInfo, type FieldType } from "craftbridge/pdf";
import { keyLabel } from "./pdfcraft-keys";
import { askText, formDialog, signaturePad, type Field } from "./ui/dialogs";
import { pictureFromFile, PDF_PICTURES } from "../formats/picture-convert";
import { t } from "../i18n";
import { el } from "./ui/dom";
import { popupMenu, type MenuHandle } from "./ui/menu";
import { ACTION_CHOICES, actionChoice, actionDetails, actionFrom, message, type Placing } from "./pdfcraft-shared";

// The comment, form, sign and redact menus, and placing what they insert.
export const commandMethods = {
  closeMenu(this: PdfCraftInstance): void {
    this.menu?.close();
    this.menu = null;
  },

  /** Opens a menu of tools under the top bar. */
  openMenu(this: PdfCraftInstance, which: "comment" | "form" | "sign" | "redact" | "more", anchorEl?: HTMLElement): void {
    const open = this.menu?.el.dataset.which === which;
    this.closeMenu();
    if (open) return;
    type Item = { label: string; run: () => void; keys?: string } | "sep";
    const place = (group: Placing["group"], p: Omit<Placing, "group">) => () => this.startPlacing({ group, ...p });
    const items: Item[] =
      which === "comment"
        ? [
            { label: t("pdfcraft.note"), run: place("comment", { kind: "note" }), keys: "S" },
            { label: t("pdfcraft.textbox"), run: place("comment", { kind: "textbox" }), keys: "X" },
            { label: t("pdfcraft.rect"), run: place("comment", { kind: "rect" }) },
            { label: t("pdfcraft.oval"), run: place("comment", { kind: "oval" }) },
            { label: t("pdfcraft.line"), run: place("comment", { kind: "line" }) },
            { label: t("pdfcraft.arrow"), run: place("comment", { kind: "arrow" }) },
            { label: t("pdfcraft.pen"), run: place("comment", { kind: "ink", sticky: true }), keys: "D" },
            { label: t("pdfcraft.stamp"), run: () => void this.chooseStamp(), keys: "K" },
          ]
        : which === "form"
          ? ([["text", "fieldText"], ["multiline", "fieldMultiline"], ["date", "fieldDate"], ["check", "fieldCheck"], ["radio", "fieldRadio"], ["combo", "fieldCombo"], ["list", "fieldList"], ["button", "fieldButton"]] as const).map(
              ([type, key]) => ({ label: t(`pdfcraft.${key}`), run: place("form", { kind: "field", field: type, sticky: type === "radio" }), ...(type === "text" ? { keys: "F" } : {}) }),
            )
          : which === "sign"
            ? [
                { label: t("pdfcraft.signDraw"), run: () => void this.chooseDrawnSignature() },
                { label: t("pdfcraft.signType"), run: () => void this.chooseTypedSignature() },
                { label: t("pdfcraft.signPicture"), run: () => void this.choosePicture(false) },
                { label: t("pdfcraft.signCheck"), run: place("sign", { kind: "mark", mark: "check" }) },
                { label: t("pdfcraft.signCross"), run: place("sign", { kind: "mark", mark: "cross" }) },
                { label: t("pdfcraft.signTyped"), run: place("sign", { kind: "typewriter" }) },
                "sep",
                { label: t("pdfcraft.signFlatten"), run: () => void this.flattenMarks() },
                "sep",
                { label: t("pdfcraft.signCertificate"), run: () => void this.signWithCertificate() },
                { label: t("pdfcraft.signMakeId"), run: () => void this.makeDigitalId() },
              ]
            : which === "redact"
              ? [
                  { label: t("pdfcraft.redactArea"), run: place("redact", { kind: "redact", sticky: true }), keys: "Y" },
                  { label: t("pdfcraft.redactSearch"), run: () => void this.redactSearch() },
                  "sep",
                  { label: t("pdfcraft.redactApply", { n: this.redactCount }), run: () => void this.applyRedactions() },
                  { label: t("pdfcraft.redactClear"), run: () => void this.clearRedactions() },
                  "sep",
                  { label: t("pdfcraft.redactHidden"), run: () => void this.hiddenInfoDialog() },
                ]
              : this.barItems
                  .filter((it) => !it.sep && it.el.style.display === "none")
                  .map((it): Item => ({ label: it.label, run: it.run }));
    const anchor = anchorEl ?? this.buttons[which === "more" ? "moreTools" : which]!;
    const menu: MenuHandle = popupMenu(
      this.root,
      anchor,
      items.map((item) => (item === "sep" || !item.keys ? item : { ...item, keys: keyLabel(item.keys, this.mac) })),
      { className: "ot-pc-menu", onClose: () => {
        if (this.menu === menu) this.menu = null;
      } },
    );
    menu.el.dataset.which = which;
    this.menu = menu;
  },

  startPlacing(this: PdfCraftInstance, p: Placing): void {
    this.placing = p;
    this.setTool("place");
    this.placing = p;
    for (const group of ["comment", "form", "sign", "redact"] as const) this.buttons[group]?.classList.toggle("on", p.group === group);
    this.showBanner();
  },

  /** Says what the next drag does and offers a way out, for as long as a tool is waiting for the page. */
  showBanner(this: PdfCraftInstance): void {
    this.hideBanner();
    const bar = el("div", "ot-pc-banner");
    bar.setAttribute("role", "status");
    bar.appendChild(el("span", undefined, t("pdfcraft.placeHint")));
    const done = el("button", "btn", t("pdfcraft.done"));
    done.type = "button";
    done.addEventListener("click", () => this.setTool("select"));
    bar.appendChild(done);
    this.bannerEl = bar;
    this.root.querySelector(".ot-pc-body")?.appendChild(bar);
  },

  hideBanner(this: PdfCraftInstance): void {
    this.bannerEl?.remove();
    this.bannerEl = null;
  },

  endPlacing(this: PdfCraftInstance): void {
    if (this.placing?.sticky) return;
    this.setTool("select");
  },

  async chooseStamp(this: PdfCraftInstance): Promise<void> {
    if (!this.doc) return;
    try {
      this.stamps ??= await this.doc.stamps();
    } catch (e) {
      this.host.notifications.error(t("pdfcraft.editFailed", { message: message(e) }));
      return;
    }
    const stamps = this.stamps;
    const values = await formDialog(this.root, {
      title: t("pdfcraft.stampsTitle"),
      ok: t("pdfcraft.ok"),
      cancel: t("pdfcraft.cancel"),
      fields: [{ key: "stamp", label: t("pdfcraft.stamp"), kind: "select", value: stamps[0]?.name, options: [...stamps.map((x): [string, string] => [x.name, x.label.replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\B\w/g, (c) => c.toLowerCase())]), ["picture", t("pdfcraft.stampPicture")]] }],
    });
    if (!values) return;
    if (values.stamp === "picture") {
      await this.choosePicture(true);
      return;
    }
    const stamp = stamps.find((x) => x.name === values.stamp);
    if (stamp) this.startPlacing({ group: "comment", kind: "stamp", stamp });
  },

  /** Reads a picture file the person picks, for a stamp or a signature. */
  async choosePicture(this: PdfCraftInstance, stamp: boolean): Promise<void> {
    const values = await formDialog(this.root, {
      title: stamp ? t("pdfcraft.stampPicture") : t("pdfcraft.signPicture"),
      ok: t("pdfcraft.ok"),
      cancel: t("pdfcraft.cancel"),
      fields: [{ key: "file", label: t("pdfcraft.addImage"), kind: "file", accept: "image/*" }],
      validate: (v) => (v.file ? null : t("pdfcraft.addImage")),
    });
    const file = values?.file;
    if (!(file instanceof File)) return;
    try {
      const { name, bytes, mime } = await pictureFromFile(file, PDF_PICTURES);
      const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime })).catch(() => null);
      const ratio = bitmap ? bitmap.height / Math.max(1, bitmap.width) : 1;
      bitmap?.close();
      this.startPlacing({ group: stamp ? "comment" : "sign", kind: "picture", picture: { name, bytes, ratio, stamp } });
    } catch (e) {
      this.host.notifications.error(t("pdfcraft.editFailed", { message: message(e) }));
    }
  },

  async chooseDrawnSignature(this: PdfCraftInstance): Promise<void> {
    const drawn = await signaturePad(this.root, { title: t("pdfcraft.drawTitle"), hint: t("pdfcraft.drawHint"), ok: t("pdfcraft.ok"), cancel: t("pdfcraft.cancel"), clear: t("pdfcraft.clear") });
    if (drawn) this.startPlacing({ group: "sign", kind: "drawn", drawn });
  },

  async chooseTypedSignature(this: PdfCraftInstance): Promise<void> {
    const text = await askText(this.root, { title: t("pdfcraft.typedTitle"), label: t("pdfcraft.typedName"), ok: t("pdfcraft.ok"), cancel: t("pdfcraft.cancel") });
    if (text?.trim()) this.startPlacing({ group: "sign", kind: "typed", text: text.trim() });
  },

  /** What a tap puts at a point: a note, a mark, a typed signature, or a default-sized version of a box tool. */
  async placeAt(this: PdfCraftInstance, page: number, at: [number, number]): Promise<void> {
    const p = this.placing;
    if (!p) return;
    const size = this.sizes[page] ?? { w: 612, h: 792 };
    const around = (w: number, h: number): Box => {
      const x0 = Math.min(Math.max(0, at[0] - w / 2), Math.max(0, size.w - w));
      const y0 = Math.min(Math.max(0, at[1] - h / 2), Math.max(0, size.h - h));
      return [x0, y0, x0 + w, y0 + h];
    };
    const fixed: Partial<Record<Placing["kind"], [number, number]>> = { rect: [90, 60], oval: [90, 60], textbox: [160, 28], typewriter: [120, 20], mark: [16, 16], line: [80, 0], arrow: [80, 0] };
    if (p.kind === "note") return this.commitComment(page, { type: "note", at }, true);
    if (p.kind === "typed") return this.commitComment(page, { type: "typedSignature", at: [at[0], at[1]], text: p.text ?? "", height: 36 });
    if (p.kind === "stamp" && p.stamp) return this.placeBox(page, around(p.stamp.size[0], p.stamp.size[1]), at, at);
    if (p.kind === "picture" && p.picture) return this.placeBox(page, around(120, 120 * p.picture.ratio), at, at);
    if (p.kind === "drawn" && p.drawn) return this.placeBox(page, around(140, 140 * p.drawn.ratio), at, at);
    if (p.kind === "field") {
      const dims: Record<FieldType, [number, number]> = { text: [140, 22], multiline: [160, 60], date: [100, 22], check: [16, 16], radio: [16, 16], combo: [140, 22], list: [140, 70], button: [90, 28] };
      const [w, h] = dims[p.field ?? "text"];
      return this.placeBox(page, around(w, h), at, at);
    }
    const dim = fixed[p.kind];
    if (dim) {
      const [w, h] = dim;
      if (p.kind === "line" || p.kind === "arrow") return this.placeBox(page, around(w, 1), [at[0] - w / 2, at[1]], [at[0] + w / 2, at[1]]);
      return this.placeBox(page, around(w, h), at, at);
    }
    if (p.kind === "signbox") return this.placeBox(page, around(160, 56), at, at);
  },

  /** Puts what is being placed over a box the person dragged (or the default one a tap made). */
  async placeBox(this: PdfCraftInstance, page: number, area: Box, from: [number, number], to: [number, number]): Promise<void> {
    let box = area;
    const p = this.placing;
    if (!p || !this.doc) return;
    const w = box[2] - box[0];
    switch (p.kind) {
      case "rect":
      case "oval":
        return this.commitComment(page, { type: p.kind, box, color: [0.85, 0.1, 0.1], width: 2 });
      case "line":
      case "arrow":
        return this.commitComment(page, { type: p.kind, from, to, color: [0.85, 0.1, 0.1], width: 2 });
      case "textbox":
      case "typewriter": {
        const text = await askText(this.root, { title: t("pdfcraft.textbox"), label: t("pdfcraft.typeLabel"), multiline: true, ok: t("pdfcraft.ok"), cancel: t("pdfcraft.cancel") });
        if (!text?.trim()) return;
        const fontSize = Math.max(8, Math.min(48, Math.round((box[3] - box[1]) * 0.7)));
        // in the face last chosen in this document
        const font = this.fontDoc === this.doc ? this.fonts.lastFont : null;
        return this.commitComment(page, { type: p.kind, box, fontSize, contents: text, color: p.kind === "typewriter" ? [0, 0, 0] : [0.1, 0.1, 0.6], ...(font ? { font } : {}) });
      }
      case "redact":
        await this.run(page, () => this.commit({ op: "addRedaction", page, boxes: [box] }));
        return;
      case "mark":
        return this.commitComment(page, { type: "mark", box, mark: p.mark ?? "check", color: [0, 0, 0] });
      case "stamp":
        return this.commitComment(page, { type: "stamp", box, stamp: p.stamp?.name ?? "Approved" });
      case "typed": {
        const height = Math.max(16, Math.min(120, box[3] - box[1]));
        return this.commitComment(page, { type: "typedSignature", at: [box[0], (box[1] + box[3]) / 2], text: p.text ?? "", height });
      }
      case "drawn": {
        if (!p.drawn) return;
        const strokes = p.drawn.strokes.map((st) => st.map(([x, y]): [number, number] => [box[0] + x * w, box[1] + y * w]));
        return this.commitComment(page, { type: "signature", strokes, color: [0, 0, 0.45], width: 1.5 });
      }
      case "picture": {
        if (!p.picture) return;
        const { name, bytes } = p.picture;
        await this.run(page, () => this.commit({ op: "addPictureStamp", page, view: box, name, bytes }));
        this.endPlacing();
        return;
      }
      case "field": {
        const type = p.field ?? "text";
        // a check box and a radio button are square, whatever was dragged
        if (type === "check" || type === "radio") {
          const side = Math.max(12, Math.min(box[2] - box[0], box[3] - box[1]));
          box = [box[0], box[1], box[0] + side, box[1] + side];
        }
        const group = this.radioGroup;
        const spec =
          type === "combo" || type === "list"
            ? { type, options: ["Option 1", "Option 2", "Option 3"] }
            : type === "radio"
              ? { type, export: `Option ${(group?.count ?? 0) + 1}`, ...(group ? { group: group.name } : {}) }
              : { type };
        const before = new Set((await this.extras(page)).fields.map((f) => f.name));
        await this.run(page, () => this.commit({ op: "addField", page, view: box, spec }));
        const added = (await this.extras(page)).fields.filter((f) => !before.has(f.name));
        if (type === "radio") {
          // the first button names the group; the next ones join it
          if (group) group.count++;
          else if (added[0]) this.radioGroup = { name: added[0].name, count: 1 };
          return;
        }
        this.endPlacing();
        if (added[0]) this.select(this.fieldSelection(page, added[0]));
        return;
      }
      case "signbox":
        if (p.sign) await this.finishCertificateSign(page, box, p.sign);
        return;
      default:
        return;
    }
  },

  async commitComment(this: PdfCraftInstance, page: number, spec: CommentSpec, askContents = false): Promise<void> {
    let full = spec;
    if (askContents) {
      const text = await askText(this.root, { title: t("pdfcraft.note"), label: t("pdfcraft.noteLabel"), multiline: true, ok: t("pdfcraft.ok"), cancel: t("pdfcraft.cancel") });
      if (text === null) return;
      full = { ...spec, contents: text };
    }
    try {
      await this.run(page, () => this.commit({ op: "addAnnotation", page, spec: full }));
    } finally {
      this.endPlacing();
    }
  },

  async editComment(this: PdfCraftInstance, page: number, ann: AnnotationInfo): Promise<void> {
    const text = await askText(this.root, { title: t("pdfcraft.editComment"), label: t("pdfcraft.noteLabel"), value: ann.contents ?? "", multiline: true, ok: t("pdfcraft.ok"), cancel: t("pdfcraft.cancel") });
    if (text === null) return;
    await this.run(page, () => this.commit({ op: "setAnnotationContents", page, index: ann.index, text }));
  },

  // the pen: strokes are drawn as a line while the finger is down and added when it lifts
  startStroke(this: PdfCraftInstance, page: number, at: [number, number]): void {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "ot-pc-stroke");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "#d91a1a");
    path.setAttribute("stroke-width", String(2 * this.zoom));
    path.setAttribute("stroke-linecap", "round");
    svg.appendChild(path);
    this.slots[page]!.box.appendChild(svg);
    this.stroke = { page, pts: [at], el: svg };
    this.extendStroke(at);
  },

  extendStroke(this: PdfCraftInstance, at: [number, number]): void {
    const s = this.stroke;
    if (!s) return;
    const last = s.pts[s.pts.length - 1]!;
    if (s.pts.length > 1 && Math.hypot(at[0] - last[0], at[1] - last[1]) < 0.5) return;
    if (s.pts.length > 1 || at !== last) s.pts.push(at);
    s.el.firstElementChild!.setAttribute("points", s.pts.map(([x, y]) => `${x * this.zoom},${y * this.zoom}`).join(" "));
  },

  async finishStroke(this: PdfCraftInstance): Promise<void> {
    const s = this.stroke;
    this.stroke = null;
    s?.el.remove();
    if (!s || s.pts.length < 2 || !this.doc) return;
    await this.run(s.page, () => this.commit({ op: "addAnnotation", page: s.page, spec: { type: "ink", strokes: [s.pts], color: [0.85, 0.1, 0.1], width: 2 } }));
  },

  async flattenMarks(this: PdfCraftInstance): Promise<void> {
    if (!this.doc) return;
    try {
      await this.commit({ op: "flattenFillSign" });
    } catch (e) {
      this.host.notifications.error(t("pdfcraft.editFailed", { message: message(e) }));
      return;
    }
    await this.reloadPages(this.currentIndex());
  },

  /** Name, tooltip and choices of a form field, or its removal. */
  async fieldProperties(this: PdfCraftInstance, page: number, field: FieldInfo): Promise<void> {
    const choice = field.kind === "choice";
    const fields: Field[] = [
      { key: "name", label: t("pdfcraft.fieldName"), kind: "text", value: field.name },
      { key: "tooltip", label: t("pdfcraft.fieldTooltip"), kind: "text", value: "" },
      { key: "required", label: t("pdfcraft.fieldRequired"), kind: "check", value: false },
      { key: "readOnly", label: t("pdfcraft.fieldReadOnly"), kind: "check", value: false },
    ];
    if (choice) fields.push({ key: "options", label: t("pdfcraft.fieldOptions"), kind: "textarea", value: "" });
    if (field.kind === "button") fields.splice(1, 0, { key: "caption", label: t("pdfcraft.fieldCaption"), kind: "text", value: field.caption ?? "" });
    const actions = await this.doc?.fieldActions(field.name).catch(() => [] as FieldActionInfo[]) ?? [];
    const current = actions.find((a) => a.trigger === "mouse_up");
    const choiceOf = current ? actionChoice(current) : "none";
    fields.push({ key: "action", label: t("pdfcraft.actionWhen"), kind: "select", value: choiceOf, options: ACTION_CHOICES.filter(([k]) => k !== "keep" || choiceOf === "keep").map(([k, key]) => [k, t(`pdfcraft.${key}`)] as [string, string]) });
    fields.push({ key: "details", label: t("pdfcraft.actionDetails"), kind: "textarea", value: current ? actionDetails(current) : "" });
    const v = await formDialog(this.root, { title: t("pdfcraft.fieldProps"), ok: t("pdfcraft.ok"), cancel: t("pdfcraft.cancel"), fields });
    if (!v) return;
    const chosen = String(v.action) === "keep" ? current : actionFrom(String(v.action), String(v.details));
    const changed = JSON.stringify(chosen ?? null) !== JSON.stringify(current ?? null);
    const change: { name?: string; tooltip?: string; required?: boolean; readOnly?: boolean; options?: string[]; caption?: string; widget?: number } = { required: !!v.required, readOnly: !!v.readOnly };
    if (field.kind === "button" && String(v.caption) !== (field.caption ?? "")) Object.assign(change, { caption: String(v.caption), widget: field.widget });
    if (String(v.name) && v.name !== field.name) change.name = String(v.name);
    if (String(v.tooltip)) change.tooltip = String(v.tooltip);
    if (choice && String(v.options).trim()) change.options = String(v.options).split("\n").map((x) => x.trim()).filter(Boolean);
    const renamed = { ...field, name: change.name ?? field.name };
    await this.run(page, async () => {
      if (changed) {
        const list = actions.filter((a) => a.trigger !== "mouse_up");
        if (chosen) list.push({ ...chosen, trigger: "mouse_up" } as FieldActionInfo);
        await this.commit({ op: "setFieldActions", name: field.name, actions: list });
      }
      await this.commit({ op: "setFieldProps", name: field.name, change });
    }, this.fieldSelection(page, renamed));
  },
};

type CommandMethods = typeof commandMethods;
declare module "./pdfcraft.impl" {
  interface PdfCraftInstance extends CommandMethods {}
}
