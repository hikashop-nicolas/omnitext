import { EngineError, openPdf, type PdfMediaInfo, type Box, type EditCall, type FieldInfo, type StampInfo, type FindMatch, type PageObject, type PdfDocument } from "craftbridge/pdf";
import PdfWorker from "craftbridge/pdf/worker?worker";
import type { CollabBinding, EditorInstance, HostAPI, EditorModule, EditorMountContext, ViewPosition } from "../core/types";
import { whenReady } from "./ui/position";
import { PdfLog } from "./pdfcraft-collab";
import { documentFaces } from "./pdfcraft-fonts";
import { PdfFontPicker } from "./pdfcraft-picker";
import { isMac, keyLabel, SHORTCUT_LIST, shortcutFor, typedIntoSelection, type Shortcut } from "./pdfcraft-keys";
import { backgroundDialog, headerFooterDialog, watermarkDialog } from "./pdfcraft-docs";
import { formDialog, listDialog, messageDialog } from "./ui/dialogs";
import { isNative } from "../core/platform";
import { t } from "../i18n";
import { engineUnreachable } from "./ui/engine-offline";
import { el } from "./ui/dom";
import type { MenuHandle } from "./ui/menu";
import { hideToFit } from "./ui/overflow";
import { currentPage, fitPageZoom, fitZoom, readPageSizes, type Layout, type PageSize } from "./pdfcraft-layout";
import { pdfFonts, MIN_ZOOM, MAX_ZOOM, GAP, ensureStyles, type IconName, icon, message, type Tool, type Placing, type Slot, type Selection, type Extras, type TextSel } from "./pdfcraft-shared";
import { renderMethods } from "./pdfcraft-render";
import { Scrubber } from "../ui/scrubber";
import { mediaMethods } from "./pdfcraft-media";
import { pointerMethods } from "./pdfcraft-pointer";
import { selectionMethods } from "./pdfcraft-selection";
import { commandMethods } from "./pdfcraft-commands";
import { dialogMethods } from "./pdfcraft-dialogs";
import { formScriptMethods } from "./pdfcraft-formjs";
import { textEditMethods } from "./pdfcraft-textedit";
import { sessionMethods } from "./pdfcraft-session";

export { setFontLocale } from "fontshelf"; // the descriptor loads the app's language with it before anything is shown

