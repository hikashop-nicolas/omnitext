import type { PdfCraftInstance } from "./pdfcraft.impl";
import { type FieldAction, type FieldActionInfo, type JsOutput, type JsRequest, type ScriptEvent, type FieldInfo } from "craftbridge/pdf";
import { formDialog, messageDialog } from "./ui/dialogs";
import { openExternal } from "../core/external";
import { t } from "../i18n";
import { GAP, message } from "./pdfcraft-shared";

// Form JavaScript: field scripts, buttons, and what a script asks the viewer to do.
export const formScriptMethods = {
  /** A field's own scripts: what it works out, checks, shows and filters as it is used. */
  async fieldScripts(this: PdfCraftInstance, page: number, field: FieldInfo): Promise<void> {
    if (!this.doc) return;
    const current = await this.doc.fieldScripts(field.name).catch(() => ({}) as Partial<Record<ScriptEvent, string>>);
    const events: [ScriptEvent, string][] = [["calculate", "scriptCalculate"], ["validate", "scriptValidate"], ["format", "scriptFormat"], ["keystroke", "scriptKeystroke"]];
    const v = await formDialog(this.root, {
      title: t("pdfcraft.fieldScripts"),
      ok: t("pdfcraft.ok"),
      cancel: t("pdfcraft.cancel"),
      note: t("pdfcraft.scriptsNote"),
      fields: events.map(([key, label]) => ({ key, label: t(`pdfcraft.${label}`), kind: "textarea" as const, value: current[key] ?? "" })),
    });
    if (!v) return;
    await this.run(page, async () => {
      for (const [key] of events) if (String(v[key]) !== (current[key] ?? "")) await this.commit({ op: "setFieldScript", name: field.name, event: key, script: String(v[key]) });
    }, this.fieldSelection(page, field));
    this.afterEdit("all");
  },

  /** Presses a button: runs the action it has for a click, then does what the script asked of the page. */
  async pressButton(this: PdfCraftInstance, page: number, field: FieldInfo): Promise<void> {
    await this.settleFonts();
    const doc = this.doc;
    if (!doc || this.viewOnly) return;
    const actions = await doc.fieldActions(field.name).catch(() => [] as FieldActionInfo[]);
    const action = actions.find((a) => a.trigger === "mouse_up");
    if (action?.kind === "other") return;
    // a button with no action of its own may be an XFA form's, whose behaviour sits in the form's template
    if (!action && field.kind !== "button") return;
    if (this.shared) {
      this.host.notifications.warn(t("pdfcraft.buttonsShared"));
      return;
    }
    const plain = action ? (({ trigger: _trigger, ...rest }) => rest)(action) : { kind: "click" as const };
    let out: JsOutput | null = null;
    await this.run(page, async () => {
      out = await doc.runAction(plain as FieldAction | { kind: "click" }, field.name);
    }, this.fieldSelection(page, field));
    this.afterEdit("all");
    if (out) await this.handleScriptOutput(out);
  },

  async flushScriptOutput(this: PdfCraftInstance): Promise<void> {
    try {
      const out = await this.doc?.takeJsOutput();
      if (out) await this.handleScriptOutput(out);
    } catch {
      // output is a courtesy; the edit itself has been reported
    }
  },

  /** Shows what scripts said and does what they asked of the page. */
  async handleScriptOutput(this: PdfCraftInstance, out: JsOutput): Promise<void> {
    for (const text of out.alerts.slice(0, 5)) await messageDialog(this.root, { title: t("pdfcraft.formMessage"), message: text, ok: t("pdfcraft.ok") });
    for (const error of out.errors.slice(0, 3)) this.host.notifications.warn(error);
    for (const request of out.requests.slice(0, 5)) await this.doRequest(request);
  },

  goToPage(this: PdfCraftInstance, page: number): void {
    if (page < 0 || page >= this.sizes.length) return;
    this.scroller.scrollTop = Math.max(0, (this.layout.tops[page] ?? GAP) - GAP);
  },

  async doRequest(this: PdfCraftInstance, r: JsRequest): Promise<void> {
    if (r.type === "goto") this.goToPage(r.page);
    else if (r.type === "named") {
      const here = this.currentIndex();
      const target: Record<string, number> = { NextPage: here + 1, PrevPage: here - 1, FirstPage: 0, LastPage: this.sizes.length - 1 };
      if (r.name in target) this.goToPage(target[r.name]!);
    } else if (r.type === "print") this.printDocument();
    else if (r.type === "url") {
      if (!/^(https?:|mailto:)/i.test(r.url)) return;
      if (await messageDialog(this.root, { title: t("pdfcraft.formMessage"), message: t("pdfcraft.openLinkAsk", { url: r.url }), ok: t("pdfcraft.openLink"), cancel: t("pdfcraft.cancel") })) openExternal(r.url);
    } else if (r.type === "submit") await this.submitForm(r.url);
  },

  /** Prints the document the way the app does (a frame in the browser, the printer service on Android). */
  printDocument(this: PdfCraftInstance): void {
    this.host.workspace.print?.();
  },

  /** Sends the form's values to a web address, after the person has seen where they go. */
  async submitForm(this: PdfCraftInstance, url: string): Promise<void> {
    const doc = this.doc;
    if (!doc || !/^https?:/i.test(url)) return;
    if (!(await messageDialog(this.root, { title: t("pdfcraft.formMessage"), message: t("pdfcraft.submitAsk", { url }), ok: t("pdfcraft.submit"), cancel: t("pdfcraft.cancel") }))) return;
    const body = new URLSearchParams();
    for (let p = 0; p < this.sizes.length; p++) for (const f of await doc.fields(p)) if (f.value != null && !body.has(f.name)) body.set(f.name, f.value);
    try {
      await fetch(url, { method: "POST", mode: "no-cors", body });
      this.host.notifications.info(t("pdfcraft.submitDone", { url }));
    } catch (e) {
      this.host.notifications.error(t("pdfcraft.editFailed", { message: message(e) }));
    }
  },
};

type FormScriptMethods = typeof formScriptMethods;
declare module "./pdfcraft.impl" {
  interface PdfCraftInstance extends FormScriptMethods {}
}
