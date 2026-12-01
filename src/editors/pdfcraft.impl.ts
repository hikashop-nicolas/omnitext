import { EngineError, listPdfMedia, openPdf, pdfMediaBytes, type PdfMediaInfo, type FieldAction, type FieldActionInfo, type JsOutput, type JsRequest, type ScriptEvent, type AnnotationInfo, type Box, type CommentSpec, type EditCall, type FieldInfo, type FieldType, type StampInfo, type FindMatch, type LinkInfo, type MarkupKind, type ObjectRef, type PageObject, type PdfDocument, type TextStyle } from "craftbridge/pdf";
import PdfWorker from "craftbridge/pdf/worker?worker";
import type { CollabBinding, CollabContext, EditorInstance, HostAPI, EditorModule, EditorMountContext } from "../core/types";
import { PdfLog, type Change } from "./pdfcraft-collab";
import { documentFaces } from "./pdfcraft-fonts";
import { PdfFontPicker } from "./pdfcraft-picker";
import { isMac, keyLabel, SHORTCUT_LIST, shortcutFor, type Shortcut } from "./pdfcraft-keys";
import { backgroundDialog, headerFooterDialog, hiddenDialog, watermarkDialog, type MarkFont } from "./pdfcraft-docs";
import { askText, formDialog, listDialog, messageDialog, playerDialog, signaturePad, type Field } from "./ui/dialogs";
import { saveFile } from "../core/save-file";
import { openExternal } from "../core/external";
import { isNative } from "../core/platform";
import { pictureFromFile, PDF_PICTURES } from "../formats/picture-convert";
import { t } from "../i18n";
import { el } from "./ui/dom";
import { popupMenu, type MenuHandle } from "./ui/menu";
import { hideToFit } from "./ui/overflow";
import { boxBetween, currentPage, fitPageZoom, fitZoom, hitBlock, layoutPages, newTextBox, renderScale, resizeBox, visibleRange, type Handle, type Layout, type PageSize } from "./pdfcraft-layout";
import { pdfFonts, MIN_ZOOM, MAX_ZOOM, GAP, ensureStyles, placeIcon, PLACE_MARGIN, PLACES, type IconName, icon, hex, rgb, ACTION_CHOICES, actionChoice, actionDetails, actionFrom, message, type Tool, type Placing, EDIT_BUTTONS, type Slot, type Selection, type Extras, type TextSel, SIZES, bounds, plainLetters } from "./pdfcraft-shared";

export class PdfCraftInstance implements EditorInstance {
  constructor(readonly host: HostAPI) {}
  root!: HTMLElement;
  bar!: HTMLElement;
  sub!: HTMLElement;
  scroller!: HTMLElement;
  content!: HTMLElement;
  pill!: HTMLElement;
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
    this.pill = el("div", "ot-pc-pill");
    this.pill.hidden = true;
    const body = el("div", "ot-pc-body");
    body.append(this.scroller);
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
    this.scroller.addEventListener("scroll", () => this.scheduleRender(), { passive: true });
    this.scroller.addEventListener("pointerdown", (e) => this.onPointerDown(e));
    this.scroller.addEventListener("pointermove", (e) => this.onPointerMove(e));
    this.scroller.addEventListener("pointerup", (e) => this.onPointerUp(e));
    this.scroller.addEventListener("pointercancel", (e) => this.onPointerEnd(e));
    this.scroller.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
    this.scroller.addEventListener("touchmove", (e) => this.touchSel && e.preventDefault(), { passive: false });
    this.scroller.addEventListener("contextmenu", (e) => (this.reading || this.viewOnly) && e.preventDefault());
    window.addEventListener("resize", this.onResize);
    document.addEventListener("keydown", this.onKey);
    document.addEventListener("fullscreenchange", this.onFullscreen);
    this.barObserver = new ResizeObserver(() => this.layoutBar());
    this.barObserver.observe(this.bar);
    // every control gets a tooltip, the ones made later (floating bars, dialogs) included
    this.tipObserver = new MutationObserver(() => this.addTooltips());
    this.tipObserver.observe(this.root, { childList: true, subtree: true });
    this.addTooltips();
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
    const text = await askText(this.root, { title: t("pdfcraft.goToPage"), label: t("pdfcraft.goToPageLabel", { total: this.sizes.length }), ok: t("pdfcraft.ok"), cancel: t("pdfcraft.cancel") });
    const n = parseInt(text ?? "", 10);
    if (Number.isFinite(n)) this.goToPage(Math.min(this.sizes.length, Math.max(1, n)) - 1);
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
    this.showMessage(t("pdfcraft.failed", { message: message(e) }));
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
    await this.loadPages();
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

