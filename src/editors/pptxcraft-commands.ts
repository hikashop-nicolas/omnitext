import type { PptxCraftInstance } from "./pptxcraft.impl";
import { deckFontUrls } from "craftbridge/deck";
import { t } from "../i18n";
import { formDialog, messageDialog } from "./ui/dialogs";
import { saveFile } from "../core/save-file";
import { OFFICE_PICTURES, pictureFor } from "../formats/picture-convert";
import { videoPosterPng } from "./video-poster";
import { base64, el, popupMenu } from "./pptxcraft-ui";
import { keeps, message } from "./pptxcraft-shared";

// The insert and tools menus, and the commands behind them.
export const commandMethods = {
  insertMenu(this: PptxCraftInstance): void {
    const pick = (kind: "image" | "video" | "audio"): void => {
      this.pickKind = kind;
      this.fileInput.accept = `${kind}/*`;
      this.fileInput.click();
    };
    // Each entry names the engine command it ends in, so the save format can leave it out.
    const items: { label: string; run: () => void; cmd?: string }[] = [
      { label: t("pptxcraft.picture"), run: () => pick("image") },
      { label: t("pptxcraft.video"), run: () => pick("video"), cmd: "insert.video" },
      { label: t("pptxcraft.audio"), run: () => pick("audio"), cmd: "insert.audio" },
      { label: t("pptxcraft.table"), run: () => void this.insertTable() },
      { label: t("pptxcraft.chart"), run: () => void this.insertChart(), cmd: "insert.chart" },
      { label: t("pptxcraft.smartArt"), run: () => void this.insertSmartArt() },
      { label: t("pptxcraft.wordArt"), run: () => void this.insertWordArt() },
      { label: t("pptxcraft.icon"), run: () => void this.insertIcon(), cmd: "insert.icon" },
      { label: t("pptxcraft.photoAlbum"), run: () => void this.insertPhotoAlbum() },
      { label: t("pptxcraft.actionButton"), run: () => void this.insertActionButton(), cmd: "insert.actionButton" },
      { label: t("pptxcraft.zoom"), run: () => void this.insertZoom(), cmd: "insert.zoom" },
      { label: t("pptxcraft.fromOutline"), run: () => void this.fromOutline() },
      { label: t("pptxcraft.reuseSlides"), run: () => this.reuseInput.click() },
      { label: t("pptxcraft.symbol"), run: () => void this.insertSymbol() },
      { label: t("pptxcraft.link"), run: () => void this.insertLink(), cmd: "insert.hyperlink" },
      { label: t("pptxcraft.slideNumber"), run: () => void this.cmd("insert.slideNumber") },
      { label: t("pptxcraft.date"), run: () => void this.cmd("insert.dateTime", { format: "datetime1" }) },
    ];
    popupMenu(this.root, this.buttons.insert, items.filter((i) => !i.cmd || keeps(this.caps, i.cmd)));
  },

  dialog(this: PptxCraftInstance, title: string, fields: Parameters<typeof formDialog>[1]["fields"], note?: string): ReturnType<typeof formDialog> {
    return formDialog(this.root, { title, ok: t("pptxcraft.ok"), cancel: t("pptxcraft.cancel"), fields, ...(note ? { note } : {}) });
  },

  async insertChart(this: PptxCraftInstance): Promise<void> {
    const v = await this.dialog(
      t("pptxcraft.chart"),
      [
        { key: "type", label: t("pptxcraft.chartType"), kind: "select", value: "column", options: [["column", t("pptxcraft.chColumn")], ["bar", t("pptxcraft.chBar")], ["line", t("pptxcraft.chLine")], ["pie", t("pptxcraft.chPie")], ["doughnut", t("pptxcraft.chDoughnut")], ["area", t("pptxcraft.chArea")], ["scatter", t("pptxcraft.chScatter")]] },
        { key: "grid", label: t("pptxcraft.data"), kind: "textarea", value: "\tA\tB\nQ1\t4\t3\nQ2\t6\t5\nQ3\t5\t7" },
      ],
      t("pptxcraft.dataHint"),
    );
    if (!v) return;
    const rows = String(v.grid).split(/\r?\n/).filter((r) => r.trim() !== "").map((r) => r.split("\t"));
    const names = rows[0]?.slice(1) ?? [];
    const body = rows.slice(1);
    await this.cmd("insert.chart", { type: String(v.type), categories: body.map((r) => r[0] ?? ""), series: names.map((name, i) => ({ name, values: body.map((r) => Number(r[i + 1]) || 0) })) });
  },

  async insertSmartArt(this: PptxCraftInstance): Promise<void> {
    const v = await this.dialog(t("pptxcraft.smartArt"), [
      { key: "kind", label: t("pptxcraft.chartType"), kind: "select", value: "process", options: [["list", t("pptxcraft.saList")], ["process", t("pptxcraft.saProcess")], ["cycle", t("pptxcraft.saCycle")], ["hierarchy", t("pptxcraft.saHierarchy")], ["pyramid", t("pptxcraft.saPyramid")], ["matrix", t("pptxcraft.saMatrix")]] },
      { key: "items", label: t("pptxcraft.items"), kind: "textarea", value: "One\nTwo\nThree" },
    ]);
    if (!v) return;
    const items = String(v.items).split(/\r?\n/).filter((x) => x.trim() !== "");
    if (items.length) await this.cmd("insert.smartArt", { kind: String(v.kind), items });
  },

  /** Asks for files; call it straight from a click so the browser allows the picker. */
  pickFiles(this: PptxCraftInstance, accept: string, multiple = false): Promise<File[]> {
    return new Promise((resolve) => {
      const i = el("input");
      i.type = "file";
      i.accept = accept;
      i.multiple = multiple;
      i.hidden = true;
      this.root.appendChild(i);
      const done = (files: File[]): void => {
        i.remove();
        resolve(files);
      };
      i.addEventListener("change", () => done([...(i.files ?? [])]));
      i.addEventListener("cancel", () => done([]));
      i.click();
    });
  },

  async insertPhotoAlbum(this: PptxCraftInstance): Promise<void> {
    const files = await this.pickFiles("image/*", true);
    if (!files.length) return;
    const v = await this.dialog(t("pptxcraft.photoAlbum"), [
      { key: "layout", label: t("pptxcraft.perPage"), kind: "select", value: "1", options: [["fit", t("pptxcraft.fitSlide")], ["1", "1"], ["2", "2"], ["4", "4"]] },
      { key: "frame", label: t("pptxcraft.frame"), kind: "select", value: "none", options: [["none", t("pptxcraft.none")], ["rect", t("pptxcraft.frameRect")], ["rounded", t("pptxcraft.frameRounded")], ["simple", t("pptxcraft.frameSimple")]] },
      { key: "captions", label: t("pptxcraft.captions"), kind: "check", value: false },
      { key: "gray", label: t("pptxcraft.grayscale"), kind: "check", value: false },
    ]);
    if (!v) return;
    const pictures = await Promise.all(files.map(async (f) => ({ name: f.name, data: base64(new Uint8Array(await f.arrayBuffer())) })));
    await this.cmd("insert.photoAlbum", { pictures, layout: String(v.layout), frame: String(v.frame), captions: !!v.captions, grayscale: !!v.gray }, true);
  },

  async insertActionButton(this: PptxCraftInstance): Promise<void> {
    const v = await this.dialog(t("pptxcraft.actionButton"), [{ key: "kind", label: t("pptxcraft.actionButton"), kind: "select", value: "forward", options: [["back", t("pptxcraft.actPrevious")], ["forward", t("pptxcraft.actNext")], ["beginning", t("pptxcraft.actFirst")], ["end", t("pptxcraft.actLast")], ["home", t("pptxcraft.abHome")], ["information", t("pptxcraft.abInfo")], ["help", t("pptxcraft.abHelp")], ["custom", t("pptxcraft.abCustom")]] }]);
    if (v) await this.cmd("insert.actionButton", { kind: String(v.kind) });
  },

  async insertZoom(this: PptxCraftInstance): Promise<void> {
    const v = await this.dialog(t("pptxcraft.zoom"), [
      { key: "kind", label: t("pptxcraft.zoom"), kind: "select", value: "slide", options: [["slide", t("pptxcraft.zoomSlide")], ["section", t("pptxcraft.zoomSection")], ["summary", t("pptxcraft.zoomSummary")]] },
      { key: "which", label: t("pptxcraft.whichSlides"), kind: "text", value: "", placeholder: "1,3" },
    ]);
    if (!v) return;
    const nums = String(v.which).split(",").map((x) => Number(x.trim()) - 1).filter((x) => Number.isInteger(x) && x >= 0);
    const kind = String(v.kind);
    await this.cmd("insert.zoom", { kind, ...(kind === "section" ? { sections: nums.length ? nums : [0] } : { slides: nums.length ? nums : [this.ov.slide ?? 0] }) });
  },

  async thesaurus(this: PptxCraftInstance): Promise<void> {
    const session = this.session;
    if (!session) return;
    const r = await this.enqueue(() => session.execute<{ word: string; senses: { word: string; synonyms: string[] }[] }>("review.thesaurus", {}));
    if (!r) return;
    const lines = r.senses.map((x) => `${x.word}: ${x.synonyms.slice(0, 8).join(", ")}`);
    await messageDialog(this.root, { title: `${t("pptxcraft.thesaurus")}: ${r.word}`, message: lines.length ? lines.join("\n") : t("pptxcraft.noProblems"), ok: t("pptxcraft.ok") });
  },

  async compareDeck(this: PptxCraftInstance): Promise<void> {
    const session = this.session;
    const [file] = await this.pickFiles(".pptx");
    if (!session || !file) return;
    const data = base64(new Uint8Array(await file.arrayBuffer()));
    const r = await this.enqueue(() => session.execute<{ changes: number }>("review.compare", { data, name: file.name }));
    if (!r) return;
    const rev = await this.enqueue(() => session.execute<{ changes: { kind: string; slide: number; details?: string }[] }>("review.revisions", {}));
    const lines = (rev?.changes ?? []).slice(0, 60).map((c) => `${c.slide + 1}: ${c.kind}${c.details ? ` (${c.details})` : ""}`);
    const accept = await messageDialog(this.root, { title: t("pptxcraft.compare"), message: `${t("pptxcraft.changesCount", { n: r.changes })}\n${lines.join("\n")}`, ok: t("pptxcraft.acceptAll"), cancel: t("pptxcraft.rejectAll") });
    await this.cmd(accept ? "review.accept" : "review.reject", { all: true }, true);
    await this.cmd("review.endCompare", {}, true);
  },

  async applyTheme(this: PptxCraftInstance): Promise<void> {
    const [file] = await this.pickFiles(".pptx,.potx,.thmx");
    if (file) await this.cmd("design.browseTheme", { name: file.name, data: base64(new Uint8Array(await file.arrayBuffer())) }, true);
  },

  async replaceFont(this: PptxCraftInstance): Promise<void> {
    const session = this.session;
    if (!session) return;
    const used = (await this.enqueue(() => session.execute<string[]>("font.used", {}))) ?? [];
    const v = await this.dialog(t("pptxcraft.replaceFont"), [
      { key: "from", label: t("pptxcraft.fromFont"), kind: "select", value: used[0] ?? "", options: used.map((f) => [f, f] as [string, string]) },
      { key: "to", label: t("pptxcraft.toFont"), kind: "text", value: "Inter" },
    ]);
    if (v && String(v.from) && String(v.to).trim()) await this.cmd("font.replace", { from: String(v.from), to: String(v.to).trim() });
  },

  async proofingLanguage(this: PptxCraftInstance): Promise<void> {
    const v = await this.dialog(t("pptxcraft.language"), [{ key: "lang", label: t("pptxcraft.language"), kind: "select", value: "en-US", options: [["en-US", "English (US)"], ["en-GB", "English (UK)"], ["fr-FR", "Français"], ["de-DE", "Deutsch"], ["es-ES", "Español"], ["pt-BR", "Português (Brasil)"], ["ru-RU", "Русский"], ["ja-JP", "日本語"], ["zh-CN", "中文(简体)"], ["ko-KR", "한국어"]] }]);
    if (v) await this.cmd("format.languageAll", { lang: String(v.lang) });
  },

  async insertIcon(this: PptxCraftInstance): Promise<void> {
    const session = this.session;
    if (!session) return;
    const icons = (await this.enqueue(() => session.execute<{ name: string; label: string; category: string }[]>("insert.icons", {}))) ?? [];
    if (!icons.length) return;
    const v = await this.dialog(t("pptxcraft.icon"), [{ key: "name", label: t("pptxcraft.icon"), kind: "select", value: icons[0]!.name, options: icons.map((i) => [i.name, `${i.category}: ${i.label}`] as [string, string]) }]);
    if (v) await this.cmd("insert.icon", { name: String(v.name) });
  },

  async fromOutline(this: PptxCraftInstance): Promise<void> {
    const v = await this.dialog(t("pptxcraft.fromOutline"), [
      { key: "text", label: t("pptxcraft.outlineText"), kind: "textarea", value: "# Title\n- point one\n- point two\n# Next slide\n- point" },
      { key: "md", label: t("pptxcraft.markdown"), kind: "check", value: true },
    ]);
    if (v && String(v.text).trim()) await this.cmd("slide.fromOutline", { text: String(v.text), markdown: !!v.md }, true);
  },

  async reuseChosen(this: PptxCraftInstance): Promise<void> {
    const session = this.session;
    const file = this.reuseInput.files?.[0];
    this.reuseInput.value = "";
    if (!session || !file) return;
    const data = base64(new Uint8Array(await file.arrayBuffer()));
    const list = await this.enqueue(() => session.execute<{ slides: { index: number; title: string }[] }>("slide.reuseList", { data, name: file.name }));
    if (!list?.slides.length) return;
    const v = await this.dialog(t("pptxcraft.reuseSlides"), [
      { key: "which", label: t("pptxcraft.whichSlides"), kind: "text", value: "", placeholder: "1-3,5" },
      { key: "keep", label: t("pptxcraft.keepFormatting"), kind: "check", value: false },
    ], list.slides.map((x) => `${x.index + 1}. ${x.title}`).join("\n"));
    if (!v) return;
    const picked: number[] = [];
    for (const part of String(v.which).split(",")) {
      const m = part.trim().match(/^(\d+)(?:-(\d+))?$/);
      if (!m) continue;
      const a = Number(m[1]);
      const b = Number(m[2] ?? m[1]);
      for (let i = a; i <= b; i++) picked.push(i - 1);
    }
    await this.cmd("slide.reuse", { data, name: file.name, keepFormatting: !!v.keep, ...(picked.length ? { slides: picked } : {}) }, true);
  },

  async insertWordArt(this: PptxCraftInstance): Promise<void> {
    const v = await this.dialog(t("pptxcraft.wordArt"), [{ key: "text", label: t("pptxcraft.text"), kind: "text", value: "" }]);
    if (v && String(v.text).trim()) await this.cmd("insert.wordArt", { text: String(v.text) });
  },

  async insertSymbol(this: PptxCraftInstance): Promise<void> {
    const v = await this.dialog(t("pptxcraft.symbol"), [{ key: "text", label: t("pptxcraft.text"), kind: "text", value: "" }]);
    if (v && String(v.text)) await this.cmd("insert.symbol", { text: String(v.text) });
  },

  async insertLink(this: PptxCraftInstance): Promise<void> {
    const v = await this.dialog(t("pptxcraft.link"), [
      { key: "url", label: t("pptxcraft.address"), kind: "text", value: "https://", placeholder: "https://" },
      { key: "text", label: t("pptxcraft.text"), kind: "text", value: "" },
    ]);
    if (v && String(v.url).trim()) await this.cmd("insert.hyperlink", { url: String(v.url).trim(), ...(String(v.text).trim() ? { text: String(v.text).trim() } : {}) });
  },

  toolsMenu(this: PptxCraftInstance): void {
    const session = this.session;
    // The menu opens at once (its button may sit in a panel that closes); the embed state follows.
    let embedded: string[] = [];
    popupMenu(this.root, this.buttons.tools, [
      { label: t("pptxcraft.replaceFont"), run: () => void this.replaceFont() },
      { label: t("pptxcraft.embedFonts"), run: () => void this.embedFonts(embedded) },
      { label: t("pptxcraft.guideV"), run: () => void this.addGuide(true) },
      { label: t("pptxcraft.guideH"), run: () => void this.addGuide(false) },
      { label: t("pptxcraft.guideClear"), run: () => void this.clearGuides() },
      { label: t("pptxcraft.masterView"), run: () => void this.cmd("view.slideMaster", {}, true) },
      { label: t("pptxcraft.notesMaster"), run: () => void this.cmd("view.notesMaster", {}, true) },
      { label: t("pptxcraft.handoutMaster"), run: () => void this.cmd("view.handoutMaster", {}, true) },
      { label: t("pptxcraft.closeMaster"), run: () => void this.cmd("view.closeMaster", {}, true) },
      { label: t("pptxcraft.exportPng"), run: () => void this.exportPng() },
      { label: t("pptxcraft.comments"), run: () => void this.listComments() },
    ]);
    const item = this.root.querySelectorAll<HTMLButtonElement>(".ot-px-menu button")[1];
    if (!session || !item) return;
    item.setAttribute("role", "menuitemcheckbox");
    item.setAttribute("aria-checked", "false");
    void this.enqueue(() => session.embeddedFonts()).then((list) => {
      embedded = (list ?? []).map((f) => f.family);
      item.classList.toggle("on", embedded.length > 0);
      item.setAttribute("aria-checked", String(embedded.length > 0));
    }, () => undefined);
  },

  /** Embeds the deck's fonts the user has files for; with fonts already embedded, takes them out. */
  async embedFonts(this: PptxCraftInstance, embedded: string[]): Promise<void> {
    const session = this.session;
    if (!session) return;
    if (embedded.length) {
      for (const family of embedded) await this.enqueue(() => session.unembedFont(family));
      await this.enqueue(() => this.refresh());
      return;
    }
    const used = (await this.enqueue(() => session.execute<string[]>("font.used", {}))) ?? [];
    const done: string[] = [];
    const refused: string[] = [];
    const noFile: string[] = [];
    for (const family of used) {
      const files = await this.fonts.embedFiles(family);
      // Inter, the default theme's font, is a file the app serves.
      if (!Object.keys(files.faces).length && family.toLowerCase() === "inter") {
        const r = await fetch(deckFontUrls.latin).catch(() => null);
        if (r?.ok) files.faces.regular = new Uint8Array(await r.arrayBuffer());
      }
      if (!Object.keys(files.faces).length) {
        (files.restricted ? refused : noFile).push(family);
        continue;
      }
      const r = await this.enqueue(() => session.embedFont(family, files.faces)).catch(() => null);
      // The engine checks the license again (preview-and-print faces too) and refuses what it forbids.
      (r?.faces.length ? done : refused).push(family);
    }
    await this.enqueue(() => this.refresh());
    if (this.disposed) return;
    // One message: a newer notification replaces the one on screen.
    const parts: string[] = [];
    if (done.length) parts.push(t("pptxcraft.fontsEmbedded", { names: done.join(", ") }));
    if (refused.length) parts.push(t("pptxcraft.fontsNotAllowed", { names: refused.join(", ") }));
    if (noFile.length) parts.push(t("pptxcraft.fontsNoFile", { names: noFile.join(", ") }));
    if (!parts.length) return;
    if (refused.length || noFile.length) this.host.notifications.warn(parts.join(" · "));
    else this.host.notifications.info(parts.join(" · "));
  },

  baseName(this: PptxCraftInstance): string {
    return this.fileName.replace(/\.[^./\\]+$/, "") || "presentation";
  },

  async addGuide(this: PptxCraftInstance, vertical: boolean): Promise<void> {
    this.guidesOn = true;
    await this.cmd("guide.add", { vertical });
  },

  async clearGuides(this: PptxCraftInstance): Promise<void> {
    const session = this.session;
    if (!session) return;
    for (let i = this.guides.length - 1; i >= 0; i--) await this.enqueue(() => session.execute("guide.delete", { index: i }));
    this.guides = [];
    this.guidesOn = false;
    await this.cmd("edit.deselect", {});
  },

  /** The deck as a PDF, after asking for the layout; null when that is dismissed. */
  async pdfBytes(this: PptxCraftInstance): Promise<Uint8Array | null> {
    const session = this.session;
    if (!session) return null;
    const v = await this.dialog(t("pptxcraft.exportPdf"), [
      { key: "layout", label: t("pptxcraft.pdfLayout"), kind: "select", value: "slides", options: [["slides", t("pptxcraft.layoutSlides")], ["notes", t("pptxcraft.layoutNotes")], ["handouts", t("pptxcraft.layoutHandouts")]] },
      { key: "per", label: t("pptxcraft.perPage"), kind: "select", value: "6", options: [["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"], ["6", "6"], ["9", "9"]] },
      { key: "hidden", label: t("pptxcraft.includeHidden"), kind: "check", value: false },
    ]);
    if (!v) return null;
    return (await this.enqueue(() => session.exportPdf({ format: "pdf", layout: String(v.layout), perPage: Number(v.per), includeHidden: !!v.hidden }))) ?? null;
  },

  async pngBytes(this: PptxCraftInstance, index: number): Promise<Uint8Array | null> {
    const session = this.session;
    if (!session) return null;
    return (await this.enqueue(() => session.exportPng(index, 2))) ?? null;
  },

  async exportPdf(this: PptxCraftInstance): Promise<void> {
    const bytes = await this.pdfBytes();
    if (bytes) await saveFile(bytes, `${this.baseName()}.pdf`, "application/pdf");
  },

  async exportPng(this: PptxCraftInstance): Promise<void> {
    const index = this.ov.slide ?? 0;
    const bytes = await this.pngBytes(index);
    if (bytes) await saveFile(bytes, `${this.baseName()}-${index + 1}.png`, "image/png");
  },

  async findReplace(this: PptxCraftInstance): Promise<void> {
    const session = this.session;
    if (!session) return;
    const v = await this.dialog(t("pptxcraft.findReplace"), [
      { key: "find", label: t("pptxcraft.find"), kind: "text", value: "" },
      { key: "with", label: t("pptxcraft.replaceWith"), kind: "text", value: "" },
      { key: "case", label: t("pptxcraft.matchCase"), kind: "check", value: false },
      { key: "whole", label: t("pptxcraft.wholeWords"), kind: "check", value: false },
      { key: "all", label: t("pptxcraft.replaceAll"), kind: "check", value: false },
    ]);
    if (!v || !String(v.find)) return;
    const base = { text: String(v.find), matchCase: !!v.case, wholeWords: !!v.whole };
    if (v.all) {
      const r = (await this.cmd("text.replace", { ...base, with: String(v.with) })) as { replaced?: number } | undefined;
      await messageDialog(this.root, { title: t("pptxcraft.findReplace"), message: t("pptxcraft.replacedCount", { n: r?.replaced ?? 0 }), ok: t("pptxcraft.ok") });
      return;
    }
    const hits = await this.enqueue(() => session.execute<{ slide: number }[]>("text.find", base));
    const first = hits?.[0];
    if (first) await this.cmd("slide.go", { index: first.slide });
    await messageDialog(this.root, { title: t("pptxcraft.findReplace"), message: t("pptxcraft.foundCount", { n: hits?.length ?? 0 }), ok: t("pptxcraft.ok") });
  },

  async spelling(this: PptxCraftInstance): Promise<void> {
    const session = this.session;
    if (!session) return;
    const r = await this.enqueue(() => session.execute<{ slide: number; word?: string; suggestions?: string[] }[]>("review.spelling", {}));
    const lines = (r ?? []).slice(0, 40).map((x) => `${x.slide + 1}: ${x.word ?? ""}${x.suggestions?.length ? ` → ${x.suggestions.slice(0, 3).join(", ")}` : ""}`);
    await messageDialog(this.root, { title: t("pptxcraft.spelling"), message: lines.length ? lines.join("\n") : t("pptxcraft.noProblems"), ok: t("pptxcraft.ok") });
  },

  async accessibility(this: PptxCraftInstance): Promise<void> {
    const session = this.session;
    if (!session) return;
    const r = await this.enqueue(() => session.execute<{ slide: number; issue: string }[]>("review.accessibility", {}));
    const lines = (r ?? []).slice(0, 40).map((x) => `${x.slide + 1}: ${x.issue}`);
    await messageDialog(this.root, { title: t("pptxcraft.accessibility"), message: lines.length ? lines.join("\n") : t("pptxcraft.noProblems"), ok: t("pptxcraft.ok") });
  },

  async addComment(this: PptxCraftInstance): Promise<void> {
    const v = await this.dialog(t("pptxcraft.addComment"), [{ key: "text", label: t("pptxcraft.comment"), kind: "textarea", value: "" }]);
    if (!v || !String(v.text).trim()) return;
    await this.cmd("comment.add", { text: String(v.text).trim() });
    await this.listComments();
  },

  /** The comments live in the format panel, under the slide they are on. */
  async listComments(this: PptxCraftInstance): Promise<void> {
    this.inspector.el.hidden = false;
    await this.inspector.reveal("comments");
    if (this.fitting) requestAnimationFrame(() => this.fit());
  },

  async pickedPicture(this: PptxCraftInstance): Promise<void> {
    const file = this.fileInput.files?.[0];
    this.fileInput.value = "";
    if (!file) return;
    const kind = this.pickKind;
    let name = file.name;
    let bytes: Uint8Array = new Uint8Array(await file.arrayBuffer());
    if (kind === "image") {
      try {
        ({ name, bytes } = await pictureFor(name, bytes, OFFICE_PICTURES));
      } catch (e) {
        this.host.notifications.error(t("pptxcraft.editFailed", { message: message(e) }));
        return;
      }
    }
    const params: Record<string, unknown> = { name, data: base64(bytes) };
    // The engine is built without video decoders: the browser draws the poster frame.
    if (kind === "video") {
      const poster = await videoPosterPng(bytes, file.type);
      if (poster) params.poster = base64(poster);
    }
    const r = (await this.cmd(`insert.${kind === "image" ? "picture" : kind}`, params)) as { id?: number } | undefined;
    // played from these bytes until the file is saved and opened again
    if (kind !== "image") {
      const entry = { bytes, mime: file.type, name: file.name.toLowerCase() };
      this.mediaBySize.set(bytes.length, entry);
      if (typeof r?.id === "number") this.mediaCache.set(r.id, entry);
    }
  },

  async insertTable(this: PptxCraftInstance): Promise<void> {
    const v = await formDialog(this.root, {
      title: t("pptxcraft.table"),
      ok: t("pptxcraft.ok"),
      cancel: t("pptxcraft.cancel"),
      fields: [
        { key: "rows", label: t("pptxcraft.rows"), kind: "number", value: 3 },
        { key: "cols", label: t("pptxcraft.columns"), kind: "number", value: 3 },
      ],
    });
    if (!v) return;
    const rows = Math.min(30, Math.max(1, Math.round(Number(v.rows)) || 3));
    const cols = Math.min(12, Math.max(1, Math.round(Number(v.cols)) || 3));
    await this.cmd("insert.table", { rows, cols });
  },
};

type CommandMethods = typeof commandMethods;
declare module "./pptxcraft.impl" {
  interface PptxCraftInstance extends CommandMethods {}
}
