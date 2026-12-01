import type { PdfCraftInstance } from "./pdfcraft.impl";
import { openPdf, type Box, type EditCall } from "craftbridge/pdf";
import PdfWorker from "craftbridge/pdf/worker?worker";
import { hiddenDialog, type MarkFont } from "./pdfcraft-docs";
import { askText, formDialog, listDialog, messageDialog, type Field } from "./ui/dialogs";
import { saveFile } from "../core/save-file";
import { t } from "../i18n";
import { pdfFonts, message, type Placing, EDIT_BUTTONS } from "./pdfcraft-shared";

// Whole-document dialogs: redaction, page marks, bookmarks, attachments, protection, layers, signing.
export const dialogMethods = {
  /** Runs an edit that changes the whole document and shows the result. */
  async wholeDoc(this: PdfCraftInstance, edit: () => Promise<void>): Promise<boolean> {
    try {
      await edit();
    } catch (e) {
      this.host.notifications.error(t("pdfcraft.editFailed", { message: message(e) }));
      return false;
    }
    await this.reloadPages(this.currentIndex());
    return true;
  },

  async redactSelection(this: PdfCraftInstance): Promise<void> {
    const sel = this.textSel;
    if (!sel || !this.doc) return;
    this.clearTextSelection();
    await this.run(sel.page, () => this.commit({ op: "addRedaction", page: sel.page, boxes: sel.rects }));
    await this.countRedactions();
  },

  async countRedactions(this: PdfCraftInstance): Promise<number> {
    this.redactCount = (await this.doc?.redactionCount().catch(() => 0)) ?? 0;
    return this.redactCount;
  },

  /** Marks every match of a search for redaction. */
  async redactSearch(this: PdfCraftInstance): Promise<void> {
    const doc = this.doc;
    if (!doc) return;
    const query = await askText(this.root, { title: t("pdfcraft.redactSearch"), label: t("pdfcraft.redactSearchLabel"), ok: t("pdfcraft.ok"), cancel: t("pdfcraft.cancel") });
    if (!query?.trim()) return;
    const found = await doc.find(query, { limit: 1000 });
    if (!found.length) {
      this.host.notifications.info(t("pdfcraft.redactSearchNone"));
      return;
    }
    const byPage = new Map<number, Box[]>();
    for (const m of found) byPage.set(m.page, [...(byPage.get(m.page) ?? []), ...m.rects]);
    try {
      for (const [page, boxes] of byPage) await this.commit({ op: "addRedaction", page, boxes });
    } catch (e) {
      this.host.notifications.error(t("pdfcraft.editFailed", { message: message(e) }));
    }
    this.afterEdit("all");
    this.host.notifications.info(t("pdfcraft.redactSearchDone", { n: found.length }));
    await this.countRedactions();
  },

  async applyRedactions(this: PdfCraftInstance): Promise<void> {
    const n = await this.countRedactions();
    if (!n) {
      this.host.notifications.info(t("pdfcraft.redactNone"));
      return;
    }
    if (!(await messageDialog(this.root, { title: t("pdfcraft.redactApply", { n }), message: t("pdfcraft.redactConfirm", { n }), ok: t("pdfcraft.ok"), cancel: t("pdfcraft.cancel") }))) return;
    await this.wholeDoc(() => this.commit({ op: "applyRedactions" }));
    await this.countRedactions();
  },

  async clearRedactions(this: PdfCraftInstance): Promise<void> {
    if (!(await this.countRedactions())) {
      this.host.notifications.info(t("pdfcraft.redactNone"));
      return;
    }
    await this.wholeDoc(() => this.commit({ op: "clearRedactions" }));
    await this.countRedactions();
  },

  async hiddenInfoDialog(this: PdfCraftInstance): Promise<void> {
    if (!this.doc) return;
    const call = await hiddenDialog(this.root, await this.doc.hiddenInfo());
    if (call) await this.wholeDoc(() => this.commit(call));
  },

  /** A watermark, header and footer or background: ask, then put it on the pages. */
  /** A font picker for a mark's text, starting on the face last chosen. */
  markFont(this: PdfCraftInstance, standard?: string[]): MarkFont {
    let chosen = (this.fontDoc === this.doc ? this.fonts.lastFont : null) ?? "helvetica";
    const select = this.fonts.create({
      current: chosen,
      pageFonts: [],
      bold: false,
      italic: false,
      standard,
      apply: (c) => {
        chosen = "font" in c ? c.font : "family" in c ? c.family : chosen;
      },
    });
    return { select, value: () => chosen };
  },

  async pageMark(this: PdfCraftInstance, dialog: (root: HTMLElement, page: number) => Promise<EditCall | null>): Promise<void> {
    if (!this.doc) return;
    const call = await dialog(this.root, this.currentIndex());
    if (call) await this.wholeDoc(() => this.commit(call));
  },

  async bookmarksDialog(this: PdfCraftInstance): Promise<void> {
    const doc = this.doc;
    if (!doc) return;
    const act = async (call: EditCall): Promise<void> => {
      try {
        await this.commit(call);
        this.afterEdit("all");
      } catch (e) {
        this.host.notifications.error(t("pdfcraft.editFailed", { message: message(e) }));
      }
    };
    await listDialog(this.root, {
      title: t("pdfcraft.bmTitle"),
      close: t("pdfcraft.close"),
      empty: t("pdfcraft.bmNone"),
      load: async () => {
        const list = await doc.bookmarks();
        const siblings = (path: number[]): number => list.filter((b) => b.path.length === path.length && b.path.slice(0, -1).join() === path.slice(0, -1).join()).length;
        return list.map((b) => {
          const last = b.path[b.path.length - 1]!;
          const parent = b.path.slice(0, -1);
          return {
            label: b.title || "-",
            detail: b.page != null ? String(b.page + 1) : undefined,
            depth: b.path.length - 1,
            actions: [
              ...(b.page != null ? [{ label: t("pdfcraft.bmGo"), run: () => this.goToPage(b.page!) }] : []),
              {
                label: t("pdfcraft.bmRename"),
                run: async () => {
                  const title = await askText(this.root, { title: t("pdfcraft.bmRename"), label: t("pdfcraft.bmName"), value: b.title, ok: t("pdfcraft.ok"), cancel: t("pdfcraft.cancel") });
                  if (title?.trim()) await act({ op: "renameBookmark", path: b.path, title: title.trim() });
                },
              },
              ...(last > 0 ? [{ label: t("pdfcraft.bmUp"), run: () => act({ op: "moveBookmark", from: b.path, toParent: parent, index: last - 1 }) }] : []),
              ...(last < siblings(b.path) - 1 ? [{ label: t("pdfcraft.bmDown"), run: () => act({ op: "moveBookmark", from: b.path, toParent: parent, index: last + 1 }) }] : []),
              { label: t("pdfcraft.bmDelete"), run: () => act({ op: "deleteBookmark", path: b.path }) },
            ],
          };
        });
      },
      extra: [
        {
          label: t("pdfcraft.bmAdd"),
          run: async () => {
            const page = this.currentIndex();
            const title = await askText(this.root, { title: t("pdfcraft.bmAdd"), label: t("pdfcraft.bmName"), value: `${t("pdfcraft.pageWord", { n: page + 1 })}`, ok: t("pdfcraft.ok"), cancel: t("pdfcraft.cancel") });
            if (!title?.trim()) return;
            const top = (await doc.bookmarks()).filter((b) => b.path.length === 1).length;
            await act({ op: "addBookmark", parent: [], index: top, title: title.trim(), page });
          },
        },
      ],
    });
  },

  async attachmentsDialog(this: PdfCraftInstance): Promise<void> {
    const doc = this.doc;
    if (!doc) return;
    const sizeText = (n: number | null): string => (n == null ? "" : n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);
    await listDialog(this.root, {
      title: t("pdfcraft.atTitle"),
      close: t("pdfcraft.close"),
      empty: t("pdfcraft.atNone"),
      load: async () =>
        (await doc.attachments()).map((a) => ({
          label: a.name,
          detail: [sizeText(a.size), a.where === "page" ? t("pdfcraft.atOnPage", { page: (a.page ?? 0) + 1 }) : ""].filter(Boolean).join(", "),
          actions: [
            {
              label: t("pdfcraft.atSave"),
              run: async () => {
                try {
                  await saveFile(await doc.attachmentBytes(a.index), a.name, "application/octet-stream");
                } catch (e) {
                  this.host.notifications.error(t("pdfcraft.editFailed", { message: message(e) }));
                }
              },
            },
            ...(a.key !== undefined
              ? [
                  {
                    label: t("pdfcraft.bmDelete"),
                    run: async () => {
                      try {
                        await this.commit({ op: "deleteAttachment", key: a.key! });
                        this.edited = true;
                      } catch (e) {
                        this.host.notifications.error(t("pdfcraft.editFailed", { message: message(e) }));
                      }
                    },
                  },
                ]
              : []),
          ],
        })),
      extra: [
        {
          label: t("pdfcraft.atAdd"),
          run: async () => {
            const v = await formDialog(this.root, {
              title: t("pdfcraft.atAdd"),
              ok: t("pdfcraft.ok"),
              cancel: t("pdfcraft.cancel"),
              fields: [
                { key: "file", label: t("pdfcraft.atFile"), kind: "file" },
                { key: "description", label: t("pdfcraft.atDesc"), kind: "text", value: "" },
              ],
              validate: (x) => (x.file ? null : t("pdfcraft.signNeedFile")),
            });
            const file = v?.file;
            if (!v || !(file instanceof File)) return;
            try {
              await this.commit({ op: "addAttachment", name: file.name, bytes: new Uint8Array(await file.arrayBuffer()), description: String(v.description) || undefined });
              this.edited = true;
            } catch (e) {
              this.host.notifications.error(t("pdfcraft.editFailed", { message: message(e) }));
            }
          },
        },
      ],
    });
  },

  async protectDialog(this: PdfCraftInstance): Promise<void> {
    if (!this.doc) return;
    if (this.shared) {
      this.host.notifications.warn(t("pdfcraft.protectBlocked"));
      return;
    }
    const v = await formDialog(this.root, {
      title: t("pdfcraft.protectTitle"),
      ok: t("pdfcraft.ok"),
      cancel: t("pdfcraft.cancel"),
      note: t("pdfcraft.protectNote"),
      fields: [
        { key: "open", label: t("pdfcraft.openPassword"), kind: "password" },
        { key: "owner", label: t("pdfcraft.ownerPassword"), kind: "password" },
        { key: "printing", label: t("pdfcraft.printing"), kind: "select", value: "high", options: [["high", t("pdfcraft.printHigh")], ["low", t("pdfcraft.printLow")], ["none", t("pdfcraft.printNone")]] },
        { key: "changes", label: t("pdfcraft.changes"), kind: "select", value: "none", options: [["none", t("pdfcraft.changesNone")], ["pages", t("pdfcraft.changesPages")], ["fill", t("pdfcraft.changesFill")], ["comment", t("pdfcraft.changesComment")], ["any", t("pdfcraft.changesAny")]] },
        { key: "copy", label: t("pdfcraft.allowCopy"), kind: "check", value: false },
      ],
      validate: (x) => (String(x.open) || String(x.owner) ? null : t("pdfcraft.needPassword")),
    });
    if (!v) return;
    try {
      await this.commit({
        op: "protect",
        spec: { open: String(v.open) || undefined, owner: String(v.owner) || undefined, printing: v.printing as "none" | "low" | "high", changes: v.changes as "none" | "pages" | "fill" | "comment" | "any", copy: !!v.copy },
      });
    } catch (e) {
      this.host.notifications.error(t("pdfcraft.editFailed", { message: message(e) }));
      return;
    }
    this.fullSave = true;
    this.edited = true;
    this.onChange?.();
    this.host.notifications.info(t("pdfcraft.protectDone"));
  },

  async layersDialog(this: PdfCraftInstance): Promise<void> {
    if (!this.doc) return;
    const layers = await this.doc.layers();
    if (!layers.length) {
      this.host.notifications.info(t("pdfcraft.layersNone"));
      return;
    }
    const v = await formDialog(this.root, {
      title: t("pdfcraft.layers"),
      ok: t("pdfcraft.ok"),
      cancel: t("pdfcraft.cancel"),
      fields: layers.map((l): Field => ({ key: String(l.index), label: l.name || `#${l.index + 1}`, kind: "check", value: l.visible })),
    });
    if (!v) return;
    await this.settleFonts();
    let changed = false;
    for (const l of layers) changed = (await this.doc.setLayerVisible(l.index, !!v[String(l.index)])) || changed;
    if (changed) this.redrawAll();
  },

  /** Draws every page again without changing the document (a layer was shown or hidden). */
  redrawAll(this: PdfCraftInstance): void {
    this.gen++;
    for (const slot of this.slots) slot.drawn = null;
    this.scheduleRender();
  },

  async signaturesDialog(this: PdfCraftInstance): Promise<void> {
    if (!this.doc) return;
    const sigs = await this.doc.signatures();
    const lines = sigs.map((x) => (x.signed ? `${t("pdfcraft.signedBy", { name: x.signer ?? x.field })}: ${x.summary}` : `${x.field}: ${t("pdfcraft.unsigned")}`));
    await formDialog(this.root, { title: t("pdfcraft.signaturesTitle"), ok: t("pdfcraft.ok"), cancel: t("pdfcraft.cancel"), fields: [], note: lines.length ? lines.join("\n") : t("pdfcraft.signaturesNone") });
  },

  async signWithCertificate(this: PdfCraftInstance): Promise<void> {
    if (!this.doc) return;
    const v = await formDialog(this.root, {
      title: t("pdfcraft.certTitle"),
      ok: t("pdfcraft.ok"),
      cancel: t("pdfcraft.cancel"),
      fields: [
        { key: "file", label: t("pdfcraft.certFile"), kind: "file", accept: ".p12,.pfx,application/x-pkcs12" },
        { key: "password", label: t("pdfcraft.certPassword"), kind: "password" },
        { key: "reason", label: t("pdfcraft.reason"), kind: "text" },
        { key: "location", label: t("pdfcraft.location"), kind: "text" },
        { key: "visible", label: t("pdfcraft.signVisible"), kind: "check", value: true },
        { key: "certify", label: t("pdfcraft.signCertify"), kind: "check", value: false },
      ],
      validate: (x) => (x.file ? null : t("pdfcraft.signNeedFile")),
    });
    const file = v?.file;
    if (!v || !(file instanceof File)) return;
    const sign = { p12: new Uint8Array(await file.arrayBuffer()), password: String(v.password), reason: String(v.reason), location: String(v.location), certify: !!v.certify };
    if (v.visible) {
      this.startPlacing({ group: "sign", kind: "signbox", sign });
      return;
    }
    await this.finishCertificateSign(0, null, sign);
  },

  /** Signs, then opens the signed file as the document: it is final, so nothing can be edited after. */
  async finishCertificateSign(this: PdfCraftInstance, page: number, box: Box | null, sign: NonNullable<Placing["sign"]>): Promise<void> {
    const doc = this.doc;
    if (!doc) return;
    this.setTool("select");
    try {
      const signed = await doc.signWithCertificate(sign.p12, sign.password, { page, ...(box ? { box } : {}), reason: sign.reason || undefined, location: sign.location || undefined, ...(sign.certify ? { certify: 2 as const } : {}) });
      this.doc?.close();
      this.original = signed;
      this.doc = await openPdf(signed, { password: this.password, worker: new PdfWorker(), fonts: await pdfFonts() });
      this.edited = false;
      this.fullSave = false;
      this.viewOnly = true;
      for (const k of EDIT_BUTTONS) if (this.buttons[k]) this.buttons[k]!.disabled = true;
      this.setReading(true);
      await this.reloadPages(page);
      await this.refreshHistory();
      this.onChange?.();
      this.host.notifications.info(t("pdfcraft.signDone"));
    } catch (e) {
      this.host.notifications.error(t("pdfcraft.signFailed", { message: message(e) }));
    }
  },

  async makeDigitalId(this: PdfCraftInstance): Promise<void> {
    if (!this.doc) return;
    const v = await formDialog(this.root, {
      title: t("pdfcraft.idTitle"),
      ok: t("pdfcraft.ok"),
      cancel: t("pdfcraft.cancel"),
      note: t("pdfcraft.idNote"),
      fields: [
        { key: "name", label: t("pdfcraft.idName"), kind: "text" },
        { key: "org", label: t("pdfcraft.idOrg"), kind: "text" },
        { key: "email", label: t("pdfcraft.idEmail"), kind: "text" },
        { key: "password", label: t("pdfcraft.idPassword"), kind: "password" },
        { key: "years", label: t("pdfcraft.idYears"), kind: "number", value: 5, min: 1, max: 30 },
      ],
      validate: (x) => (String(x.name).trim() && String(x.password) ? null : t("pdfcraft.idNeed")),
    });
    if (!v) return;
    try {
      const bytes = await this.doc.createDigitalId(String(v.name).trim(), String(v.org).trim(), String(v.email).trim(), String(v.password), Number(v.years) || 5);
      await saveFile(bytes, `${String(v.name).trim().replace(/[^\w.-]+/g, "-") || "digital-id"}.p12`, "application/x-pkcs12");
    } catch (e) {
      this.host.notifications.error(t("pdfcraft.signFailed", { message: message(e) }));
    }
  },

  /** Appends every page of the chosen PDF after the last page, then shows the first new one. */
  async pickedPdf(this: PdfCraftInstance): Promise<void> {
    const file = this.pdfInput.files?.[0];
    this.pdfInput.value = "";
    if (!file || !this.doc) return;
    const first = this.sizes.length;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      await this.commit({ op: "insertPagesFrom", name: file.name, bytes, at: first });
    } catch (e) {
      this.host.notifications.error(t("pdfcraft.editFailed", { message: message(e) }));
      return;
    }
    await this.reloadPages(first);
  },
};

type DialogMethods = typeof dialogMethods;
declare module "./pdfcraft.impl" {
  interface PdfCraftInstance extends DialogMethods {}
}