  async loadPages(): Promise<void> {
    if (!this.doc) return;
    const sizes: PageSize[] = [];
    for (let i = 0; i < this.doc.pageCount; i++) {
      const s = await this.doc.pageSize(i);
      sizes.push(s ? { w: s[0], h: s[1] } : { w: 612, h: 792 });
    }
    this.sizes = sizes;
    this.objectCache.clear();
    this.extraCache.clear();
    this.matches = [];
    this.matchIndex = -1;
    this.updateFindCount();
    this.buildSlots();
  }

  // ------------------------------------------------------------------ layout and drawing

  buildSlots(): void {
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
  }

  // ------------------------------------------------------------------ embedded sounds and videos

  /** Reads the file's embedded sounds and videos (once: they come from the file as opened). */
  async loadMedia(): Promise<void> {
    const pages = this.sizes.length;
    const media = await listPdfMedia(this.original).catch(() => [] as PdfMediaInfo[]);
    if (this.disposed) return;
    this.media = media;
    this.mediaPages = pages;
    this.placeMediaButtons();
  }

  /** A play button on each sound or video area. They sit in the page boxes, in % so zoom moves them. */
  placeMediaButtons(): void {
    for (const slot of this.slots) for (const b of slot.box.querySelectorAll(".ot-pc-media")) b.remove();
    // Pages added, removed or moved since opening: the positions no longer match.
    if (this.sizes.length !== this.mediaPages) return;
    for (const m of this.media) {
      const slot = this.slots[m.page], size = this.sizes[m.page];
      if (!slot || !size) continue;
      const label = `${t("pdfcraft.mediaPlay")}: ${m.kind === "video" ? t("pdfcraft.mediaVideo") : t("pdfcraft.mediaSound")}`;
      const b = el("button", "ot-pc-media");
      b.type = "button";
      b.title = label;
      b.setAttribute("aria-label", label);
      b.innerHTML = '<svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="currentColor" opacity=".92"/><path d="M9.5 7.5v9l7-4.5z" fill="#fff"/></svg>';
      const [x0, y0, x1, y1] = m.view;
      // Centred on the area, which LibreOffice draws as an empty frame.
      b.style.left = `${(((x0 + x1) / 2) / size.w) * 100}%`;
      b.style.top = `${(((y0 + y1) / 2) / size.h) * 100}%`;
      b.addEventListener("pointerdown", (e) => e.stopPropagation());
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        void this.playMedia(m);
      });
      slot.box.appendChild(b);
    }
  }

  mediaAt(page: number, x: number, y: number): PdfMediaInfo | undefined {
    if (this.sizes.length !== this.mediaPages) return undefined;
    return this.media.find((m) => m.page === page && x >= m.view[0] && x <= m.view[2] && y >= m.view[1] && y <= m.view[3]);
  }

  async playMedia(m: PdfMediaInfo): Promise<void> {
    try {
      const media = await pdfMediaBytes(this.original, m.page, m.index);
      if (!media) throw new Error(m.name || m.mime);
      const { createMediaPlayer } = await import("mediaplay");
      playerDialog(this.root, {
        title: m.kind === "video" ? t("pdfcraft.mediaVideo") : t("pdfcraft.mediaSound"),
        close: t("pdfcraft.close"),
        mount: (into) => {
          const player = createMediaPlayer(into, { bytes: media.bytes, mime: media.mime, filename: media.name });
          return () => player.destroy();
        },
      });
    } catch (e) {
      this.host.notifications.error(t("pdfcraft.mediaFailed", { message: message(e) }));
    }
  }

  applyLayout(): void {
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
  }

  updatePageLabel(): void {
    if (!this.sizes.length) return;
    const n = currentPage(this.layout, this.scroller.scrollTop, this.scroller.clientHeight) + 1;
    this.pill.hidden = false;
    this.pill.textContent = `${n} / ${this.sizes.length}`;
    this.pill.setAttribute("aria-label", t("pdfcraft.page", { n, total: this.sizes.length }));
  }

  /** Fits the whole page, or only its width, to the view, and remembers which until the person zooms. */
  fitCap = Infinity;

  fit(kind: "page" | "width", cap = Infinity): void {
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
  }

  setZoom(next: number, keepCenter: boolean, anchor?: { cx: number; cy: number }): void {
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
  }

  scheduleRender(): void {
    if (this.raf || this.disposed) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.updatePageLabel();
      void this.pump();
    });
  }

  /** Draws the pages near the viewport that are missing or stale, one at a time, and frees far ones. */
  async pump(): Promise<void> {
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
          if (!d || d.zoom !== this.zoom || d.gen !== this.gen) return true;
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
  }

  release(keep: [number, number] | null): void {
    this.slots.forEach((slot, i) => {
      if (slot.canvas && (!keep || i < keep[0] || i > keep[1])) {
        slot.canvas.width = 0;
        slot.canvas.remove();
        slot.canvas = null;
        slot.drawn = null;
      }
    });
  }

  /** The part of a page in view (CSS px from its top-left), widened by `margin` times the view's size. */
  visibleRegion(page: number, margin: number): Box {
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
  }

  async draw(page: number): Promise<boolean> {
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
      const r = await doc.render(page, tiled ? wanted : renderScale(zoom, dpr, size), tile);
      if (this.disposed || zoom !== this.zoom || gen !== this.gen || this.slots[page] !== slot) return true;
      const canvas = el("canvas");
      canvas.width = r.width;
      canvas.height = r.height;
      const c2d = canvas.getContext("2d");
      if (!c2d) return false;
      c2d.putImageData(new ImageData(new Uint8ClampedArray(r.rgba.buffer as ArrayBuffer), r.width, r.height), 0, 0);
      let covered: Box | undefined;
      if (tile) {
        const [x, y] = tile;
        canvas.style.cssText = `position:absolute;left:${x / dpr}px;top:${y / dpr}px;width:${r.width / dpr}px;height:${r.height / dpr}px`;
        covered = [x / dpr, y / dpr, (x + r.width) / dpr, (y + r.height) / dpr];
      }
      slot.canvas?.remove();
      slot.box.prepend(canvas);
      slot.canvas = canvas;
      slot.drawn = { zoom, gen, ...(covered ? { tile: covered } : {}) };
      this.paintOverlays(page);
      void this.extras(page).then(() => this.paintOverlays(page));
      return true;
    } catch (e) {
      if (!this.disposed) console.warn("pdfcraft: page", page + 1, "did not draw", e);
      // Do not retry this page until something changes, or a bad page would spin forever.
      slot.drawn = { zoom, gen };
      return true;
    }
  }

  // ------------------------------------------------------------------ pointer input

  onWheel(e: WheelEvent): void {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    this.fitKind = null;
    const rect = this.scroller.getBoundingClientRect();
    this.setZoom(this.zoom * Math.exp(-e.deltaY / 200), true, { cx: e.clientX - rect.left, cy: e.clientY - rect.top });
  }

  pageAt(clientX: number, clientY: number): { page: number; x: number; y: number } | null {
    for (let i = 0; i < this.slots.length; i++) {
      const r = this.slots[i]!.box.getBoundingClientRect();
      if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
        return { page: i, x: (clientX - r.left) / this.zoom, y: (clientY - r.top) / this.zoom };
      }
    }
    return null;
  }

  onPointerDown(e: PointerEvent): void {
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
  }

  onPointerMove(e: PointerEvent): void {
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
  }

  onPointerUp(e: PointerEvent): void {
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
  }

  onPointerEnd(e: PointerEvent): void {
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
  }

  // ------------------------------------------------------------------ objects, selection

  async objects(page: number): Promise<PageObject[]> {
    const cached = this.objectCache.get(page);
    if (cached) return cached;
    const list = this.doc ? await this.doc.objects(page) : [];
    this.objectCache.set(page, list);
    return list;
  }

  async onTap(clientX: number, clientY: number): Promise<void> {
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
  }

  /** View mode: a form field fills, a link opens, anything else clears the text selection. */
  async readingTap(at: { page: number; x: number; y: number }): Promise<void> {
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
  }

  /** A long press follows a link even where text sits under it, which a tap would select for editing. */
  async onLongPress(clientX: number, clientY: number): Promise<void> {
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
  }

  followLink(link: LinkInfo): void {
    if (link.page !== undefined && this.layout.tops[link.page] !== undefined) {
      this.scroller.scrollTop = Math.max(0, this.layout.tops[link.page]! - GAP);
      return;
    }
    // only web and mail addresses leave the document; a script or file address in a PDF does not
    if (link.uri) openExternal(link.uri);
  }

  /** Fills a form field: a check box toggles, a radio button is chosen, a choice offers its options, text opens a box to type in. */
  async useField(page: number, field: FieldInfo): Promise<void> {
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
  }

  // ------------------------------------------------------------------ selecting text and marking it up

  clearTextSelection(): void {
    const had = this.textSel?.page;
    // the floating bar may belong to a selected object, not to the text selection
    if (this.textSel) {
      this.floatEl?.remove();
      this.floatEl = null;
    }
    this.textSel = null;
    this.selDrag = null;
    if (had !== undefined) this.paintOverlays(had);
  }

  async updateSelection(to: [number, number]): Promise<void> {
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
  }

  async finishSelection(drag: { page: number; from: [number, number] }, to: [number, number]): Promise<void> {
    if (!this.doc) return;
    try {
      const res = await this.doc.selectText(drag.page, drag.from, to);
      this.textSel = res.text.trim() ? { page: drag.page, text: res.text, rects: res.rects } : null;
    } catch {
      this.textSel = null;
    }
    this.paintOverlays(drag.page);
    this.renderTextFloat();
  }

  /** The tools for the selected text: mark it up, copy it, or link it. */
  renderTextFloat(): void {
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
  }

  async copyText(text: string): Promise<void> {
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
  }

  async markSelection(kind: MarkupKind): Promise<void> {
    const sel = this.textSel;
    if (!sel || !this.doc) return;
    this.clearTextSelection();
    await this.run(sel.page, () => this.commit({ op: "markup", page: sel.page, kind, rects: sel.rects }));
  }

  /** Swaps the selection's tools for a box to type the link's address in. */
  askLink(bar: HTMLElement): void {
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
  }

  async linkSelection(target: string): Promise<void> {
    const sel = this.textSel;
    if (!sel || !this.doc) return;
    this.clearTextSelection();
    await this.run(sel.page, () => this.commit({ op: "addLink", page: sel.page, view: bounds(sel.rects), target }));
  }

  select(sel: Selection | null): void {
    this.sel = this.reading || this.viewOnly ? null : sel;
    this.renderSelection();
  }

  /** Draws the box and handles of the selected object over its page. */
  renderSelection(): void {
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
  }

  /** The tools for the selected object, floating next to it so the top bar stays short. */
  buildFloat(sel: Selection, slot: HTMLElement): void {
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
  }

  /** Puts a floating bar above `box` on its page, or below when there is no room above; kept inside the page. */
  placeFloat(bar: HTMLElement, page: number, box: Box): void {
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
  }

  dragMove(ev: PointerEvent, sel: Selection, box: HTMLElement, isText: boolean): void {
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
  }

  dragHandle(ev: PointerEvent, handle: Handle, sel: Selection, box: HTMLElement): void {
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
  }

  ref(sel: Selection): ObjectRef {
    return { kind: sel.obj.kind, index: sel.obj.index };
  }

  /** A form field as something that can be selected, drawn like any other object. */
  fieldSelection(page: number, field: FieldInfo): Selection {
    return { page, field, obj: { kind: "added", index: -1, type: "image", text: null, view: field.view, style: null } };
  }

  /** Moves the selected object so it sits in a corner, on a side or in the middle of its page. */
  async placeSelection(col: number, row: number): Promise<void> {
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
  }

  stepBusy = false;

  /** One point in a direction, on the current selection; skipped while the previous step runs. */
  async stepSelection(dx: number, dy: number): Promise<void> {
    const sel = this.sel;
    if (!sel || sel.ann || this.stepBusy) return;
    this.stepBusy = true;
    try {
      await this.commitMove(sel, dx, dy);
    } finally {
      this.stepBusy = false;
    }
  }

  /** A held arrow: a step now, then steps until the pointer lifts (the bar is rebuilt on each one). */
  holdMove(dx: number, dy: number): void {
    void this.stepSelection(dx, dy);
    const again = (): void => {
      void this.stepSelection(dx, dy);
      timer = window.setTimeout(again, 80);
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
  }

  async commitMove(sel: Selection, dx: number, dy: number): Promise<void> {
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
  }

  async commitField(sel: Selection, box: Box): Promise<void> {
    const field = sel.field;
    if (!field) return;
    await this.run(sel.page, () => this.commit({ op: "setFieldProps", name: field.name, change: { box, widget: field.widget } }), sel);
  }

  async commitResize(sel: Selection, box: Box): Promise<void> {
    if (!this.doc) return;
    if (sel.field) {
      await this.commitField(sel, box);
      return;
    }
    await this.run(sel.page, () => this.commit({ op: "resizeObject", page: sel.page, target: this.ref(sel), view: box }), sel);
  }

  /**
   * Runs an edit on a page, then draws it again and keeps the object selected when it can still be
   * found where it was (existing paragraphs are grouped again after an edit, so their index can move).
   */
  async run(page: number, edit: () => Promise<void>, keep: Selection | null = null, pick?: (list: PageObject[]) => PageObject | undefined): Promise<void> {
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
  }

  async styleSelection(style: TextStyle): Promise<void> {
    const sel = this.sel;
    if (!sel || !this.doc || sel.obj.type !== "text") return;
    await this.run(sel.page, () => this.commit({ op: "setText", page: sel.page, target: this.ref(sel), style }), sel);
  }

  async toggle(which: "bold" | "italic"): Promise<void> {
    const style = this.sel?.obj.style;
    if (style) await this.styleSelection({ [which]: !style[which] });
  }

  async turnPicture(sel: Selection, quarterTurns: number): Promise<void> {
    await this.run(sel.page, () => this.commit({ op: "rotateObject", page: sel.page, target: this.ref(sel), quarterTurns }), sel);
  }

  async deleteSelection(): Promise<void> {
    const sel = this.sel;
    if (!sel || !this.doc) return;
    this.select(null);
    const ann = sel.ann;
    const field = sel.field;
    if (field) await this.run(sel.page, () => this.commit({ op: "deleteFieldWidget", name: field.name, widget: field.widget }));
    else if (ann) await this.run(sel.page, () => this.commit({ op: "deleteAnnotation", page: sel.page, index: ann.index }));
    else await this.run(sel.page, () => this.commit({ op: "deleteObject", page: sel.page, target: this.ref(sel) }));
  }

  // ------------------------------------------------------------------ cover, images

  startRubber(page: number, from: [number, number]): void {
    const rubber = el("div", "ot-pc-rubber");
    this.slots[page]!.box.appendChild(rubber);
    this.rubber = { page, from, el: rubber };
    this.drawRubber(from);
  }

  drawRubber(to: [number, number]): void {
    if (!this.rubber) return;
    const [x0, y0, x1, y1] = boxBetween(this.rubber.from, to, this.sizes[this.rubber.page]!);
    const s = this.rubber.el.style;
    s.left = `${x0 * this.zoom}px`;
    s.top = `${y0 * this.zoom}px`;
    s.width = `${(x1 - x0) * this.zoom}px`;
    s.height = `${(y1 - y0) * this.zoom}px`;
  }

  cancelRubber(): void {
    this.rubber?.el.remove();
    this.rubber = null;
  }

  async finishRubber(to: [number, number]): Promise<void> {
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
  }

  async pickedImage(): Promise<void> {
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
  }

  // ------------------------------------------------------------------ comments, stamps, fields, signing, protection

  closeMenu(): void {
    this.menu?.close();
    this.menu = null;
  }

  /** Opens a menu of tools under the top bar. */
  openMenu(which: "comment" | "form" | "sign" | "redact" | "more", anchorEl?: HTMLElement): void {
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
  }

  startPlacing(p: Placing): void {
    this.placing = p;
    this.setTool("place");
    this.placing = p;
    for (const group of ["comment", "form", "sign", "redact"] as const) this.buttons[group]?.classList.toggle("on", p.group === group);
    this.showBanner();
  }

  /** Says what the next drag does and offers a way out, for as long as a tool is waiting for the page. */
  showBanner(): void {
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
  }

  hideBanner(): void {
    this.bannerEl?.remove();
    this.bannerEl = null;
  }

  endPlacing(): void {
    if (this.placing?.sticky) return;
    this.setTool("select");
  }

  async chooseStamp(): Promise<void> {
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
  }

  /** Reads a picture file the person picks, for a stamp or a signature. */
  async choosePicture(stamp: boolean): Promise<void> {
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
  }

  async chooseDrawnSignature(): Promise<void> {
    const drawn = await signaturePad(this.root, { title: t("pdfcraft.drawTitle"), hint: t("pdfcraft.drawHint"), ok: t("pdfcraft.ok"), cancel: t("pdfcraft.cancel"), clear: t("pdfcraft.clear") });
    if (drawn) this.startPlacing({ group: "sign", kind: "drawn", drawn });
  }

  async chooseTypedSignature(): Promise<void> {
    const text = await askText(this.root, { title: t("pdfcraft.typedTitle"), label: t("pdfcraft.typedName"), ok: t("pdfcraft.ok"), cancel: t("pdfcraft.cancel") });
    if (text?.trim()) this.startPlacing({ group: "sign", kind: "typed", text: text.trim() });
  }

  /** What a tap puts at a point: a note, a mark, a typed signature, or a default-sized version of a box tool. */
  async placeAt(page: number, at: [number, number]): Promise<void> {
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
  }

  /** Puts what is being placed over a box the person dragged (or the default one a tap made). */
  async placeBox(page: number, area: Box, from: [number, number], to: [number, number]): Promise<void> {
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
  }

  async commitComment(page: number, spec: CommentSpec, askContents = false): Promise<void> {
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
  }

  async editComment(page: number, ann: AnnotationInfo): Promise<void> {
    const text = await askText(this.root, { title: t("pdfcraft.editComment"), label: t("pdfcraft.noteLabel"), value: ann.contents ?? "", multiline: true, ok: t("pdfcraft.ok"), cancel: t("pdfcraft.cancel") });
    if (text === null) return;
    await this.run(page, () => this.commit({ op: "setAnnotationContents", page, index: ann.index, text }));
  }

  // the pen: strokes are drawn as a line while the finger is down and added when it lifts
  startStroke(page: number, at: [number, number]): void {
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
  }

  extendStroke(at: [number, number]): void {
    const s = this.stroke;
    if (!s) return;
    const last = s.pts[s.pts.length - 1]!;
    if (s.pts.length > 1 && Math.hypot(at[0] - last[0], at[1] - last[1]) < 0.5) return;
    if (s.pts.length > 1 || at !== last) s.pts.push(at);
    s.el.firstElementChild!.setAttribute("points", s.pts.map(([x, y]) => `${x * this.zoom},${y * this.zoom}`).join(" "));
  }

  async finishStroke(): Promise<void> {
    const s = this.stroke;
    this.stroke = null;
    s?.el.remove();
    if (!s || s.pts.length < 2 || !this.doc) return;
    await this.run(s.page, () => this.commit({ op: "addAnnotation", page: s.page, spec: { type: "ink", strokes: [s.pts], color: [0.85, 0.1, 0.1], width: 2 } }));
  }

  async flattenMarks(): Promise<void> {
    if (!this.doc) return;
    try {
      await this.commit({ op: "flattenFillSign" });
    } catch (e) {
      this.host.notifications.error(t("pdfcraft.editFailed", { message: message(e) }));
      return;
    }
    await this.reloadPages(this.currentIndex());
  }

  /** Name, tooltip and choices of a form field, or its removal. */
  async fieldProperties(page: number, field: FieldInfo): Promise<void> {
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
  }

  // ------------------------------------------------------------------ redaction, page marks, bookmarks, attachments

  /** How many redaction marks waited the last time we looked (the menu shows it). */
  redactCount = 0;

  /** Runs an edit that changes the whole document and shows the result. */
  async wholeDoc(edit: () => Promise<void>): Promise<boolean> {
    try {
      await edit();
    } catch (e) {
      this.host.notifications.error(t("pdfcraft.editFailed", { message: message(e) }));
      return false;
    }
    await this.reloadPages(this.currentIndex());
    return true;
  }

  async redactSelection(): Promise<void> {
    const sel = this.textSel;
    if (!sel || !this.doc) return;
    this.clearTextSelection();
    await this.run(sel.page, () => this.commit({ op: "addRedaction", page: sel.page, boxes: sel.rects }));
    await this.countRedactions();
  }

  async countRedactions(): Promise<number> {
    this.redactCount = (await this.doc?.redactionCount().catch(() => 0)) ?? 0;
    return this.redactCount;
  }

  /** Marks every match of a search for redaction. */
  async redactSearch(): Promise<void> {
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
  }

  async applyRedactions(): Promise<void> {
    const n = await this.countRedactions();
    if (!n) {
      this.host.notifications.info(t("pdfcraft.redactNone"));
      return;
    }
    if (!(await messageDialog(this.root, { title: t("pdfcraft.redactApply", { n }), message: t("pdfcraft.redactConfirm", { n }), ok: t("pdfcraft.ok"), cancel: t("pdfcraft.cancel") }))) return;
    await this.wholeDoc(() => this.commit({ op: "applyRedactions" }));
    await this.countRedactions();
  }

  async clearRedactions(): Promise<void> {
    if (!(await this.countRedactions())) {
      this.host.notifications.info(t("pdfcraft.redactNone"));
      return;
    }
    await this.wholeDoc(() => this.commit({ op: "clearRedactions" }));
    await this.countRedactions();
  }

  async hiddenInfoDialog(): Promise<void> {
    if (!this.doc) return;
    const call = await hiddenDialog(this.root, await this.doc.hiddenInfo());
    if (call) await this.wholeDoc(() => this.commit(call));
  }

  /** A watermark, header and footer or background: ask, then put it on the pages. */
  /** A font picker for a mark's text, starting on the face last chosen. */
  markFont(standard?: string[]): MarkFont {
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
  }

  async pageMark(dialog: (root: HTMLElement, page: number) => Promise<EditCall | null>): Promise<void> {
    if (!this.doc) return;
    const call = await dialog(this.root, this.currentIndex());
    if (call) await this.wholeDoc(() => this.commit(call));
  }

  async bookmarksDialog(): Promise<void> {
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
  }

  async attachmentsDialog(): Promise<void> {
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
  }

  /** A field's own scripts: what it works out, checks, shows and filters as it is used. */
  async fieldScripts(page: number, field: FieldInfo): Promise<void> {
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
  }

  /** Presses a button: runs the action it has for a click, then does what the script asked of the page. */
  async pressButton(page: number, field: FieldInfo): Promise<void> {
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
  }

  async flushScriptOutput(): Promise<void> {
    try {
      const out = await this.doc?.takeJsOutput();
      if (out) await this.handleScriptOutput(out);
    } catch {
      // output is a courtesy; the edit itself has been reported
    }
  }

  /** Shows what scripts said and does what they asked of the page. */
  async handleScriptOutput(out: JsOutput): Promise<void> {
    for (const text of out.alerts.slice(0, 5)) await messageDialog(this.root, { title: t("pdfcraft.formMessage"), message: text, ok: t("pdfcraft.ok") });
    for (const error of out.errors.slice(0, 3)) this.host.notifications.warn(error);
    for (const request of out.requests.slice(0, 5)) await this.doRequest(request);
  }

  goToPage(page: number): void {
    if (page < 0 || page >= this.sizes.length) return;
    this.scroller.scrollTop = Math.max(0, (this.layout.tops[page] ?? GAP) - GAP);
  }

  async doRequest(r: JsRequest): Promise<void> {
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
  }

  /** Prints the document the way the app does (a frame in the browser, the printer service on Android). */
  printDocument(): void {
    this.host.workspace.print?.();
  }

  /** Sends the form's values to a web address, after the person has seen where they go. */
  async submitForm(url: string): Promise<void> {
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
  }

  async protectDialog(): Promise<void> {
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
  }

  async layersDialog(): Promise<void> {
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
  }

  /** Draws every page again without changing the document (a layer was shown or hidden). */
  redrawAll(): void {
    this.gen++;
    for (const slot of this.slots) slot.drawn = null;
    this.scheduleRender();
  }

  async signaturesDialog(): Promise<void> {
    if (!this.doc) return;
    const sigs = await this.doc.signatures();
    const lines = sigs.map((x) => (x.signed ? `${t("pdfcraft.signedBy", { name: x.signer ?? x.field })}: ${x.summary}` : `${x.field}: ${t("pdfcraft.unsigned")}`));
    await formDialog(this.root, { title: t("pdfcraft.signaturesTitle"), ok: t("pdfcraft.ok"), cancel: t("pdfcraft.cancel"), fields: [], note: lines.length ? lines.join("\n") : t("pdfcraft.signaturesNone") });
  }

  async signWithCertificate(): Promise<void> {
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
  }

  /** Signs, then opens the signed file as the document: it is final, so nothing can be edited after. */
  async finishCertificateSign(page: number, box: Box | null, sign: NonNullable<Placing["sign"]>): Promise<void> {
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
  }

  async makeDigitalId(): Promise<void> {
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
  }

  /** Appends every page of the chosen PDF after the last page, then shows the first new one. */
  async pickedPdf(): Promise<void> {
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
  }

  // ------------------------------------------------------------------ editing text

  editSelection(): void {
    const sel = this.sel;
    if (!sel || sel.obj.type !== "text" || this.editing) return;
    this.startEdit(sel.page, sel.obj, sel.obj.view);
  }

  /** Opens the text box over `box` for an existing text object, or for a new one (`obj` null). */
  startEdit(page: number, obj: PageObject | null, box: Box, field?: { value: string; info?: FieldInfo; save: (text: string) => Promise<void> }): void {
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
    const grown = Math.min(Math.max(area.scrollHeight + 4, minH), 360);
    area.style.height = `${grown}px`;
    bar.style.left = `${x0 * z - 2}px`;
    bar.style.top = `${y0 * z - 2 + grown + 4}px`;
    this.editing = { page, obj, box, area, bar, field };
    area.focus();
  }

  cancelEdit(): void {
    if (!this.editing) return;
    this.editing.area.remove();
    this.editing.bar.remove();
    this.editing = null;
  }

  async finishEdit(commit: boolean): Promise<void> {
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
  }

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
    await this.loadPages();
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

  async joinSession(ctx: CollabContext): Promise<void> {
    const base = ctx.seed ? (this.pendingBase ?? (await this.getBytes())) : this.original;
    this.pendingBase = null;
    this.sessionBase = base;
    this.viewOnly = ctx.readOnly;
    // every peer starts from the same file, so the same edits give the same document
    this.doc?.close();
    this.doc = await openPdf(base, { password: this.password, worker: new PdfWorker(), fonts: await pdfFonts() });
    const doc = this.doc;
    this.shared = new PdfLog({ doc: ctx.doc as never, readOnly: ctx.readOnly, blobs: ctx.blobs }, { run: (call) => doc.execute(call), undo: () => doc.execute({ op: "undo" }) }, (change) => this.onSharedChange(change));
    await this.shared.start();
    for (const k of EDIT_BUTTONS) if (this.buttons[k]) this.buttons[k]!.disabled = this.viewOnly;
    if (this.viewOnly) this.setReading(true);
    this.applyMode();
    await this.reloadPages(this.currentIndex());
    await this.refreshHistory();
  }

  leaveSession(): void {
    this.shared?.stop();
    this.shared = null;
    this.sessionBase = null;
    this.viewOnly = false;
    for (const k of EDIT_BUTTONS) if (this.buttons[k]) this.buttons[k]!.disabled = false;
    this.applyMode();
    void this.refreshHistory();
  }

  /** The log changed the document: a lone edit of ours is already on screen, anything else needs a redraw. */
  onSharedChange(change: Change): void {
    if (this.disposed) return;
    if (this.localEdits > 0 && change.undone === 0 && change.applied === 1) return;
    this.edited = true;
    void this.reloadPages(this.currentIndex()).then(() => this.refreshHistory());
  }

  async printableFile(): Promise<{ bytes: Uint8Array; mime: string }> {
    return { bytes: await this.getBytes(), mime: "application/pdf" };
  }

  selection(): unknown {
    return null;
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
    this.closeMenu();
    this.cancelEdit();
    this.cancelRubber();
    this.release(null);
    this.fonts?.dispose();
    this.doc?.close();
    this.doc = null;
    this.root?.remove();
  }
}



export const pdfCraftEditor: EditorModule = {
  create: (host) => new PdfCraftInstance(host),
};
