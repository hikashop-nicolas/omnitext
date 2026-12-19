import type { PdfCraftInstance } from "./pdfcraft.impl";
import { type Box, type FieldInfo, type PageObject } from "craftbridge/pdf";
import { t } from "../i18n";
import { el } from "./ui/dom";
import { icon, plainLetters } from "./pdfcraft-shared";

// Editing a text block or a field value in place.
export const textEditMethods = {
  editSelection(this: PdfCraftInstance): void {
    const sel = this.sel;
    if (!sel || sel.obj.type !== "text" || this.editing) return;
    this.startEdit(sel.page, sel.obj, sel.obj.view);
  },

  /** Opens the text box over `box` for an existing text object, or for a new one (`obj` null). */
  startEdit(this: PdfCraftInstance, page: number, obj: PageObject | null, box: Box, field?: { value: string; info?: FieldInfo; save: (text: string) => Promise<void> }): void {
    const slot = this.slots[page]?.box;
    if (!slot) return;
    this.cancelEdit();
    this.selEl?.remove();
    this.floatEl?.remove();
    const z = this.zoom;
    const [x0, y0, x1, y1] = box;
    const area = el("textarea", "ot-pc-edit");
    area.value = plainLetters(field?.value ?? obj?.text ?? "");
    area.spellcheck = false;
    const minH = Math.max((y1 - y0) * z + 6, 32);
    area.style.left = `${x0 * z - 2}px`;
    area.style.top = `${y0 * z - 2}px`;
    area.style.width = `${Math.max((x1 - x0) * z + 8, 90)}px`;
    area.style.height = `${minH}px`;
    area.style.fontSize = `${Math.max(11, (obj?.style?.size ?? 12) * z)}px`;
    const bar = el("div", "ot-pc-edit-bar");
    const done = el("button", "btn icon");
    const cancel = el("button", "btn icon");
    done.type = cancel.type = "button";
    done.innerHTML = icon("check");
    cancel.innerHTML = icon("close");
    done.title = done.ariaLabel = t("pdfcraft.done");
    cancel.title = cancel.ariaLabel = t("pdfcraft.cancel");
    done.addEventListener("click", () => void this.finishEdit(true));
    cancel.addEventListener("click", () => void this.finishEdit(false));
    bar.append(done, cancel);
    const info = field?.info;
    // filling in a form in view mode: OK and Cancel only, the field itself is not edited there
    if (info && !this.reading && !this.viewOnly) {
      // the same buttons as the floating bar of a selected field, beside OK and Cancel
      const props = el("button", "btn icon");
      const remove = el("button", "btn icon");
      props.type = remove.type = "button";
      props.innerHTML = icon("sliders");
      remove.innerHTML = icon("delete");
      props.title = props.ariaLabel = t("pdfcraft.fieldProps");
      remove.title = remove.ariaLabel = t("pdfcraft.fieldDelete");
      props.addEventListener("click", () => {
        this.cancelEdit();
        void this.fieldProperties(page, info);
      });
      remove.addEventListener("click", () => {
        this.cancelEdit();
        this.select(null);
        void this.run(page, () => this.commit({ op: "deleteFieldWidget", name: info.name, widget: info.widget }));
      });
      bar.append(props, remove);
    }
    slot.append(area, bar);
    // Grow to show all the text, up to a limit; the buttons follow the box.
    const grow = (): void => {
      area.style.height = `${minH}px`;
      const grown = Math.min(Math.max(area.scrollHeight + 4, minH), 360);
      area.style.height = `${grown}px`;
      bar.style.left = `${x0 * z - 2}px`;
      bar.style.top = `${y0 * z - 2 + grown + 4}px`;
    };
    grow();
    // Typing is an unsaved change even before Done: Save and switching commit it (commitPending).
    area.addEventListener("input", () => {
      grow();
      this.onChange?.();
    });
    this.editing = { page, obj, box, area, bar, field };
    area.focus();
  },

  cancelEdit(this: PdfCraftInstance): void {
    if (!this.editing) return;
    this.editing.area.remove();
    this.editing.bar.remove();
    this.editing = null;
  },

  async finishEdit(this: PdfCraftInstance, commit: boolean): Promise<void> {
    const edit = this.editing;
    if (!edit || !this.doc) return;
    const text = edit.area.value;
    this.cancelEdit();
    if (!commit) {
      this.renderSelection();
      return;
    }
    if (edit.field) {
      const save = edit.field.save;
      const info = edit.field.info;
      if (text !== edit.field.value) await this.run(edit.page, () => save(text), info ? this.fieldSelection(edit.page, info) : null);
      else if (info) this.select(this.fieldSelection(edit.page, info));
      return;
    }
    if (edit.obj) {
      const obj = edit.obj;
      if (text === plainLetters(obj.text ?? "")) {
        this.renderSelection();
        return;
      }
      await this.run(edit.page, () => this.commit({ op: "setText", page: edit.page, target: { kind: obj.kind, index: obj.index }, text }), { page: edit.page, obj });
    } else if (text.trim()) {
      // new text takes the face last chosen in this document
      const font = this.fontDoc === this.doc ? this.fonts.lastFont : null;
      const style = font ? { font } : undefined;
      await this.run(edit.page, () => this.commit({ op: "addText", page: edit.page, view: edit.box, text, ...(style ? { style } : {}) }), null, (list) => [...list].reverse().find((o) => o.kind === "added" && o.type === "text"));
      this.setTool("select");
    }
  },
};

type TextEditMethods = typeof textEditMethods;
declare module "./pdfcraft.impl" {
  interface PdfCraftInstance extends TextEditMethods {}
}