export class PdfCraftInstance implements EditorInstance {
  constructor(readonly host: HostAPI) {}
  root!: HTMLElement;
  bar!: HTMLElement;
  sub!: HTMLElement;
  scroller!: HTMLElement;
  content!: HTMLElement;
  pill!: HTMLButtonElement;
  scrub: Scrubber | null = null;
  fileInput!: HTMLInputElement;
  pdfInput!: HTMLInputElement;
  doc: PdfDocument | null = null;
  original: Uint8Array = new Uint8Array();
  /** Sounds and videos embedded in the file's annotations, and the page count they were read at. */
  media: PdfMediaInfo[] = [];
  mediaPages = 0;
  onChange: (() => void) | undefined;
  sizes: PageSize[] = [];
  layout: Layout = { tops: [], widths: [], heights: [], total: 0 };
  slots: Slot[] = [];
  zoom = 1;
  fitKind: "page" | "width" | null = null;
  gen = 0;
  edited = false;
  disposed = false;
  fs = false;
  fsButton: HTMLButtonElement | null = null;
  rendering = false;
  raf = 0;
  objectCache = new Map<number, PageObject[]>();
  tool: Tool = "select";
  sel: Selection | null = null;
  selEl: HTMLElement | null = null;
  pagesOpen = false;
  editing: { page: number; obj: PageObject | null; box: Box; area: HTMLTextAreaElement; bar: HTMLElement; field?: { value: string; info?: FieldInfo; save: (text: string) => Promise<void> } } | null = null;
  buttons: Record<string, HTMLButtonElement> = {};
  /** Everything on the top bar in order, so what does not fit can move behind the "..." button. */
  barItems: { el: HTMLElement; label: string; run: () => void; sep?: boolean }[] = [];
  moreBtn!: HTMLButtonElement;
  barObserver: ResizeObserver | null = null;
  tipObserver: MutationObserver | null = null;
  darkObserver: MutationObserver | null = null;
  mac = isMac();
  subButtons: Record<string, HTMLButtonElement> = {};
  zoomRow!: HTMLElement;
  zoomRange!: HTMLInputElement;
  zoomNum!: HTMLInputElement;
  floatEl: HTMLElement | null = null;
  placing: Placing | null = null;
  menu: MenuHandle | null = null;
  bannerEl: HTMLElement | null = null;
  /** While radio buttons are being placed: the group they join, so choosing one clears the others. */
  radioGroup: { name: string; count: number } | null = null;
  stroke: { page: number; pts: [number, number][]; el: SVGSVGElement } | null = null;
  stamps: StampInfo[] | null = null;
  /** After protecting, the file has to be written whole so it is encrypted. */
  fullSave = false;
  /** Whether the floating text bar shows its second row (alignment and delete). */
  floatMore = false;
  /** Whether the floating bar shows its position row (place on the page, move step by step). */
  floatPos = false;
  password: string | undefined;
  /** Set while this peer is in a sharing session: every edit goes through the shared log. */
  shared: PdfLog | null = null;
  viewOnly = false;
  /** View mode: taps follow links and fill forms; the edit tools wait behind the Edit button. */
  reading = true;
  /** View mode, touch: a finger held still starts a text selection, and from then on drags it instead of scrolling. */
  pressTimer = 0;
  touchSel = false;
  modeBtn!: HTMLButtonElement;
  localEdits = 0;
  /** Faces named like the document's fonts go in by reopening it, so only before its first change. */
  fontsReady: Promise<void> | null = null;
  fontsFrozen = false;
  /** The font picker of text objects, and the engine document its registered faces belong to. */
  fonts!: PdfFontPicker;
  fontDoc: PdfDocument | null = null;
  /** The file every peer started the session from, and the bytes offered for it before the session binds. */
  sessionBase: Uint8Array | null = null;
  pendingBase: Uint8Array | null = null;
  extraCache = new Map<number, Extras>();
  textSel: TextSel | null = null;
  selDrag: { page: number; from: [number, number]; busy: boolean; pending: [number, number] | null } | null = null;
  findRow!: HTMLElement;
  findInput!: HTMLInputElement;
  findCount!: HTMLElement;
  matches: FindMatch[] = [];
  matchIndex = -1;
  findTimer = 0;
  pointers = new Map<number, { x: number; y: number }>();
  pinch: { dist: number; zoom: number; cx: number; cy: number } | null = null;
  tap: { x: number; y: number; time: number; moved: boolean } | null = null;
  rubber: { page: number; from: [number, number]; el: HTMLElement } | null = null;

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    ensureStyles();
    this.onChange = ctx.onChange;
    this.original = ctx.bytes ?? new Uint8Array();
    this.reading = !ctx.created;
    this.root = el("div", "ot-pc");
    this.fonts = new PdfFontPicker({
      root: this.root,
      register: (bytes) => this.registerFont(bytes),
      confirm: (title, message, ok) => messageDialog(this.root, { title, message, ok, cancel: t("pdfcraft.cancel") }),
    });
    this.bar = el("div", "ot-pc-bar");
    this.zoomRow = el("div", "ot-pc-bottom");
    this.sub = el("div", "ot-pc-sub");
    this.sub.hidden = true;
    this.findRow = el("div", "ot-pc-find");
    this.findRow.hidden = true;
    this.scroller = el("div", "ot-pc-scroll");
    this.content = el("div", "ot-pc-content");
    this.scroller.appendChild(this.content);
    // the page indicator is also the way to type a page number
    this.pill = el("button", "ot-pc-pill");
    this.pill.type = "button";
    this.pill.hidden = true;
    this.pill.title = t("pdfcraft.goToPage");
    this.pill.addEventListener("click", () => void this.askPage());
    const body = el("div", "ot-pc-body");
    body.append(this.scroller);
    const pageNow = () => `${currentPage(this.layout, this.scroller.scrollTop, this.scroller.clientHeight) + 1} / ${this.sizes.length}`;
    this.scrub = new Scrubber(this.scroller, { label: pageNow, name: t("pdfcraft.goToPage"), wanted: () => this.sizes.length >= 4 }, body);
    this.fileInput = el("input");
    this.fileInput.type = "file";
    this.fileInput.accept = "image/*";
    this.fileInput.hidden = true;
    this.fileInput.addEventListener("change", () => void this.pickedImage());
    this.pdfInput = el("input");
    this.pdfInput.type = "file";
    this.pdfInput.accept = "application/pdf,.pdf";
    this.pdfInput.hidden = true;
    this.pdfInput.addEventListener("change", () => void this.pickedPdf());
    this.root.append(this.bar, this.findRow, this.sub, body, this.zoomRow, this.fileInput, this.pdfInput);
    container.appendChild(this.root);
    this.buildBar();
    this.buildZoom();
    this.buildFind();
    this.buildSub();
    this.applyMode();
    this.scroller.addEventListener("scroll", () => {
      this.scheduleRender();
      this.scrub?.update();
    }, { passive: true });
    this.scroller.addEventListener("pointerdown", (e) => this.onPointerDown(e));
    this.scroller.addEventListener("pointermove", (e) => this.onPointerMove(e));
    this.scroller.addEventListener("pointerup", (e) => this.onPointerUp(e));
    this.scroller.addEventListener("pointercancel", (e) => this.onPointerEnd(e));
    this.scroller.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
    this.scroller.addEventListener("touchmove", (e) => this.touchSel && e.preventDefault(), { passive: false });
    // Not in a field (the password box): its long-press menu is where Paste is on a phone.
    this.scroller.addEventListener("contextmenu", (e) => (this.reading || this.viewOnly) && !(e.target as Element).closest?.("input, textarea, [contenteditable]") && e.preventDefault());
    window.addEventListener("resize", this.onResize);
    document.addEventListener("keydown", this.onKey);
    document.addEventListener("fullscreenchange", this.onFullscreen);
    this.barObserver = new ResizeObserver(() => this.layoutBar());
    this.barObserver.observe(this.bar);
    // every control gets a tooltip, the ones made later (floating bars, dialogs) included
    this.tipObserver = new MutationObserver(() => this.addTooltips());
    this.tipObserver.observe(this.root, { childList: true, subtree: true });
    this.addTooltips();
    // Dark pages are drawn dark (pdfcraft-dark), so turning them on or off redraws the pages in view.
    this.darkObserver = new MutationObserver(() => this.scheduleRender());
    this.darkObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-doc-canvas"] });
    void this.open();
  }

  lastWidth = 0;

  // the on-screen keyboard only changes the height: leave the layout and any open edit alone
  onResize = (): void => {
    const width = this.scroller.clientWidth;
    const same = width === this.lastWidth;
    this.lastWidth = width;
    if (same || this.editing) return;
    queueMicrotask(() => this.renderSelection());
    if (!this.fitKind) {
      this.applyLayout();
      return;
    }
    this.fit(this.fitKind, this.fitCap);
  };

  // ------------------------------------------------------------------ toolbars

  button(into: HTMLElement, store: Record<string, HTMLButtonElement>, key: string, glyph: IconName, label: string, onClick: () => void, className?: string): HTMLButtonElement {
    const b = el("button", `btn icon${className ? " " + className : ""}`);
    b.type = "button";
    b.innerHTML = icon(glyph);
    b.title = label;
    b.setAttribute("aria-label", label);
    b.addEventListener("click", onClick);
    store[key] = b;
    into.appendChild(b);
    return b;
  }

  buildBar(): void {
    const sep = () => {
      const s = el("span", "sep");
      this.bar.appendChild(s);
      this.barItems.push({ el: s, label: "", run: () => {}, sep: true });
    };
    const b = (key: string, glyph: IconName, label: string, onClick: () => void, cls?: string) => {
      const x = this.button(this.bar, this.buttons, key, glyph, label, onClick, cls);
      this.barItems.push({ el: x, label, run: onClick });
    };
    b("undo", "undo", t("pdfcraft.undo"), () => void this.history("undo"));
    b("redo", "redo", t("pdfcraft.redo"), () => void this.history("redo"));
    sep();
    b("select", "select", t("pdfcraft.select"), () => this.setTool("select"));
    b("text", "text", t("pdfcraft.addText"), () => this.setTool("text"));
    b("image", "image", t("pdfcraft.addImage"), () => this.fileInput.click());
    b("cover", "cover", t("pdfcraft.cover"), () => this.setTool("cover"));
    b("textsel", "textSelect", t("pdfcraft.selectText"), () => this.setTool("textsel"));
    sep();
    b("pages", "pages", t("pdfcraft.pages"), () => this.togglePages());
    b("comment", "comment", t("pdfcraft.comment"), () => this.openMenu("comment", this.barAnchor("comment")));
    b("form", "form", t("pdfcraft.form"), () => this.openMenu("form", this.barAnchor("form")));
    b("sign", "signPen", t("pdfcraft.sign"), () => this.openMenu("sign", this.barAnchor("sign")));
    b("redact", "redact", t("pdfcraft.redact"), () => this.openMenu("redact", this.barAnchor("redact")));
    sep();
    b("protect", "lock", t("pdfcraft.protect"), () => void this.protectDialog());
    b("layers", "layers", t("pdfcraft.layers"), () => void this.layersDialog());
    b("signatures", "badge", t("pdfcraft.signatures"), () => void this.signaturesDialog());
    b("watermark", "droplet", t("pdfcraft.moreWatermark"), () => void this.pageMark((root, page) => watermarkDialog(root, page, this.markFont(["Helvetica"]))));
    b("headerFooter", "panelTop", t("pdfcraft.moreHeader"), () => void this.pageMark((root, page) => headerFooterDialog(root, page, this.markFont())));
    b("background", "bucket", t("pdfcraft.moreBackground"), () => void this.pageMark(backgroundDialog));
    b("bookmarks", "bookmark", t("pdfcraft.moreBookmarks"), () => void this.bookmarksDialog());
    b("attachments", "clip", t("pdfcraft.moreAttachments"), () => void this.attachmentsDialog());
    b("shortcuts", "keyboard", t("pdfcraft.shortcuts"), () => void this.shortcutsDialog());
    // what does not fit goes behind this button, which only shows then
    this.moreBtn = this.button(this.bar, this.buttons, "moreTools", "more", t("pdfcraft.moreTools"), () => this.openMenu("more"));
    this.moreBtn.style.display = "none";
    this.moreBtn.setAttribute("aria-haspopup", "menu");
    for (const x of Object.values(this.buttons)) x.disabled = true;
    this.buttons.select!.classList.add("on");
    const hints: Record<string, string> = { undo: "Mod+Z", redo: this.mac ? "Mod+Shift+Z" : "Mod+Y", select: "V", text: "T", textsel: "U", shortcuts: "F1" };
    for (const [k, spec] of Object.entries(hints)) {
      const x = this.buttons[k];
      if (x) x.title = `${x.getAttribute("aria-label")} (${keyLabel(spec, this.mac)})`;
    }
    this.layoutBar();
  }

  /** Shows as many bar buttons as fit on one row; the rest are listed under the "..." button. */
  layoutBar = (): void => {
    if (this.moreBtn) hideToFit(this.bar, this.barItems, this.moreBtn);
  };

  /** Where a menu opens from: its own button, or the "..." button when that one is folded away. */
  barAnchor(key: string): HTMLElement {
    const b = this.buttons[key];
    return b && b.style.display !== "none" ? b : this.moreBtn;
  }

  /** A tooltip on every control that has a name but no title. */
  addTooltips = (): void => {
    for (const e of this.root.querySelectorAll<HTMLElement>("button, input, select, textarea, [role=button]")) {
      if (e.title || (e instanceof HTMLInputElement && e.type === "hidden")) continue;
      const label = e.getAttribute("aria-label") || e.getAttribute("placeholder");
      if (label) e.title = label;
    }
  };

  // ------------------------------------------------------------------ keyboard

  onKey = (e: KeyboardEvent): void => {
    if (this.disposed || this.fs || !this.doc || !this.root.isConnected || this.root.offsetParent === null) return;
    // a dialog or the app's own overlays have the keys
    if (this.root.querySelector(".ot-pcd") || document.querySelector(".modal:not([hidden]), #palette:not([hidden])")) return;
    const target = e.target as HTMLElement | null;
    const typing = !!target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
    // Typing on a selected text block edits it, at the end of its text, rather than picking a tool.
    const typed = !typing && !this.editing && !this.viewOnly && !this.reading && this.sel?.obj.type === "text" ? typedIntoSelection(e, this.mac) : null;
    if (typed !== null) {
      e.preventDefault();
      this.editSelection();
      const area = this.editing?.area;
      if (area && typed) {
        area.setRangeText(typed, area.value.length, area.value.length, "end");
        area.dispatchEvent(new Event("input"));
      }
      return;
    }
    const sc = shortcutFor(e, this.mac);
    if (!sc) return;
    const finding = sc.action === "find" || sc.action === "findNext" || sc.action === "findPrevious";
    if (typing && !finding) return;
    if (this.run_shortcut(sc, e)) e.preventDefault();
  };

  /** Does what a shortcut says; true when it was used (so the browser's own meaning is held back). */
  run_shortcut(sc: Shortcut, e: KeyboardEvent): boolean {
    const editable = !this.viewOnly && !this.reading;
    const place = (p: Placing): boolean => {
      if (!editable) return false;
      this.startPlacing(p);
      return true;
    };
    switch (sc.action) {
      case "undo":
      case "redo":
        if (!editable) return false;
        void this.history(sc.action);
        return true;
      case "find":
        this.toggleFind(true);
        return true;
      case "findNext":
      case "findPrevious":
        if (!this.matches.length) return false;
        this.stepFind(sc.action === "findNext" ? 1 : -1);
        return true;
      case "zoomIn":
        this.userZoom(this.zoom * 125);
        return true;
      case "zoomOut":
        this.userZoom(this.zoom * 80);
        return true;
      case "fitPage":
        this.fit("page");
        return true;
      case "fitWidth":
        this.fit("width");
        return true;
      case "actualSize":
        this.userZoom(100);
        return true;
      case "firstPage":
        this.goToPage(0);
        return true;
      case "lastPage":
        this.goToPage(this.sizes.length - 1);
        return true;
      case "goToPage":
        void this.askPage();
        return true;
      case "toolSelect":
        if (!editable) return false;
        this.setTool("select");
        return true;
      case "toolText":
        if (!editable) return false;
        this.setTool("text");
        return true;
      case "toolHighlight":
        if (!editable) return false;
        this.setTool("textsel");
        return true;
      case "toolRedact":
        return place({ group: "redact", kind: "redact", sticky: true });
      case "toolNote":
        return place({ group: "comment", kind: "note" });
      case "toolTextBox":
        return place({ group: "comment", kind: "textbox" });
      case "toolPen":
        return place({ group: "comment", kind: "ink", sticky: true });
      case "toolField":
        return place({ group: "form", kind: "field", field: "text" });
      case "toolStamp":
        if (!editable) return false;
        void this.chooseStamp();
        return true;
      case "escape": {
        const busy = this.tool !== "select" || !!this.sel || !!this.textSel || !!this.menu;
        if (!busy) return false;
        this.closeMenu();
        this.clearTextSelection();
        this.setTool("select");
        this.select(null);
        return true;
      }
      case "delete":
        if (!editable || !this.sel) return false;
        void this.deleteSelection();
        return true;
      case "bold":
      case "italic":
        if (!editable || this.sel?.obj.type !== "text") return false;
        void this.toggle(sc.action);
        return true;
      case "copy": {
        const sel = this.textSel;
        if (!sel) return false;
        void navigator.clipboard?.writeText(sel.text).catch(() => {});
        return true;
      }
      case "nudge": {
        const sel = this.sel;
        const dx = sc.dx ?? 0;
        const dy = sc.dy ?? 0;
        if (sel && editable && !sel.ann) {
          const step = e.shiftKey ? 10 : 1;
          void this.commitMove(sel, dx * step, dy * step);
          return true;
        }
        // nothing selected: left and right turn pages, up and down scroll as they do
        if (!sel && dx) {
          this.goToPage(this.currentIndex() + dx);
          return true;
        }
        return false;
      }
      case "blankPage":
        if (!editable) return false;
        void this.pageOp("blank");
        return true;
      case "deletePage":
        if (!editable) return false;
        void this.confirmDeletePage();
        return true;
      case "appendPdf":
        if (!editable) return false;
        this.pdfInput.click();
        return true;
      case "help":
        void this.shortcutsDialog();
        return true;
    }
    return false;
  }

  async askPage(): Promise<void> {
    // a number field: phones show the digit keypad, not a full keyboard
    const values = await formDialog(this.root, {
      title: t("pdfcraft.goToPage"),
      ok: t("pdfcraft.ok"),
      cancel: t("pdfcraft.cancel"),
      fields: [{ key: "page", label: t("pdfcraft.goToPageLabel", { total: this.sizes.length }), kind: "number", min: 1, max: this.sizes.length }],
    });
    const n = Math.round(Number(values?.page));
    if (values && n > 0) this.goToPage(Math.min(this.sizes.length, n) - 1);
  }

  async confirmDeletePage(): Promise<void> {
    if (this.sizes.length < 2) return;
    const n = this.currentIndex() + 1;
    if (await messageDialog(this.root, { title: t("pdfcraft.deletePage"), message: t("pdfcraft.deletePageAsk", { n }), ok: t("pdfcraft.ok"), cancel: t("pdfcraft.cancel") })) await this.pageOp("delete");
  }

  async shortcutsDialog(): Promise<void> {
    await listDialog(this.root, {
      title: t("pdfcraft.shortcuts"),
      close: t("pdfcraft.close"),
      empty: "",
      load: async () => SHORTCUT_LIST.map(([k, keys]) => ({ label: t(`pdfcraft.${k}`), detail: keyLabel(k === "redo" && this.mac ? "Mod+Shift+Z" : keys, this.mac), actions: [] })),
      extra: [],
    });
  }

  /** Fit button, zoom slider and the percentage, as the other editors have them. */
  buildZoom(): void {
    this.modeBtn = this.button(this.zoomRow, this.buttons, "mode", "edit", t("pdfcraft.editPdfTip"), () => this.setReading(!this.reading));
    this.button(this.zoomRow, this.buttons, "find", "search", t("pdfcraft.find"), () => this.toggleFind()).disabled = true;
    this.zoomRow.append(this.pill, el("span", "grow"));
    this.button(this.zoomRow, this.buttons, "fit", "fit", t("pdfcraft.fitPage"), () => this.fit(this.fitKind === "page" ? "width" : "page")).disabled = true;
    this.zoomRange = el("input");
    this.zoomRange.type = "range";
    this.zoomRange.min = String(MIN_ZOOM * 100);
    this.zoomRange.max = String(MAX_ZOOM * 100);
    this.zoomRange.step = "5";
    this.zoomRange.value = "100";
    this.zoomRange.title = t("pdfcraft.zoomLevel");
    this.zoomRange.setAttribute("aria-label", t("pdfcraft.zoomLevel"));
    this.zoomNum = el("input");
    this.zoomNum.type = "number";
    this.zoomNum.min = String(MIN_ZOOM * 100);
    this.zoomNum.max = String(MAX_ZOOM * 100);
    this.zoomNum.value = "100";
    this.zoomNum.setAttribute("aria-label", t("pdfcraft.zoomPercent"));
    const pct = el("span", undefined, "%");
    this.zoomRange.addEventListener("input", () => this.userZoom(Number(this.zoomRange.value)));
    this.zoomNum.addEventListener("change", () => this.userZoom(Number(this.zoomNum.value)));
    this.zoomRow.append(this.zoomRange, this.zoomNum, pct);
    if (isNative() && document.fullscreenEnabled) {
      this.fsButton = this.button(this.zoomRow, this.buttons, "fullscreen", "fullscreen", t("pdfcraft.fullscreen"), () => void this.toggleFullscreen(), "ot-pc-fs");
    }
  }

  /** Android: the pages alone, with pinch and scroll, and a button in the corner to leave. */
  async toggleFullscreen(): Promise<void> {
    this.fitKind = null; // the new window size must not refit: zoom and place stay as they are
    if (document.fullscreenElement === this.root) {
      await document.exitFullscreen().catch(() => undefined);
      return;
    }
    this.setTool("select");
    this.select(null);
    this.clearTextSelection();
    await this.root.requestFullscreen?.().catch(() => undefined);
  }

  onFullscreen = (): void => {
    this.fs = document.fullscreenElement === this.root;
    this.root.classList.toggle("fs", this.fs);
    const b = this.fsButton;
    if (!b) return;
    const label = t(this.fs ? "pdfcraft.exitFullscreen" : "pdfcraft.fullscreen");
    b.innerHTML = icon(this.fs ? "fullscreenExit" : "fullscreen");
    b.title = label;
    b.setAttribute("aria-label", label);
  };

  userZoom(percent: number): void {
    if (!Number.isFinite(percent)) return;
    this.fitKind = null;
    this.setZoom(percent / 100, true);
  }

  buildFind(): void {
    this.findInput = el("input");
    this.findInput.type = "search";
    this.findInput.placeholder = t("pdfcraft.find");
    this.findInput.setAttribute("aria-label", t("pdfcraft.find"));
    this.findInput.addEventListener("input", () => {
      window.clearTimeout(this.findTimer);
      this.findTimer = window.setTimeout(() => void this.runFind(), 250);
    });
    this.findInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        this.stepFind(e.shiftKey ? -1 : 1);
      }
    });
    this.findCount = el("span");
    const mk = (glyph: IconName, label: string, cb: () => void) => {
      const b = el("button", "btn icon");
      b.type = "button";
      b.innerHTML = icon(glyph);
      b.title = label;
      b.setAttribute("aria-label", label);
      b.addEventListener("click", cb);
      return b;
    };
    this.findRow.append(
      this.findInput,
      this.findCount,
      mk("chevUp", t("pdfcraft.findPrevious"), () => this.stepFind(-1)),
      mk("chevDown", t("pdfcraft.findNext"), () => this.stepFind(1)),
      mk("close", t("pdfcraft.cancel"), () => this.toggleFind(false)),
    );
  }

  toggleFind(open: boolean = !!this.findRow.hidden): void {
    this.findRow.hidden = !open;
    this.buttons.find?.classList.toggle("on", open);
    if (open) {
      this.findInput.focus();
      this.findInput.select();
    } else {
      this.matches = [];
      this.matchIndex = -1;
      this.findCount.textContent = "";
      this.paintAll();
    }
  }

  async runFind(): Promise<void> {
    const query = this.findInput.value.trim();
    if (!this.doc) return;
    try {
      this.matches = query ? await this.doc.find(query, { limit: 500 }) : [];
    } catch (e) {
      this.host.notifications.error(t("pdfcraft.editFailed", { message: message(e) }));
      return;
    }
    this.matchIndex = this.matches.length ? 0 : -1;
    this.updateFindCount();
    this.paintAll();
    this.revealMatch();
  }

  stepFind(dir: 1 | -1): void {
    if (!this.matches.length) return;
    this.matchIndex = (this.matchIndex + dir + this.matches.length) % this.matches.length;
    this.updateFindCount();
    this.paintAll();
    this.revealMatch();
  }

  updateFindCount(): void {
    const n = this.matches.length;
    this.findCount.textContent = this.findInput.value.trim() ? (n ? `${this.matchIndex + 1} / ${n}` : t("pdfcraft.noMatches")) : "";
  }

  /** Scrolls the current match to about a third of the way down the view. */
  revealMatch(): void {
    const m = this.matches[this.matchIndex];
    const r = m?.rects[0];
    if (!m || !r) return;
    const top = (this.layout.tops[m.page] ?? 0) + r[1] * this.zoom;
    this.scroller.scrollTop = Math.max(0, top - this.scroller.clientHeight / 3);
    const left = (this.slots[m.page]?.box.offsetLeft ?? 0) + r[0] * this.zoom;
    if (left < this.scroller.scrollLeft || left > this.scroller.scrollLeft + this.scroller.clientWidth - 40) this.scroller.scrollLeft = Math.max(0, left - 40);
  }

  // ------------------------------------------------------------------ overlays

  async extras(page: number): Promise<Extras> {
    const cached = this.extraCache.get(page);
    if (cached) return cached;
    const doc = this.doc;
    const out: Extras = doc ? { annotations: await doc.annotations(page), links: await doc.links(page), fields: await doc.fields(page) } : { annotations: [], links: [], fields: [] };
    this.extraCache.set(page, out);
    return out;
  }

  /** Form fields, search matches and the text selection, drawn over a page. */
  paintOverlays(page: number): void {
    const slot = this.slots[page];
    if (!slot) return;
    slot.box.querySelector(":scope > .ot-pc-ov")?.remove();
    const ov = el("div", "ot-pc-ov");
    const z = this.zoom;
    const rect = (b: Box, cls: string, text?: string) => {
      const d = el("div", cls);
      const h = (b[3] - b[1]) * z;
      d.style.cssText = `left:${b[0] * z}px;top:${b[1] * z}px;width:${(b[2] - b[0]) * z}px;height:${h}px;font-size:${Math.max(8, h * 0.7)}px`;
      if (text) d.textContent = text;
      ov.appendChild(d);
    };
    for (const f of this.extraCache.get(page)?.fields ?? []) {
      if (f.kind === "button" || f.kind === "signature") continue;
      // a check box, a radio button and the two kinds of choice look like what they are, as far as the page itself does not show it
      const kind = f.kind === "choice" ? (f.combo ?? f.view[3] - f.view[1] <= 30 ? "combo" : "list") : f.kind === "text" ? "" : f.kind;
      rect(f.view, `ot-pc-field${kind ? " " + kind : ""}${f.on ? " on" : ""}`, f.kind === "check" && f.on ? "\u2713" : undefined);
    }
    this.matches.forEach((m, i) => {
      if (m.page === page) for (const r of m.rects) rect(r, i === this.matchIndex ? "ot-pc-hit cur" : "ot-pc-hit");
    });
    if (this.textSel?.page === page) for (const r of this.textSel.rects) rect(r, "ot-pc-tsel");
    slot.box.appendChild(ov);
  }

  paintAll(): void {
    for (let i = 0; i < this.slots.length; i++) this.paintOverlays(i);
  }

  /** Page operations: they act on the page in view, so they live in a panel of their own. */
  buildSub(): void {
    const b = (key: string, glyph: IconName, label: string, onClick: () => void) => this.button(this.sub, this.subButtons, key, glyph, label, onClick);
    b("rotate", "rotate", t("pdfcraft.rotate"), () => void this.pageOp("rotate"));
    b("up", "up", t("pdfcraft.moveUp"), () => void this.pageOp("up"));
    b("down", "down", t("pdfcraft.moveDown"), () => void this.pageOp("down"));
    b("blank", "blank", t("pdfcraft.addBlank"), () => void this.pageOp("blank"));
    b("append", "plus", t("pdfcraft.appendPdf"), () => this.pdfInput.click());
    b("deletePage", "delete", t("pdfcraft.deletePage"), () => void this.pageOp("delete"));
  }

  setTool(tool: Tool): void {
    this.tool = tool;
    this.cancelEdit();
    for (const [k, b] of Object.entries(this.buttons)) if (k === "select" || k === "text" || k === "cover" || k === "textsel") b.classList.toggle("on", k === tool);
    this.scroller.classList.toggle("tool", tool === "cover" || tool === "textsel" || tool === "place");
    if (tool !== "place") {
      this.placing = null;
      this.radioGroup = null;
      this.hideBanner();
    }
    this.closeMenu();
    for (const group of ["comment", "form", "sign", "redact"] as const) this.buttons[group]?.classList.toggle("on", this.placing?.group === group);
    if (tool !== "select") this.select(null);
    if (tool !== "textsel") this.clearTextSelection();
  }

  /** Switches between view mode and edit mode; nothing is saved or lost either way. */
  setReading(on: boolean): void {
    if (!on && this.viewOnly) return;
    if (on) {
      this.setTool("select");
      this.select(null);
      this.clearTextSelection();
      if (this.pagesOpen) this.togglePages();
    }
    this.reading = on;
    this.applyMode();
    if (!on && this.doc && !this.fontsReady && !this.fontsFrozen && !this.shared) this.fontsReady = this.addDocumentFaces(this.doc);
  }

  /** Reopens the untouched document with the installed or downloaded faces its fonts name (see pdfcraft-fonts). */
  async addDocumentFaces(doc: PdfDocument): Promise<void> {
    try {
      const faces = await documentFaces(doc);
      const stale = () => this.fontsFrozen || this.disposed || this.shared !== null || this.doc !== doc;
      if (!faces.length || stale()) return;
      const next = await openPdf(this.original, { password: this.password, worker: new PdfWorker(), fonts: [...(await pdfFonts()), ...faces] });
      if (stale()) {
        next.close();
        return;
      }
      this.doc = next;
      // draws already asked of the old engine finish first
      window.setTimeout(() => doc.close(), 5000);
    } catch {
      // the document stays as opened
    }
  }

  /** Gives the engine a chosen face (not in a shared session: its file would have to reach every peer). */
  async registerFont(bytes: Uint8Array): Promise<string> {
    if (this.shared) throw new Error(t("pdfcraft.notShared"));
    // registering ends the reopening with the document's own faces, which would drop it
    await this.settleFonts();
    const doc = this.doc;
    if (!doc) throw new Error(t("pdfcraft.notShared"));
    if (this.fontDoc !== doc) {
      this.fonts.reset();
      this.fontDoc = doc;
    }
    return (await doc.registerTextFont(bytes)).font;
  }

  /** Before the first change: waits a little for the face lookup, then no more reopening. */
  async settleFonts(): Promise<void> {
    const ready = this.fontsReady;
    if (ready && !this.fontsFrozen) await Promise.race([ready, new Promise((r) => window.setTimeout(r, 2500))]);
    this.fontsFrozen = true;
  }

  applyMode(): void {
    const r = this.reading || this.viewOnly;
    this.root.classList.toggle("reading", r);
    const b = this.modeBtn;
    b.hidden = this.viewOnly;
    b.innerHTML = icon(r ? "edit" : "check");
    const tip = t(r ? "pdfcraft.editPdfTip" : "pdfcraft.readingTip");
    b.title = tip;
    b.setAttribute("aria-label", tip);
    b.setAttribute("aria-pressed", String(!r));
    if (!r) this.layoutBar();
  }

  togglePages(): void {
    this.pagesOpen = !this.pagesOpen;
    this.buttons.pages!.classList.toggle("on", this.pagesOpen);
    this.sub.hidden = !this.pagesOpen;
  }

  async refreshHistory(): Promise<void> {
    if (!this.doc) return;
    if (this.shared) {
      this.buttons.undo!.disabled = this.viewOnly || !this.shared.canUndo();
      this.buttons.redo!.disabled = this.viewOnly || !this.shared.canRedo();
      return;
    }
    const h = await this.doc.history();
    this.buttons.undo!.disabled = this.viewOnly || !h.undo;
    this.buttons.redo!.disabled = this.viewOnly || !h.redo;
  }

  /** Every change to the document goes through here: straight to the engine, or through the shared log in a session. */
  async commit(call: EditCall): Promise<void> {
    await this.settleFonts();
    const doc = this.doc;
    if (!doc) return;
    if (this.viewOnly) throw new Error("this session is view-only");
    if (this.shared && call.op === "protect") throw new Error(t("pdfcraft.protectBlocked"));
    // a file's bytes do not travel through a shared session's log, except the pictures it keeps in its blob store
    if (this.shared && (call.op === "addAttachment" || ((call.op === "addWatermark" || call.op === "addBackground") && call.picture))) throw new Error(t("pdfcraft.notShared"));
    if (!this.shared) {
      await doc.execute(call);
      if (call.op === "setField" || call.op === "setFieldScript") void this.flushScriptOutput();
      return;
    }
    this.localEdits++;
    try {
      await this.shared.perform(call);
    } finally {
      this.localEdits--;
    }
  }

  // ------------------------------------------------------------------ opening

  showMessage(content: HTMLElement | string): void {
    this.content.replaceChildren();
    this.content.style.height = "";
    const box = el("div", "ot-pc-msg");
    if (typeof content === "string") box.textContent = content;
    else box.appendChild(content);
    this.content.appendChild(box);
  }

  fail(e: unknown): void {
    this.showMessage(engineUnreachable(e) ? t("notify.engineOffline") : t("pdfcraft.failed", { message: message(e) }));
  }

  busyEl: HTMLElement | null = null;
  busyTimer = 0;

  /** A spinner over the pages while the engine reads the file and runs the form's scripts (a complex form takes seconds). */
  beginBusy(): void {
    this.endBusy();
    // not for a quick open, so ordinary files do not flash it
    this.busyTimer = window.setTimeout(() => {
      const box = el("div", "ot-loading");
      box.setAttribute("role", "status");
      const spin = el("span", "ot-loading-spinner");
      box.append(spin, el("span", "ot-loading-label", t("loading.opening")));
      this.root.querySelector(".ot-pc-body")?.appendChild(box);
      this.busyEl = box;
    }, 250);
  }

  endBusy(): void {
    window.clearTimeout(this.busyTimer);
    this.busyEl?.remove();
    this.busyEl = null;
  }

  async open(password?: string, wrong = false): Promise<void> {
    this.beginBusy();
    try {
      await this.openDocument(password, wrong);
    } finally {
      this.endBusy();
    }
  }

  async openDocument(password?: string, wrong = false): Promise<void> {
    try {
      this.doc = await openPdf(this.original, { password, worker: new PdfWorker(), fonts: await pdfFonts() });
      this.password = password;
    } catch (e) {
      if (this.disposed) return;
      if (e instanceof EngineError && (e.code === "needs-password" || e.code === "wrong-password")) this.askPassword(wrong || e.code === "wrong-password");
      else this.fail(e);
      return;
    }
    if (this.disposed) {
      this.doc.close();
      return;
    }
    if (!(await this.loadPages())) return;
    void this.loadMedia();
    // the width of the view, whatever the height; the layout may still be settling, so fit again a few times
    this.fit("width");
    for (const ms of [0, 150, 500, 1200]) setTimeout(() => !this.disposed && this.fitKind === "width" && !this.editing && this.fit("width"), ms);
    for (const x of Object.values(this.buttons)) x.disabled = false;
    await this.refreshHistory();
  }

  askPassword(wrong: boolean): void {
    const form = el("form");
    form.appendChild(el("div", undefined, t("pdfcraft.password")));
    const row = el("div");
    row.style.cssText = "display:flex;gap:8px";
    const input = el("input");
    input.type = "password";
    input.autocomplete = "off";
    input.setAttribute("aria-label", t("pdfcraft.password"));
    const go = el("button", undefined, t("pdfcraft.open"));
    go.type = "submit";
    row.append(input, go);
    form.appendChild(row);
    if (wrong) form.appendChild(el("div", "ot-pc-err", t("pdfcraft.wrongPassword")));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      void this.open(input.value);
    });
    this.showMessage(form);
    input.focus();
  }

  async loadPages(): Promise<boolean> {
    const doc = this.doc;
    if (!doc) return false;
    const sizes = await readPageSizes(doc, () => !this.disposed && this.doc === doc);
    if (!sizes) return false;
    this.sizes = sizes;
    this.objectCache.clear();
    this.extraCache.clear();
    this.matches = [];
    this.matchIndex = -1;
    this.updateFindCount();
    this.buildSlots();
    return true;
  }

  /** Fits the whole page, or only its width, to the view, and remembers which until the person zooms. */
  fitCap = Infinity;

  stepBusy = false;

  // ------------------------------------------------------------------ redaction, page marks, bookmarks, attachments

  /** How many redaction marks waited the last time we looked (the menu shows it). */
  redactCount = 0;

  // ------------------------------------------------------------------ page operations and history

  afterEdit(pages: number[] | "all"): void {
    this.edited = true;
    this.gen++;
    if (pages === "all") {
      this.objectCache.clear();
      this.extraCache.clear();
    } else {
      for (const p of pages) {
        this.objectCache.delete(p);
        this.extraCache.delete(p);
      }
    }
    this.onChange?.();
    void this.refreshHistory();
    this.scheduleRender();
  }

  currentIndex(): number {
    return currentPage(this.layout, this.scroller.scrollTop, this.scroller.clientHeight);
  }

  async pageOp(op: "rotate" | "up" | "down" | "blank" | "delete"): Promise<void> {
    const doc = this.doc;
    if (!doc) return;
    const page = this.currentIndex();
    const count = this.sizes.length;
    try {
      if (op === "rotate") await this.commit({ op: "rotatePages", pages: [page], degrees: 90 });
      else if (op === "up" && page > 0) await this.commit({ op: "movePages", pages: [page], to: page - 1 });
      else if (op === "down" && page < count - 1) await this.commit({ op: "movePages", pages: [page], to: page + 1 });
      else if (op === "blank") {
        const s = this.sizes[page] ?? { w: 612, h: 792 };
        await this.commit({ op: "insertBlankPage", at: page + 1, width: s.w, height: s.h });
      } else if (op === "delete" && count > 1) await this.commit({ op: "deletePages", pages: [page] });
      else return;
    } catch (e) {
      this.host.notifications.error(t("pdfcraft.editFailed", { message: message(e) }));
      return;
    }
    await this.reloadPages(op === "up" ? page - 1 : op === "down" || op === "blank" ? page + 1 : Math.min(page, this.sizes.length));
  }

  async history(which: "undo" | "redo"): Promise<void> {
    if (!this.doc) return;
    try {
      if (this.shared) await (which === "undo" ? this.shared.undo() : this.shared.redo());
      else await this.doc.execute({ op: which });
    } catch (e) {
      this.host.notifications.error(t("pdfcraft.editFailed", { message: message(e) }));
      return;
    }
    await this.reloadPages(this.currentIndex());
  }

  /** The page list may have changed: read it again, redraw, and come back to `page`. */
  async reloadPages(page: number): Promise<void> {
    const before = this.scroller.scrollTop;
    this.sel = null;
    if (!(await this.loadPages())) return;
    // A turned page can be wider than the view: fit again unless the person chose a zoom.
    if (this.fitKind) this.setZoom(Math.min(this.fitCap, this.fitKind === "page" ? fitPageZoom(this.scroller.clientWidth || 360, this.scroller.clientHeight || 640, this.sizes[Math.min(page, this.sizes.length - 1)] ?? { w: 612, h: 792 }) : fitZoom(this.scroller.clientWidth || 360, this.sizes)), false);
    this.afterEdit("all");
    const target = Math.max(0, Math.min(page, this.sizes.length - 1));
    this.scroller.scrollTop = this.layout.tops[target] !== undefined ? this.layout.tops[target]! - GAP : before;
  }

  // ------------------------------------------------------------------ EditorInstance

  getText(): string {
    return "";
  }

  async commitPending(): Promise<void> {
    if (this.editing) await this.finishEdit(true);
  }

  async getBytes(): Promise<Uint8Array> {
    if (!this.doc || !this.edited) return this.original;
    return this.doc.save(this.fullSave);
  }

  /** What the other peers start from: the file as this session began, or the document as it is now. */
  async collabBase(): Promise<Uint8Array> {
    if (this.sessionBase) return this.sessionBase;
    this.pendingBase = await this.getBytes();
    return this.pendingBase;
  }

  collab(): CollabBinding {
    return {
      bind: (ctx) => this.joinSession(ctx),
      unbind: () => this.leaveSession(),
    };
  }

  async printableFile(): Promise<{ bytes: Uint8Array; mime: string } | null> {
    const bytes = await this.getBytes();
    if (!this.doc?.encrypted && !this.fullSave) return { bytes, mime: "application/pdf" };
    // Android's printer closes the app on a PDF that needs a password: print an unlocked copy,
    // or the pages as shown when the copy can't be opened.
    let copy: PdfDocument | null = null;
    try {
      for (const password of [undefined, this.password]) {
        try {
          copy = await openPdf(bytes, { password, worker: new PdfWorker(), fonts: await pdfFonts() });
          break;
        } catch (e) {
          if (!(e instanceof EngineError && (e.code === "needs-password" || e.code === "wrong-password"))) throw e;
        }
      }
      if (!copy) return null;
      await copy.removeProtection();
      return { bytes: await copy.save(true), mime: "application/pdf" };
    } catch (e) {
      console.warn("[omnitext] unlocked print copy failed", e);
      return null;
    } finally {
      copy?.close();
    }
  }

  selection(): unknown {
    return null;
  }

  /** The page at the top of the view and how far down it, as a share of its height. */
  getPosition(): ViewPosition | null {
    const { tops, heights } = this.layout;
    if (!tops.length || !this.scroller?.clientHeight) return null;
    const y = this.scroller.scrollTop;
    let page = 0;
    while (page + 1 < tops.length && tops[page + 1]! <= y) page++;
    const off = heights[page] ? Math.max(0, (y - tops[page]!) / heights[page]!) : 0;
    return { page, off: Math.round(off * 1e4) / 1e4 };
  }

  setPosition(pos: ViewPosition): void {
    const page = typeof pos.page === "number" ? pos.page : -1;
    const off = typeof pos.off === "number" ? Math.min(1, Math.max(0, pos.off)) : 0;
    if (page < 0) return;
    whenReady(
      () => this.layout.tops.length > page && this.scroller.clientHeight > 0,
      () => {
        const { tops, heights } = this.layout;
        this.scroller.scrollTop = tops[page]! + off * (heights[page] ?? 0);
      },
      () => this.disposed,
    );
  }

  focus(): void {}

  dispose(): void {
    this.disposed = true;
    this.shared?.stop();
    this.shared = null;
    this.endBusy();
    cancelAnimationFrame(this.raf);
    window.clearTimeout(this.findTimer);
    window.removeEventListener("resize", this.onResize);
    document.removeEventListener("keydown", this.onKey);
    document.removeEventListener("fullscreenchange", this.onFullscreen);
    if (document.fullscreenElement === this.root) void document.exitFullscreen().catch(() => undefined);
    this.barObserver?.disconnect();
    this.tipObserver?.disconnect();
    this.darkObserver?.disconnect();
    this.closeMenu();
    this.cancelEdit();
    this.cancelRubber();
    this.release(null);
    this.fonts?.dispose();
    this.scrub?.dispose();
    this.scrub = null;
    this.doc?.close();
    this.doc = null;
    this.root?.remove();
  }
}

Object.assign(PdfCraftInstance.prototype, renderMethods);
Object.assign(PdfCraftInstance.prototype, mediaMethods);
Object.assign(PdfCraftInstance.prototype, pointerMethods);
Object.assign(PdfCraftInstance.prototype, selectionMethods);
Object.assign(PdfCraftInstance.prototype, commandMethods);
Object.assign(PdfCraftInstance.prototype, dialogMethods);
Object.assign(PdfCraftInstance.prototype, formScriptMethods);
Object.assign(PdfCraftInstance.prototype, textEditMethods);
Object.assign(PdfCraftInstance.prototype, sessionMethods);

export const pdfCraftEditor: EditorModule = {
  create: (host) => new PdfCraftInstance(host),
};
