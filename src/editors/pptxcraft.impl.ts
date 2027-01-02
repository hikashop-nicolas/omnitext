import { unzipSync, strFromU8 } from "fflate";
import { EngineError, deckFontUrls, openDeck, type DeckSession, type Overlay, type SaveFormat, type SelectedShape } from "craftbridge/deck";
import DeckWorker from "craftbridge/deck/worker?worker";
import { scriptFaces } from "./pptxcraft-scripts";
import type { EditorInstance, EditorMountContext, EditorModule, ExportTarget, HostAPI, ViewPosition } from "../core/types";
import { whenReady } from "./ui/position";
import { getLocale, t } from "../i18n";
import { engineUnreachable } from "./ui/engine-offline";
import { messageDialog } from "./ui/dialogs";
import { SlideFonts } from "./pptxcraft-fonts";
import { pictureFor } from "../formats/picture-convert";
import { sniffOle } from "../core/sniff";
import { Inspector, type InspectorHost } from "./pptxcraft-inspector";
import { base64, colorMenu, el, icon, iconButton, overflowRow, popupMenu, unbase64, type IconName } from "./pptxcraft-ui";
import { MIN_ZOOM, MAX_ZOOM, THUMB_W, ensureStyles, message, SHAPE_PRESETS, LAYOUTS, type FormatCaps, type Tool } from "./pptxcraft-shared";
import { commandMethods } from "./pptxcraft-commands";
import { presentMethods } from "./pptxcraft-present";

export { setFontLocale } from "fontshelf"; // the descriptor loads the app's language with it before anything is shown

// The presentation editor on DeckCraft's engine. The engine (wasm, in a worker) owns the document, the undo history and the
// pointer tools; this file draws the chrome around it: the slide, its selection handles and caret, the slide strip, the
// toolbars. Every change is an engine command, so one finished command is one undo step.

/** The commands after which a box's text may be open for typing, or no longer. */
const MODE_COMMANDS = /^(text\.(edit|exit)|edit\.(undo|redo|delete|deselect|selectAll|duplicate)|insert\.|slide\.)/;

/** The commands typing, deleting and pasting send. */
const TYPING = /^(text\.(insert|delete)|edit\.(paste|delete))$/;

/** The keys applyKey acts on with no Ctrl or Command. */
const HELD_KEYS = new Set(["Escape", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "Tab", "Delete", "Backspace", "Enter", "PageUp", "PageDown", "F5"]);

type Key = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "preventDefault" | "stopPropagation">;

export class PptxCraftInstance implements EditorInstance {
  root!: HTMLElement;
  bar!: HTMLElement;
  inspector!: Inspector;
  fonts!: SlideFonts;
  fontsTimer = 0;
  float!: HTMLElement;
  rowText!: HTMLElement;
  rowAll!: HTMLElement;
  barFit!: ReturnType<typeof overflowRow>;
  floatFit!: ReturnType<typeof overflowRow>;
  rowShape!: HTMLElement;
  sideTools!: HTMLElement;
  zoomRange!: HTMLInputElement;
  zoomNum!: HTMLInputElement;
  pointers = new Map<number, { x: number; y: number }>();
  pinch: { dist: number; zoom: number } | null = null;
  ignoreUntilUp = false;
  hadSelection = false;
  hadText = false;
  /** A pinch's first finger tapped the slide, and what that selected is not undone yet. */
  undoingTap = false;
  /** Queued calls that can open or close a box's text: until they end, `ov.text` can't tell what a key means. */
  modeCalls = 0;
  /** Keys pressed meanwhile, handled in order once it can. */
  held: (() => void)[] = [];
  releasing: Promise<void> | null = null;
  side!: HTMLElement;
  stage!: HTMLElement;
  slideEl!: HTMLElement;
  canvas!: HTMLCanvasElement;
  svg!: SVGSVGElement;
  notesWrap!: HTMLElement;
  notes!: HTMLTextAreaElement;
  input!: HTMLTextAreaElement;
  counter!: HTMLElement;
  fileInput!: HTMLInputElement;
  reuseInput!: HTMLInputElement;
  buttons: Record<string, HTMLButtonElement> = {};
  subButtons: Record<string, HTMLButtonElement> = {};

  session: DeckSession | null = null;
  onChange: () => void = () => undefined;
  /** Something changed since the file was opened: before that, a save writes back the file as it came. */
  changed = false;
  disposed = false;
  /** Ends the running slideshow (its document listeners and timers); dispose() calls it. */
  endShow: (() => void) | null = null;
  busyEl: HTMLElement | null = null;
  busyTimer = 0;

  ov: Overlay = { open: false };
  slideW = 960;
  slideH = 540;
  zoom = 1;
  fitting = true;
  dpr = 1;
  renderToken = 0;
  renderedKey = "";
  pendingKey = "";
  lastRenderMs = 0;
  lastRevision = -1;
  chain: Promise<unknown> = Promise.resolve();
  tool: Tool = "select";
  dragging = false;
  pendingDrag: { x: number; y: number; mods: { shift: boolean; alt: boolean; cmd: boolean } } | null = null;
  lastTap = { t: 0, x: 0, y: 0 };
  hoverBusy = false;
  thumbs: HTMLElement[] = [];
  masterMode = false;
  picked = new Set<number>();
  masterItems: { master: number; layout: number }[] = [];
  banner!: HTMLElement;
  masterTools!: HTMLElement;
  thumbObserver?: IntersectionObserver;
  visibleThumbs = new Set<number>();
  thumbDirty = new Set<number>();
  thumbPump = false;
  thumbSlides = 0;
  notesFor = -1;
  resizeObserver: ResizeObserver | null = null;
  barObserver: ResizeObserver | null = null;
  enterAt = 0;
  fontsLoaded = new Set<string>();
  mediaCache = new Map<number, { bytes: Uint8Array; mime: string; name: string } | null>();
  mediaZip: Record<string, Uint8Array> | null = null;
  editMedia: (() => void) | null = null;
  mediaKey = "";
  fileName = "presentation.pptx";
  guides: { vertical: boolean; pos: number }[] = [];
  guidesOn = false;
  pointsMode: number | null = null;
  points: { paths: [number, number][][] } | null = null;
  vertex: { path: number; index: number } | null = null;
  customShows = new Map<string, number[]>();
  showOrder: number[] | null = null;
  showOpts: { loop: boolean; noAnimation: boolean; from: number; to: number } = { loop: false, noAnimation: false, from: 0, to: -1 };
  pickKind: "image" | "video" | "audio" = "image";
  mediaBySize = new Map<number, { bytes: Uint8Array; mime: string; name: string }>();
  hansLikely = false;
  opened: Promise<void> = Promise.resolve();
  original: Uint8Array = new Uint8Array();
  /** A PowerPoint 97-2003 file (.ppt, .pps, .pot) was opened. */
  legacy = false;
  /** What saving the open .ppt or OpenDocument file leaves out, as the engine last reported it. */
  saveLost: string[] = [];
  /** What the save format keeps (null: no limit), from the engine; menus and the inspector offer only that. */
  caps: FormatCaps | null = null;
  lostTimer = 0;
  /** The OpenDocument kind the file was opened as (saved back the same way), or null for PowerPoint. */
  odf: OdfKind | null = null;

  constructor(readonly host: HostAPI) {}

  // ------------------------------------------------------------------ mounting

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    ensureStyles();
    this.onChange = ctx.onChange;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.root = el("div", "ot-px");
    this.root.tabIndex = -1;
    this.bar = el("div", "ot-px-bar");
    this.float = el("div", "ot-px-float");
    this.float.hidden = true;
    this.rowText = el("div", "ot-px-row");
    this.rowShape = el("div", "ot-px-row");
    this.rowAll = el("div", "ot-px-row");
    this.rowAll.append(this.rowText, this.rowShape);
    this.float.append(this.rowAll);
    this.sideTools = el("div", "ot-px-slidebar");
    const body = el("div", "ot-px-body");
    this.side = el("div", "ot-px-side");
    const main = el("div", "ot-px-main");
    this.stage = el("div", "ot-px-stage");
    this.slideEl = el("div", "ot-px-slide");
    this.canvas = el("canvas");
    this.svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    this.svg.setAttribute("class", "ot-px-ov");
    this.slideEl.append(this.canvas, this.svg, this.float);
    this.stage.appendChild(this.slideEl);
    this.notesWrap = el("div", "ot-px-notes");
    this.notesWrap.hidden = true;
    this.notes = el("textarea");
    this.notes.placeholder = t("pptxcraft.notesHint");
    this.notes.setAttribute("aria-label", t("pptxcraft.notes"));
    this.notes.addEventListener("change", () => void this.setNotes());
    this.notesWrap.appendChild(this.notes);
    this.banner = el("div", "ot-px-banner");
    this.banner.hidden = true;
    const bannerLabel = el("span", undefined, t("pptxcraft.masterBanner"));
    const bannerClose = el("button", "btn", t("pptxcraft.closeMaster"));
    bannerClose.type = "button";
    bannerClose.addEventListener("click", () => void this.cmd("view.closeMaster", {}, true));
    this.banner.append(bannerLabel, bannerClose);
    main.append(this.banner, this.stage, this.notesWrap);
    this.fonts = new SlideFonts({
      root: this.root,
      addFont: async (bytes) => {
        const session = this.session;
        if (!session) return false;
        return (await this.enqueue(() => session.addFont(bytes).then(() => true, () => false))) === true;
      },
      used: async () => {
        const session = this.session;
        return (session && (await this.enqueue(() => session.execute<string[]>("font.used", {})))) || [];
      },
      redraw: () => {
        if (this.disposed) return;
        this.invalidateRender();
        this.syncSlides(true);
        void this.enqueue(() => this.refresh());
      },
      confirm: (title, message, ok) => messageDialog(this.root, { title, message, ok, cancel: t("pptxcraft.cancel") }),
    });
    const inspectorHost: InspectorHost = {
      root: this.root,
      fonts: this.fonts,
      run: (id, params, slides) => this.cmd(id, params, slides),
      query: <T>(id: string, params?: unknown): Promise<T | undefined> => {
        const session = this.session;
        return session ? (this.enqueue(() => session.execute<T>(id, params ?? {})) as Promise<T | undefined>) : Promise.resolve(undefined);
      },
      overlay: () => this.ov,
      pointsEditing: () => this.pointsMode,
      vertex: () => this.vertex,
      setEditingPoints: (on) => this.setEditingPoints(on),
      caps: () => this.caps,
    };
    this.inspector = new Inspector(inspectorHost);
    this.inspector.el.hidden = true;
    body.append(this.side, main, this.inspector.el);
    this.input = el("textarea", "ot-px-input");
    this.input.setAttribute("aria-label", t("pptxcraft.typing"));
    this.input.autocapitalize = "off";
    this.input.spellcheck = false;
    this.input.inputMode = "none";
    this.fileInput = el("input");
    this.fileInput.type = "file";
    this.fileInput.accept = "image/*";
    this.fileInput.hidden = true;
    this.fileInput.addEventListener("change", () => void this.pickedPicture());
    this.reuseInput = el("input");
    this.reuseInput.type = "file";
    this.reuseInput.accept = ".pptx,.potx,.ppsx";
    this.reuseInput.hidden = true;
    this.reuseInput.addEventListener("change", () => void this.reuseChosen());
    const bottom = this.buildBottom();
    this.root.append(this.bar, body, bottom, this.input, this.fileInput, this.reuseInput);
    container.appendChild(this.root);
    this.buildBar();
    this.buildFloat();
    this.barFit = overflowRow(this.root, this.bar, () => [...this.bar.children].filter((c) => c !== this.barFit.more) as HTMLElement[], t("pptxcraft.more"));
    this.floatFit = overflowRow(this.root, this.rowAll, () => [...this.rowText.children, ...(this.rowShape.hidden ? [] : [...this.rowShape.children])] as HTMLElement[], t("pptxcraft.more"));
    this.buildSideTools();
    this.side.classList.toggle("closed", window.innerWidth <= 720);
    this.wire();
    this.resizeObserver = new ResizeObserver(() => {
      // Hidden while another document shows: the typing field lets go of the keyboard.
      if (!this.stage.getClientRects().length && document.activeElement === this.input) this.input.blur();
      if (this.fitting) this.fit();
    });
    this.resizeObserver.observe(this.stage);
    this.barObserver = new ResizeObserver(() => this.barFit.layout());
    this.barObserver.observe(this.bar);
    this.original = ctx.bytes ?? new Uint8Array();
    this.legacy = sniffOle(this.original) === "ppt";
    this.odf = odfKind(this.original, ctx.filename ?? "");
    this.fileName = ctx.filename ?? this.fileName;
    this.opened = this.open(this.original, ctx.filename ?? "presentation.pptx");
  }

  beginBusy(): void {
    this.endBusy();
    this.busyTimer = window.setTimeout(() => {
      const box = el("div", "ot-loading");
      box.setAttribute("role", "status");
      box.append(el("span", "ot-loading-spinner"), el("span", "ot-loading-label", t("loading.opening")));
      this.root.querySelector(".ot-px-body")?.appendChild(box);
      this.busyEl = box;
    }, 250);
  }

  endBusy(): void {
    window.clearTimeout(this.busyTimer);
    this.busyEl?.remove();
    this.busyEl = null;
  }

  async open(bytes: Uint8Array, name: string): Promise<void> {
    this.beginBusy();
    try {
      this.session = await openDeck({ worker: new DeckWorker() });
      if (this.disposed) {
        this.session.close();
        return;
      }
      const info = await this.session.load(name, bytes.slice());
      // A .ppt or OpenDocument file has no PresentationML to scan: the engine's .pptx copy has the same text.
      await this.scanFonts(this.legacy || this.odf ? await this.session.save() : bytes);
      await this.convertPictures();
      const format = this.saveFormat();
      if (format) this.caps = (await this.session.execute<FormatCaps>("file.formatCaps", { format }).catch(() => undefined)) ?? null;
      await this.refresh(true);
      if (format) this.checkLost();
      this.fit();
      this.syncSlides();
      void this.fonts.opened(info.missingFonts ?? []);
      const embedded = (await this.session.embeddedFonts().catch(() => [])).filter((f) => f.drawable).map((f) => f.family);
      this.fonts.markDrawable(embedded);
    } catch (e) {
      if (!this.disposed) this.fail(e);
    } finally {
      this.endBusy();
    }
  }

  /**
   * The engine is built without TIFF and WebP decoders: such pictures (old decks, Office's WebP) are converted
   * here and the engine draws the copy, while the file keeps the original. True when something was converted.
   */
  async convertPictures(): Promise<boolean> {
    const session = this.session;
    if (!session) return false;
    type Undecodable = { media: number; embedded?: number; name: string; contentType?: string; data: string };
    const list = (await session.execute("media.undecodable", {}).catch(() => [])) as Undecodable[];
    if (!Array.isArray(list) || !list.length) return false;
    for (const p of list) {
      try {
        // `embedded`: an image inside a WMF/EMF drawing, named by its own type
        const inner = typeof p.embedded === "number";
        const name = inner ? `image${p.embedded}.${p.contentType === "image/webp" ? "webp" : "tif"}` : p.name;
        const pic = await pictureFor(name, unbase64(p.data), ["png", "jpeg"]);
        await session.execute("media.setDisplay", { media: p.media, ...(inner ? { embedded: p.embedded } : {}), data: base64(pic.bytes) });
      } catch {
        // stays an empty frame, as any picture the engine can't read
      }
    }
    return true;
  }

  /** Loads the faces `text` needs the first time it needs them: the engine itself only has Inter. */
  async needFonts(text: string): Promise<void> {
    const session = this.session;
    if (!session) return;
    for (const key of scriptFaces(text, this.hansLikely)) {
      if (this.fontsLoaded.has(key)) continue;
      this.fontsLoaded.add(key);
      try {
        const r = await fetch(deckFontUrls[key]);
        if (!r.ok) throw new Error(`font ${key}: ${r.status}`);
        await session.addFont(new Uint8Array(await r.arrayBuffer()));
      } catch {
        this.fontsLoaded.delete(key);
      }
    }
  }

  /** The slides' own text, read once to see which faces the file needs. */
  async scanFonts(bytes: Uint8Array): Promise<void> {
    try {
      const files = unzipSync(bytes, { filter: (f) => /^ppt\/(slides|notesSlides|charts|diagrams)\/[^/]+\.xml$/.test(f.name) });
      const xml = Object.values(files).map((u) => strFromU8(u)).join("\n");
      this.hansLikely = /lang="zh/i.test(xml) || !/[\u3040-\u30ff]/.test(xml);
      await this.needFonts(xml);
    } catch {
      /* an unreadable archive is the engine's to report */
    }
  }

  fail(e: unknown): void {
    this.slideEl.replaceChildren(el("div", "ot-px-msg", engineUnreachable(e) ? t("notify.engineOffline") : t("pptxcraft.failed", { message: message(e) })));
    this.slideEl.style.cssText = "";
  }

  // ------------------------------------------------------------------ toolbars

  button(name: IconName, title: string, run: () => void, into: HTMLElement = this.bar): HTMLButtonElement {
    const b = iconButton(name, title, run);
    into.appendChild(b);
    return b;
  }

  sepTo(into: HTMLElement): void {
    into.appendChild(el("span", "sep"));
  }

  buildBar(): void {
    const b = this.bar;
    this.buttons.undo = this.button("undo", t("pptxcraft.undo"), () => void this.cmd("edit.undo"));
    this.buttons.redo = this.button("redo", t("pptxcraft.redo"), () => void this.cmd("edit.redo"));
    this.sepTo(b);
    this.buttons.select = this.button("select", t("pptxcraft.select"), () => this.setTool("select"));
    this.buttons.text = this.button("text", t("pptxcraft.textBox"), () => this.setTool("textBox"));
    this.buttons.shapes = this.button("shapes", t("pptxcraft.shapes"), () => this.shapesMenu());
    this.buttons.insert = this.button("insert", t("pptxcraft.insert"), () => this.insertMenu());
    this.sepTo(b);
    this.buttons.newSlide = this.button("slideNew", t("pptxcraft.newSlide"), () => void this.newSlideMenu());
    this.sepTo(b);
    this.buttons.present = this.button("present", t("pptxcraft.present"), () => this.presentMenu());
    this.buttons.notes = this.button("notes", t("pptxcraft.notes"), () => this.toggleNotes());
    this.buttons.find = this.button("search", t("pptxcraft.findReplace"), () => void this.findReplace());
    this.buttons.spell = this.button("spellcheck", t("pptxcraft.spelling"), () => void this.spelling());
    this.buttons.comment = this.button("comment", t("pptxcraft.addComment"), () => void this.addComment());
    this.buttons.accessibility = this.button("accessibility", t("pptxcraft.accessibility"), () => void this.accessibility());
    this.buttons.thesaurus = this.button("thesaurus", t("pptxcraft.thesaurus"), () => void this.thesaurus());
    this.buttons.compare = this.button("compare", t("pptxcraft.compare"), () => void this.compareDeck());
    this.buttons.language = this.button("language", t("pptxcraft.language"), () => void this.proofingLanguage());
    this.buttons.theme = this.button("palette", t("pptxcraft.applyTheme"), () => void this.applyTheme());
    this.buttons.pdf = this.button("download", t("pptxcraft.exportPdf"), () => void this.exportPdf());
    this.buttons.tools = this.button("tools", t("pptxcraft.tools"), () => this.toolsMenu());
  }

  colorButton(into: HTMLElement, name: IconName, title: string, run: (anchor: HTMLButtonElement) => void): HTMLButtonElement {
    const b = this.button(name, title, () => run(b), into);
    const stripe = el("span", "ot-px-stripe");
    stripe.style.background = "var(--muted)";
    b.appendChild(stripe);
    return b;
  }

  buildMasterTools(): void {
    this.masterTools = el("div", "ot-px-slidebar");
    this.button("slideNew", t("pptxcraft.insertLayout"), () => void this.cmd("master.insertLayout", {}, true), this.masterTools);
    this.button("copy", t("pptxcraft.renameLayout"), () => void this.renameLayout(), this.masterTools);
    this.button("trash", t("pptxcraft.deleteLayout"), () => void this.cmd("master.deleteLayout", {}, true), this.masterTools);
  }

  async addSection(): Promise<void> {
    const v = await this.dialog(t("pptxcraft.addSection"), [{ key: "name", label: t("pptxcraft.name"), kind: "text", value: "" }]);
    if (v) await this.cmd("section.add", { name: String(v.name).trim() || undefined, at: this.ov.slide ?? 0 }, true);
  }

  async renameLayout(): Promise<void> {
    const v = await this.dialog(t("pptxcraft.renameLayout"), [{ key: "name", label: t("pptxcraft.name"), kind: "text", value: "" }]);
    if (v && String(v.name).trim()) await this.cmd("master.renameLayout", { name: String(v.name).trim() }, true);
  }

  buildSideTools(): void {
    this.buildMasterTools();
    this.buttons.dupSlide = this.button("copy", t("pptxcraft.duplicateSlide"), () => void this.slideAction("duplicate"), this.sideTools);
    this.buttons.delSlide = this.button("trash", t("pptxcraft.deleteSlide"), () => void this.slideAction("delete"), this.sideTools);
    this.buttons.up = this.button("up", t("pptxcraft.moveUp"), () => void this.slideAction("up"), this.sideTools);
    this.buttons.down = this.button("down", t("pptxcraft.moveDown"), () => void this.slideAction("down"), this.sideTools);
    this.button("insert", t("pptxcraft.addSection"), () => void this.addSection(), this.sideTools);
  }

  buildFloat(): void {
    const s = this.rowText;
    const r = this.rowShape;
    const sb = this.subButtons;
    sb.bold = this.button("bold", t("pptxcraft.bold"), () => void this.cmd("format.bold"), s);
    sb.italic = this.button("italic", t("pptxcraft.italic"), () => void this.cmd("format.italic"), s);
    sb.underline = this.button("underline", t("pptxcraft.underline"), () => void this.cmd("format.underline"), s);
    sb.larger = this.button("larger", t("pptxcraft.larger"), () => void this.cmd("format.grow"), s);
    sb.smaller = this.button("smaller", t("pptxcraft.smaller"), () => void this.cmd("format.shrink"), s);
    sb.textColor = this.colorButton(s, "textColor", t("pptxcraft.textColor"), (a) =>
      colorMenu(this.root, a, { custom: t("pptxcraft.custom") }, (c) => c && void this.cmd("format.color", { color: c })),
    );
    sb.alignLeft = this.button("alignLeft", t("pptxcraft.alignLeft"), () => void this.cmd("format.align", { align: "left" }), s);
    sb.alignCenter = this.button("alignCenter", t("pptxcraft.alignCenter"), () => void this.cmd("format.align", { align: "center" }), s);
    sb.alignRight = this.button("alignRight", t("pptxcraft.alignRight"), () => void this.cmd("format.align", { align: "right" }), s);
    sb.bullets = this.button("bullets", t("pptxcraft.bullets"), () => void this.cmd("format.bullets"), s);
    sb.fill = this.colorButton(r, "fill", t("pptxcraft.fill"), (a) =>
      colorMenu(this.root, a, { none: t("pptxcraft.noFill"), custom: t("pptxcraft.custom") }, (c) => void this.cmd("shape.fill", c ? { color: c } : { none: true })),
    );
    sb.line = this.colorButton(r, "line", t("pptxcraft.outline"), (a) =>
      colorMenu(this.root, a, { none: t("pptxcraft.noLine"), custom: t("pptxcraft.custom") }, (c) => void this.cmd("shape.line", c ? { color: c } : { none: true })),
    );
    sb.toFront = this.button("toFront", t("pptxcraft.toFront"), () => void this.cmd("arrange.bringToFront"), r);
    sb.toBack = this.button("toBack", t("pptxcraft.toBack"), () => void this.cmd("arrange.sendToBack"), r);
    sb.duplicate = this.button("copy", t("pptxcraft.duplicate"), () => void this.cmd("edit.duplicate"), r);
    sb.remove = this.button("trash", t("pptxcraft.delete"), () => void this.cmd("edit.delete"), r);
  }

  buildBottom(): HTMLElement {
    const bottom = el("div", "ot-px-bottom");
    this.button("slides", t("pptxcraft.slides"), () => {
      if (!this.side.classList.toggle("closed")) this.pumpThumbs();
    }, bottom);
    this.button("sliders", t("pptxcraft.inspector"), () => {
      this.inspector.el.hidden = !this.inspector.el.hidden;
      if (!this.inspector.el.hidden) void this.inspector.refresh();
      if (this.fitting) requestAnimationFrame(() => this.fit());
    }, bottom);
    this.buttons.prev = this.button("up", t("pptxcraft.previous"), () => void this.cmd("slide.previous", {}), bottom);
    this.buttons.next = this.button("down", t("pptxcraft.next"), () => void this.cmd("slide.next", {}), bottom);
    this.counter = el("span", "ot-px-count");
    bottom.append(this.counter, el("span", "grow"));
    this.button("fit", t("pptxcraft.fit"), () => this.fit(), bottom);
    this.zoomRange = el("input");
    this.zoomRange.type = "range";
    this.zoomRange.min = String(MIN_ZOOM * 100);
    this.zoomRange.max = String(MAX_ZOOM * 100);
    this.zoomRange.step = "5";
    this.zoomRange.value = "100";
    this.zoomRange.title = t("pptxcraft.zoomLevel");
    this.zoomRange.setAttribute("aria-label", t("pptxcraft.zoomLevel"));
    this.zoomNum = el("input");
    this.zoomNum.type = "number";
    this.zoomNum.min = String(MIN_ZOOM * 100);
    this.zoomNum.max = String(MAX_ZOOM * 100);
    this.zoomNum.value = "100";
    this.zoomNum.setAttribute("aria-label", t("pptxcraft.zoomPercent"));
    this.zoomRange.addEventListener("input", () => this.userZoom(Number(this.zoomRange.value)));
    this.zoomNum.addEventListener("change", () => this.userZoom(Number(this.zoomNum.value)));
    bottom.append(this.zoomRange, this.zoomNum, el("span", "ot-px-pct", "%"));
    return bottom;
  }

  userZoom(percent: number): void {
    if (!Number.isFinite(percent) || percent <= 0) return;
    this.setZoom(percent / 100, false);
  }

  shapesMenu(): void {
    popupMenu(
      this.root,
      this.buttons.shapes,
      SHAPE_PRESETS.filter(([preset]) => !this.caps?.presets || this.caps.presets.includes(preset)).map(([preset, key]) => ({ label: t(`pptxcraft.${key}`), run: () => this.setTool({ shape: preset }) })),
    );
  }

  async newSlideMenu(anchor: HTMLElement = this.buttons.newSlide, at = (this.ov.slide ?? 0) + 1): Promise<void> {
    // The deck's own layouts: decks from LibreOffice and others carry no standard layout types.
    const session = this.session;
    const masters = session ? await this.enqueue(() => session.masters()) : undefined;
    const names = [...new Set((masters ?? []).flatMap((m) => m.layouts.map((l) => l.name)).filter(Boolean))];
    const items = names.length
      ? names.map((layout) => ({ label: layout, run: () => void this.cmd("slide.new", { layout, at }, true) }))
      : LAYOUTS.map(([layout, key]) => ({ label: t(`pptxcraft.${key}`), run: () => void this.cmd("slide.new", { layout, at }, true) }));
    popupMenu(this.root, anchor, items);
  }

  /** The strip's own way to add a slide: a big "+" at the end, a hover "+" between two slides. */
  addSlideButton(cls: string, at: number): HTMLButtonElement {
    const b = el("button", cls);
    b.type = "button";
    b.title = t("pptxcraft.newSlide");
    b.setAttribute("aria-label", t("pptxcraft.newSlide"));
    b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg>';
    b.addEventListener("click", (e) => {
      e.stopPropagation(); // a gap button sits inside a thumbnail row
      void this.newSlideMenu(b, at);
    });
    return b;
  }

  setTool(tool: Tool): void {
    this.tool = tool;
    const session = this.session;
    if (!session) return;
    const kind = tool === "select" ? { kind: "select" as const } : tool === "textBox" ? { kind: "textBox" as const } : { kind: "shape" as const, preset: tool.shape };
    void this.enqueue(() => session.setTool(kind));
    this.updateButtons();
  }

  toggleNotes(): void {
    this.notesWrap.hidden = !this.notesWrap.hidden;
    void this.loadNotes();
    if (this.fitting) requestAnimationFrame(() => this.fit());
  }

  // ------------------------------------------------------------------ the engine, one call at a time

  /** Runs `fn` after everything queued before it; a failure is reported, not left hanging in the chain. */
  enqueue<T>(fn: () => Promise<T>): Promise<T | undefined> {
    const next = this.chain.then(fn, fn).catch((e: unknown) => {
      if (!this.disposed) this.host.notifications.error(t("pptxcraft.editFailed", { message: message(e) }));
      return undefined;
    });
    this.chain = next;
    return next as Promise<T | undefined>;
  }

  /** As enqueue, for a call after which a box's text may be open, or no longer: keys wait for it. */
  enqueueMode<T>(fn: () => Promise<T>): Promise<T | undefined> {
    this.modeCalls++;
    return this.enqueue(async () => {
      try {
        return await fn();
      } finally {
        this.modeCalls--;
      }
    });
  }

  holding(): boolean {
    return this.modeCalls > 0 || this.held.length > 0;
  }

  hold(run: () => void): void {
    this.held.push(run);
    this.releasing ??= (async () => {
      while (this.held.length && !this.disposed) {
        while (this.modeCalls > 0) await this.chain;
        this.held.shift()?.();
      }
      this.held = [];
      this.releasing = null;
    })();
  }

  /** Everything typed or clicked so far has reached the engine. Save waits for it before it takes the document. */
  async commitPending(): Promise<void> {
    await this.opened;
    await this.releasing;
    await this.chain;
  }

  /** Runs an engine command and brings the screen up to date; `slides` also redraws the slide strip. */
  cmd(id: string, params: unknown = {}, slides = false): Promise<unknown> {
    const session = this.session;
    if (!session) return Promise.resolve();
    // Typing is an unsaved change at once, not when the engine gets to it: switching documents meanwhile keeps it.
    if (TYPING.test(id)) this.onChange();
    return (MODE_COMMANDS.test(id) ? this.enqueueMode : this.enqueue).call(this, async () => {
      const typed = (params as { text?: unknown } | null)?.text;
      if (typeof typed === "string") await this.needFonts(typed);
      const r = await session.execute(id, params);
      // Slides reused from another file or pasted in can bring pictures the engine can't decode.
      if ((id === "slide.reuse" || id === "edit.paste") && (await this.convertPictures())) {
        this.invalidateRender();
        slides = true;
      }
      if (slides) this.syncSlides(true);
      await this.refresh();
      return r;
    });
  }

  /** Reads the engine's overlay and updates the slide, selection, buttons and strip. */
  async refresh(initial = false): Promise<void> {
    const session = this.session;
    if (!session || this.disposed) return;
    const ov = await session.overlay();
    if (this.disposed) return;
    const mm = !!ov.target && ov.target.kind !== "slides";
    if (mm !== this.masterMode) {
      this.masterMode = mm;
      this.banner.hidden = !mm;
      this.invalidateRender();
      this.syncSlides(true);
    }
    const slideChanged = ov.slide !== this.ov.slide;
    this.ov = ov;
    if (ov.width && ov.height) {
      if (ov.width !== this.slideW || ov.height !== this.slideH) {
        this.slideW = ov.width;
        this.slideH = ov.height;
        if (this.fitting) this.fit();
      }
    }
    if (!initial && ov.dirty && ov.revision !== undefined && this.lastRevision >= 0 && ov.revision !== this.lastRevision) {
      if (this.masterMode) {
        const at = this.thumbs.findIndex((r) => r.classList.contains("on"));
        if (at >= 0) this.thumbDirty.add(at);
      } else this.thumbDirty.add(ov.slide ?? 0);
      this.pumpThumbs();
      this.changed = true;
      this.onChange();
      window.clearTimeout(this.fontsTimer);
      this.fontsTimer = window.setTimeout(() => void this.fonts.edited(), 800);
      if (this.saveFormat()) {
        window.clearTimeout(this.lostTimer);
        this.lostTimer = window.setTimeout(() => this.checkLost(), 1500);
      }
    }
    if (ov.revision !== undefined) this.lastRevision = ov.revision;
    if (ov.slides !== undefined && ov.slides !== this.thumbSlides) this.syncSlides(true);
    if (this.masterMode) this.markActiveThumb();
    await this.syncPoints();
    if (this.guides.length || this.guidesOn) this.guides = (await session.execute<{ vertical: boolean; pos: number }[]>("guide.list", {}).catch(() => [])) ?? [];
    this.drawOverlay();
    this.updateButtons();
    this.syncEditMedia();
    if (!this.dragging) this.inspector.schedule();
    const mode = ov.text ? "text" : "none";
    if (this.input.inputMode !== mode) {
      this.input.inputMode = mode;
      if (document.activeElement === this.input) this.input.blur();
    }
    this.focusInput();
    const key = `${ov.slide}:${ov.revision}:${this.zoom.toFixed(3)}`;
    if (key !== this.renderedKey || this.pendingKey) void this.renderMain(key);
    if (slideChanged) {
      this.markActiveThumb();
      void this.loadNotes();
    }
  }

  // ------------------------------------------------------------------ drawing

  cssSize(): { w: number; h: number } {
    return { w: Math.max(1, Math.round(this.slideW * this.zoom)), h: Math.max(1, Math.round(this.slideH * this.zoom)) };
  }

  applySize(): void {
    const { w, h } = this.cssSize();
    this.slideEl.style.width = `${w}px`;
    this.slideEl.style.height = `${h}px`;
    this.svg.setAttribute("viewBox", `0 0 ${this.slideW} ${this.slideH}`);
  }

  invalidateRender(): void {
    this.renderToken++;
    this.pendingKey = this.renderedKey = "";
  }

  async renderMain(key: string): Promise<void> {
    const session = this.session;
    if (!session) return;
    if (this.pendingKey === key) return;
    this.pendingKey = key;
    const token = ++this.renderToken;
    const started = performance.now();
    this.applySize();
    try {
      const r = await session.render(this.ov.slide ?? 0, Math.min(this.zoom * this.dpr, 4096 / this.slideW), true);
      if (token !== this.renderToken || this.disposed) return;
      this.canvas.width = r.width;
      this.canvas.height = r.height;
      const px = new Uint8ClampedArray(r.rgba.buffer as ArrayBuffer, r.rgba.byteOffset, r.rgba.byteLength);
      this.canvas.getContext("2d")?.putImageData(new ImageData(px, r.width, r.height), 0, 0);
      this.renderedKey = key;
      this.lastRenderMs = performance.now() - started;
    } catch (e) {
      if (!this.disposed) this.host.notifications.error(t("pptxcraft.editFailed", { message: message(e) }));
    } finally {
      if (token === this.renderToken) this.pendingKey = "";
    }
  }

  svgEl(tag: string, attrs: Record<string, string | number>): SVGElement {
    const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    return e;
  }

  /** While a shape's points are edited, keeps their positions at hand; leaves the mode when the selection moves on. */
  async syncPoints(): Promise<void> {
    const session = this.session;
    if (this.pointsMode === null || !session) return;
    const sel = this.ov.selection ?? [];
    if (sel.length !== 1 || sel[0]!.id !== this.pointsMode) {
      this.pointsMode = null;
      this.points = null;
      this.vertex = null;
      return;
    }
    this.points = (await session.execute<{ paths: [number, number][][] }>("shape.points", { id: this.pointsMode }).catch(() => null)) ?? null;
  }

  async setEditingPoints(on: boolean): Promise<void> {
    const sel = this.ov.selection ?? [];
    if (on && sel.length !== 1) return;
    this.pointsMode = on ? sel[0]!.id : null;
    this.vertex = null;
    this.points = null;
    await this.cmd("shape.editPoints", { on, id: sel[0]?.id });
  }

  drawOverlay(): void {
    const px = 1 / Math.max(this.zoom, 0.01);
    const kids: Element[] = [];
    const accent = "#2a6df4";
    const sel = this.ov.selection ?? [];
    const editing = !!this.ov.text;
    for (const s of sel) {
      const pts = s.corners.map((c) => c.join(",")).join(" ");
      kids.push(this.svgEl("polygon", { points: pts, fill: "none", stroke: accent, "stroke-width": (editing ? 1 : 1.5) * px, "stroke-dasharray": editing ? `${4 * px} ${3 * px}` : s.locked ? `${5 * px} ${3 * px}` : "none" }));
      if (!s.locked && !editing && this.pointsMode !== s.id) this.drawHandles(kids, s, px, accent);
    }
    const cells = this.ov.cells;
    if (cells) kids.push(this.svgEl("rect", { x: cells[0], y: cells[1], width: cells[2], height: cells[3], fill: "rgba(42,109,244,.25)", stroke: accent, "stroke-width": 1.5 * px }));
    for (const g of this.guides) {
      const a = g.vertical ? { x1: g.pos, y1: 0, x2: g.pos, y2: this.slideH } : { x1: 0, y1: g.pos, x2: this.slideW, y2: g.pos };
      kids.push(this.svgEl("line", { ...a, stroke: "#d6409f", "stroke-width": px, "stroke-dasharray": `${6 * px} ${4 * px}` }));
    }
    if (this.pointsMode !== null && this.points) {
      this.points.paths.forEach((path, pi) => {
        path.forEach((pt, i) => {
          const on = this.vertex?.path === pi && this.vertex.index === i;
          kids.push(this.svgEl("rect", { x: pt[0] - 4 * px, y: pt[1] - 4 * px, width: 8 * px, height: 8 * px, fill: on ? accent : "#fff", stroke: accent, "stroke-width": 1.5 * px }));
        });
      });
    }
    const tx = this.ov.text;
    if (tx) {
      for (const r of tx.rects) kids.push(this.svgEl("polygon", { points: r.map((c) => c.join(",")).join(" "), fill: "rgba(42,109,244,.3)" }));
      if (tx.caret) {
        const [a, b] = tx.caret;
        const c = this.svgEl("line", { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: "#111", "stroke-width": 1.6 * px, class: "ot-px-caret" });
        kids.push(c);
      }
    }
    this.svg.replaceChildren(...kids);
    this.placeFloat();
  }

  drawHandles(kids: Element[], s: SelectedShape, px: number, accent: string): void {
    const r = 5 * px;
    if (s.line) {
      for (const p of [s.corners[0], s.corners[2]]) kids.push(this.svgEl("circle", { cx: p[0], cy: p[1], r, fill: "#fff", stroke: accent, "stroke-width": 1.5 * px }));
      return;
    }
    const top = s.handles[1];
    kids.push(this.svgEl("line", { x1: top[0], y1: top[1], x2: s.rotate[0], y2: s.rotate[1], stroke: accent, "stroke-width": 1 * px }));
    kids.push(this.svgEl("circle", { cx: s.rotate[0], cy: s.rotate[1], r, fill: "#fff", stroke: accent, "stroke-width": 1.5 * px }));
    for (const h of s.handles) kids.push(this.svgEl("rect", { x: h[0] - r, y: h[1] - r, width: 2 * r, height: 2 * r, fill: "#fff", stroke: accent, "stroke-width": 1.5 * px }));
  }

  // ------------------------------------------------------------------ zoom

  stageSize(): { w: number; h: number } {
    const cs = getComputedStyle(this.stage);
    const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    return { w: this.stage.clientWidth - padX, h: this.stage.clientHeight - padY };
  }

  fit(): void {
    this.fitting = true;
    const { w, h } = this.stageSize();
    if (w <= 0 || h <= 0) return;
    this.setZoom(Math.min(w / this.slideW, h / this.slideH), true);
  }

  zoomBy(f: number): void {
    this.setZoom(this.zoom * f, false);
  }

  setZoom(z: number, fitting: boolean): void {
    const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
    if (Math.abs(zoom - this.zoom) < 1e-4 && this.renderedKey) return;
    this.zoom = zoom;
    this.fitting = fitting;
    this.zoomRange.value = String(Math.round(zoom * 100));
    this.zoomNum.value = String(Math.round(zoom * 100));
    this.applySize();
    this.drawOverlay();
    this.syncEditMedia();
    if (this.ov.open) void this.renderMain(`${this.ov.slide}:${this.ov.revision}:${this.zoom.toFixed(3)}`);
  }

  // ------------------------------------------------------------------ the slide strip

  resetThumbs(): void {
    this.thumbs = [];
    this.thumbDirty.clear();
    this.visibleThumbs.clear();
    this.thumbObserver?.disconnect();
    if (typeof IntersectionObserver === "undefined") return;
    this.thumbObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const index = Number((entry.target as HTMLElement).dataset.index);
        if (this.thumbs[index] !== entry.target) continue;
        if (entry.isIntersecting) this.visibleThumbs.add(index);
        else this.visibleThumbs.delete(index);
      }
      this.pumpThumbs();
    }, { root: this.side, rootMargin: "150px 0px" });
  }

  addThumb(row: HTMLElement): void {
    const index = this.thumbs.length;
    row.dataset.index = String(index);
    const canvas = row.querySelector("canvas");
    if (canvas) canvas.style.aspectRatio = `${this.slideW} / ${this.slideH}`;
    this.side.appendChild(row);
    this.thumbs.push(row);
    this.thumbDirty.add(index);
    this.thumbObserver?.observe(row);
  }

  syncMasterStrip(): void {
    const session = this.session;
    if (!session) return;
    this.side.replaceChildren(this.masterTools);
    this.resetThumbs();
    this.masterItems = [];
    void this.enqueue(() => session.masters()).then((masters) => {
      if (!this.masterMode || !masters) return;
      masters.forEach((m, mi) => {
        const add = (label: string, layout: number): void => {
          this.masterItems.push({ master: mi, layout });
          if (layout < 0) this.side.appendChild(el("div", "ot-px-mh", m.name));
          const row = el("div", "ot-px-thumb");
          row.append(el("span", undefined, layout < 0 ? "M" : String(layout + 1)));
          const frame = el("div", "frame");
          frame.appendChild(el("canvas"));
          row.appendChild(frame);
          row.title = label;
          row.addEventListener("click", () => void this.cmd("view.slideMaster", layout < 0 ? { master: mi } : { master: mi, layout }));
          this.addThumb(row);
        };
        add(m.name, -1);
        m.layouts.forEach((l, li) => add(l.name, li));
      });
      this.markActiveThumb();
      this.pumpThumbs();
    });
  }

  syncSlides(all = false): void {
    if (this.masterMode) {
      if (all) this.syncMasterStrip();
      return;
    }
    const n = this.ov.slides ?? 0;
    if (all || n !== this.thumbSlides || this.thumbs.length !== n) {
      this.thumbSlides = n;
      this.side.replaceChildren(this.sideTools);
      this.resetThumbs();
      for (let i = 0; i < n; i++) {
        const row = el("div", "ot-px-thumb");
        row.draggable = true;
        row.append(el("span", undefined, String(i + 1)));
        const frame = el("div", "frame");
        frame.appendChild(el("canvas"));
        row.appendChild(frame);
        if (i > 0) {
          const gap = this.addSlideButton("ot-px-ins", i);
          gap.tabIndex = -1; // mouse shortcut; keyboard users have the toolbar button and Ctrl+M
          gap.draggable = false;
          row.appendChild(gap);
        }
        row.addEventListener("click", (e) => this.pickSlide(i, e));
        row.addEventListener("dragstart", (e) => e.dataTransfer?.setData("text/plain", String(i)));
        row.addEventListener("dragover", (e) => {
          e.preventDefault();
          row.classList.add("drop");
        });
        row.addEventListener("dragleave", () => row.classList.remove("drop"));
        row.addEventListener("drop", (e) => {
          e.preventDefault();
          row.classList.remove("drop");
          const from = Number(e.dataTransfer?.getData("text/plain"));
          if (Number.isFinite(from) && from !== i) void this.cmd("slide.move", { from, to: i }, true);
        });
        this.addThumb(row);
      }
      this.side.appendChild(this.addSlideButton("ot-px-addslide", n));
      this.markActiveThumb();
      void this.decorateStrip();
    }
    this.pumpThumbs();
  }

  /** Marks hidden slides and puts the section names in the strip. */
  async decorateStrip(): Promise<void> {
    const session = this.session;
    if (!session || this.masterMode) return;
    const info = await this.enqueue(() => session.execute<{ slides?: { hidden?: boolean }[]; sections?: { name: string; slides: number }[] }>("document.inspect", {}));
    if (!info || this.masterMode) return;
    for (const h of this.side.querySelectorAll(".ot-px-sechead")) h.remove();
    for (const r of this.thumbs) r.classList.remove("sec-start");
    info.slides?.forEach((x, i) => this.thumbs[i]?.classList.toggle("hidden", !!x.hidden));
    let at = 0;
    (info.sections ?? []).forEach((sec, si) => {
      const head = el("div", "ot-px-sechead");
      head.appendChild(el("span", undefined, sec.name));
      const more = el("button", undefined, "\u22EF");
      more.type = "button";
      more.title = t("pptxcraft.section");
      more.setAttribute("aria-label", t("pptxcraft.section"));
      more.addEventListener("click", () => this.sectionMenu(more, si, info.sections?.length ?? 0));
      head.appendChild(more);
      const row = this.thumbs[at];
      if (row) this.side.insertBefore(head, row);
      row?.classList.add("sec-start"); // its gap "+" would cover the header's menu button
      at += sec.slides;
    });
  }

  sectionMenu(anchor: HTMLElement, index: number, count: number): void {
    popupMenu(this.root, anchor, [
      { label: t("pptxcraft.renameSection"), run: () => void this.dialog(t("pptxcraft.renameSection"), [{ key: "name", label: t("pptxcraft.name"), kind: "text", value: "" }]).then((v) => v && String(v.name).trim() && this.cmd("section.rename", { index, name: String(v.name).trim() }, true)) },
      ...(index > 0 ? [{ label: t("pptxcraft.moveUp"), run: () => void this.cmd("section.move", { index, to: index - 1 }, true) }] : []),
      ...(index < count - 1 ? [{ label: t("pptxcraft.moveDown"), run: () => void this.cmd("section.move", { index, to: index + 1 }, true) }] : []),
      { label: t("pptxcraft.removeSection"), run: () => void this.cmd("section.remove", { index }, true) },
      { label: t("pptxcraft.removeSectionSlides"), run: () => void this.cmd("section.remove", { index, slides: true }, true) },
      { label: t("pptxcraft.removeAllSections"), run: () => void this.cmd("section.removeAll", {}, true) },
    ]);
  }

  /** A click on a thumbnail: go there, or with Shift or Ctrl select several. */
  pickSlide(i: number, e: MouseEvent): void {
    const cur = this.ov.slide ?? 0;
    if (e.shiftKey) {
      this.picked = new Set();
      for (let k = Math.min(cur, i); k <= Math.max(cur, i); k++) this.picked.add(k);
      void this.cmd("slide.selectRange", { to: i, from: cur });
    } else if (e.ctrlKey || e.metaKey) {
      if (this.picked.size === 0) this.picked.add(cur);
      if (this.picked.has(i) && this.picked.size > 1) this.picked.delete(i);
      else this.picked.add(i);
      void this.cmd("slide.selectSlides", { indices: [...this.picked] });
    } else {
      this.picked = new Set();
      void this.cmd("slide.go", { index: i });
    }
    this.thumbs.forEach((row, k) => row.classList.toggle("picked", this.picked.has(k)));
  }

  /** The slides a strip action works on: the picked ones, else the current one. */
  targetSlides(): number[] {
    return this.picked.size > 1 ? [...this.picked].sort((a, b) => a - b) : [this.ov.slide ?? 0];
  }

  async slideAction(kind: "delete" | "duplicate" | "up" | "down"): Promise<void> {
    const list = this.targetSlides();
    const n = this.ov.slides ?? 0;
    if (kind === "delete") {
      if (list.length >= n) return;
      for (const i of [...list].reverse()) await this.cmd("slide.delete", { index: i }, true);
    } else if (kind === "duplicate") {
      for (const [k, i] of list.entries()) await this.cmd("slide.duplicate", { index: i + k }, true);
    } else if (kind === "up") {
      if (list[0] === 0) return;
      for (const i of list) await this.cmd("slide.move", { from: i, to: i - 1 }, true);
    } else {
      if ((list[list.length - 1] ?? 0) >= n - 1) return;
      for (const i of [...list].reverse()) await this.cmd("slide.move", { from: i, to: i + 1 }, true);
    }
    this.picked = new Set();
    this.thumbs.forEach((row) => row.classList.remove("picked"));
  }

  markActiveThumb(): void {
    if (this.masterMode) {
      const t0 = this.ov.target;
      const at = this.masterItems.findIndex((x) => x.master === (t0?.master ?? 0) && x.layout === (t0?.kind === "layout" ? (t0.layout ?? 0) : -1));
      this.thumbs.forEach((row, i) => row.classList.toggle("on", i === at));
      return;
    }
    const cur = this.ov.slide ?? 0;
    this.thumbs.forEach((row, i) => row.classList.toggle("on", i === cur));
    this.thumbs[cur]?.scrollIntoView({ block: "nearest" });
  }

  /** Draws the slides whose thumbnail is out of date, the current one first, one at a time so the page stays responsive. */
  pumpThumbs(): void {
    if (this.thumbPump || this.disposed) return;
    this.thumbPump = true;
    const step = async (): Promise<void> => {
      const session = this.session;
      const cur = this.ov.slide ?? 0;
      let next: number | undefined;
      if (!this.side.classList.contains("closed")) {
        for (const i of this.thumbObserver ? this.visibleThumbs : this.thumbDirty) {
          if (!this.thumbDirty.has(i)) continue;
          if (next === undefined || Math.abs(i - cur) < Math.abs(next - cur)) next = i;
        }
      }
      if (!session || next === undefined || this.disposed) {
        this.thumbPump = false;
        return;
      }
      this.thumbDirty.delete(next);
      try {
        const canvas = this.thumbs[next]?.querySelector("canvas");
        if (canvas) {
          const mi = this.masterItems[next];
          const scale = (THUMB_W / this.slideW) * this.dpr;
          const r = await this.enqueue(() => (this.masterMode && mi ? session.renderLayout(mi.master, mi.layout, scale) : session.render(next, scale, false)));
          if (r && canvas.isConnected) {
            canvas.width = r.width;
            canvas.height = r.height;
            const px = new Uint8ClampedArray(r.rgba.buffer as ArrayBuffer, r.rgba.byteOffset, r.rgba.byteLength);
            canvas.getContext("2d")?.putImageData(new ImageData(px, r.width, r.height), 0, 0);
          }
        }
      } catch {
        /* a thumbnail that fails stays as it was */
      }
      setTimeout(() => void step(), 30);
    };
    void step();
  }

  // ------------------------------------------------------------------ notes

  async loadNotes(): Promise<void> {
    const session = this.session;
    if (!session || this.notesWrap.hidden) return;
    const cur = this.ov.slide ?? 0;
    if (cur === this.notesFor) return;
    this.notesFor = cur;
    const info = await this.enqueue(() => session.execute<{ notes?: string | { text?: string } }>("slide.inspect", { index: cur }));
    const n = info?.notes;
    this.notes.value = typeof n === "string" ? n : (n?.text ?? "");
  }

  async setNotes(): Promise<void> {
    await this.cmd("slide.notes", { text: this.notes.value, index: this.ov.slide ?? 0 });
  }

  // ------------------------------------------------------------------ buttons

  updateButtons(): void {
    const ov = this.ov;
    this.buttons.undo.disabled = !ov.canUndo;
    this.buttons.redo.disabled = !ov.canRedo;
    this.buttons.select.classList.toggle("on", this.tool === "select");
    this.buttons.text.classList.toggle("on", this.tool === "textBox");
    this.buttons.shapes.classList.toggle("on", typeof this.tool === "object");
    const n = ov.slides ?? 0;
    const cur = ov.slide ?? 0;
    this.counter.textContent = t("pptxcraft.slideOf", { n: cur + 1, total: n });
    this.counter.dataset.short = `${cur + 1}/${n}`;
    this.buttons.prev.disabled = cur <= 0;
    this.buttons.next.disabled = cur >= n - 1;
    this.buttons.up.disabled = cur <= 0;
    this.buttons.down.disabled = cur >= n - 1;
    this.buttons.delSlide.disabled = n <= 1;
    this.placeFloat();
  }

  /** The tools for the selection, floating over it (under it when there is no room above). */
  placeFloat(): void {
    const ov = this.ov;
    const sel = ov.selection ?? [];
    const has = (sel.length > 0 || !!ov.text) && !this.dragging && !this.pinch && !this.undoingTap;
    this.float.hidden = !has;
    if (!has) return;
    this.rowShape.hidden = !!ov.text;
    this.float.style.maxWidth = `${Math.max(120, this.stage.clientWidth - 8)}px`;
    this.floatFit.layout();
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const o of sel) {
      for (const c of o.corners) {
        x0 = Math.min(x0, c[0]);
        y0 = Math.min(y0, c[1]);
        x1 = Math.max(x1, c[0]);
        y1 = Math.max(y1, c[1]);
      }
    }
    if (!Number.isFinite(x0)) return this.hideFloat();
    const z = this.zoom;
    const w = this.float.offsetWidth;
    const h = this.float.offsetHeight;
    const slide = this.slideEl.getBoundingClientRect();
    const view = this.stage.getBoundingClientRect();
    const left = Math.max(view.left + 4 - slide.left, Math.min(x0 * z, view.right - 4 - w - slide.left));
    this.float.style.left = `${left}px`;
    const above = y0 * z - h - 32;
    const below = y1 * z + 32;
    const room = slide.top + above >= view.top + 4;
    this.float.style.top = `${room ? above : below}px`;
  }

  hideFloat(): void {
    this.float.hidden = true;
  }

  // ------------------------------------------------------------------ pointer

  wire(): void {
    const svg = this.svg;
    svg.addEventListener("pointerdown", (e) => this.onPointerDown(e));
    svg.addEventListener("pointermove", (e) => this.onPointerMove(e));
    svg.addEventListener("pointerup", (e) => this.onPointerUp(e));
    svg.addEventListener("pointercancel", (e) => this.onPointerUp(e));
    svg.addEventListener("contextmenu", (e) => e.preventDefault());
    this.stage.addEventListener(
      "wheel",
      (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        this.zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
      },
      { passive: false },
    );
    this.stage.addEventListener("pointerdown", (e) => {
      if (e.target === this.stage) void this.cmd("edit.deselect");
    });
    this.root.addEventListener("keydown", (e) => this.onKey(e));
    this.input.addEventListener("keydown", (e) => this.onKey(e));
    this.input.addEventListener("beforeinput", (e) => this.onBeforeInput(e));
    this.input.addEventListener("compositionend", (e) => {
      if (e.data) void this.cmd("text.insert", { text: e.data });
      this.input.value = "";
    });
    this.input.addEventListener("paste", (e) => this.onPaste(e));
    this.root.addEventListener("paste", (e) => {
      if (e.target !== this.input) this.onPaste(e);
    });
  }

  point(e: PointerEvent): { x: number; y: number; tol: number } {
    const r = this.slideEl.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * this.slideW;
    const y = ((e.clientY - r.top) / r.height) * this.slideH;
    return { x, y, tol: (e.pointerType === "touch" ? 14 : 6) / this.zoom };
  }

  mods(e: { shiftKey: boolean; altKey: boolean; metaKey: boolean; ctrlKey: boolean }): { shift: boolean; alt: boolean; cmd: boolean } {
    return { shift: e.shiftKey, alt: e.altKey, cmd: e.metaKey || e.ctrlKey };
  }

  onPointerDown(e: PointerEvent): void {
    const session = this.session;
    if (!session) return;
    e.preventDefault();
    this.svg.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) return this.startPinch(session);
    if (this.pointers.size > 2 || this.ignoreUntilUp) return;
    this.focusInput();
    const p = this.point(e);
    const mods = this.mods(e);
    this.dragging = true;
    if (this.pointers.size === 1) {
      this.hadSelection = (this.ov.selection?.length ?? 0) > 0;
      this.hadText = !!this.ov.text;
    }
    this.hideFloat();
    const double = e.pointerType === "touch" && e.timeStamp - this.lastTap.t < 350 && Math.hypot(e.clientX - this.lastTap.x, e.clientY - this.lastTap.y) < 24;
    const kind = e.button === 2 ? "contextClick" : double ? "doubleClick" : e.detail === 2 && e.pointerType !== "touch" ? "doubleClick" : e.detail >= 3 ? "tripleClick" : "down";
    void this.enqueueMode(async () => {
      const hit = (await session.pointer({ kind, x: p.x, y: p.y, tol: p.tol, mods, pressure: e.pointerType === "pen" ? e.pressure : null })) as { vertex?: [number, number] } | null;
      if (this.pointsMode !== null) this.vertex = hit?.vertex ? { path: hit.vertex[0], index: hit.vertex[1] } : null;
      if (!this.undoingTap) await this.refresh();
    });
  }

  onPointerMove(e: PointerEvent): void {
    const session = this.session;
    if (!session) return;
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pinch) return this.movePinch();
    if (this.ignoreUntilUp) return;
    const p = this.point(e);
    if (!this.dragging) {
      if (e.pointerType === "mouse") this.hover(p);
      return;
    }
    const hadPending = this.pendingDrag !== null;
    this.pendingDrag = { x: p.x, y: p.y, mods: this.mods(e) };
    if (hadPending) return;
    void this.enqueue(async () => {
      const d = this.pendingDrag;
      this.pendingDrag = null;
      if (!d) return;
      await session.pointer({ kind: "drag", x: d.x, y: d.y, tol: p.tol, mods: d.mods });
      await this.refreshDuringDrag();
    });
  }

  /** While a shape is dragged the overlay follows it every time; the slide itself is drawn again only when that is quick. */
  async refreshDuringDrag(): Promise<void> {
    if (this.lastRenderMs > 140) {
      const ov = await this.session?.overlay();
      if (ov) {
        this.ov = ov;
        this.drawOverlay();
      }
      return;
    }
    await this.refresh();
  }

  onPointerUp(e: PointerEvent): void {
    this.pointers.delete(e.pointerId);
    if (this.pinch && this.pointers.size < 2) this.pinch = null;
    if (this.pointers.size === 0 && this.ignoreUntilUp) {
      this.ignoreUntilUp = false;
      this.placeFloat();
      return;
    }
    const session = this.session;
    if (!session || !this.dragging || this.ignoreUntilUp) return;
    this.dragging = false;
    const p = this.point(e);
    if (e.pointerType === "touch") this.lastTap = { t: e.timeStamp, x: e.clientX, y: e.clientY };
    void this.enqueueMode(async () => {
      const d = this.pendingDrag;
      this.pendingDrag = null;
      if (d) await session.pointer({ kind: "drag", x: d.x, y: d.y, tol: p.tol, mods: d.mods });
      await session.pointer({ kind: "up", x: p.x, y: p.y, tol: p.tol, mods: this.mods(e) });
      if (this.tool !== "select") {
        this.tool = "select";
        await session.setTool({ kind: "select" });
      }
      await this.refresh();
    });
  }

  /** A second finger turns the touch into a pinch: the gesture the first finger began is ended where it stands. */
  startPinch(session: DeckSession): void {
    const [a, b] = [...this.pointers.values()];
    if (this.dragging) {
      this.dragging = false;
      const pt = { x: a!.x, y: a!.y };
      const r = this.slideEl.getBoundingClientRect();
      const x = ((pt.x - r.left) / r.width) * this.slideW;
      const y = ((pt.y - r.top) / r.height) * this.slideH;
      this.pendingDrag = null;
      this.undoingTap = true;
      void this.enqueueMode(async () => {
        try {
          await session.pointer({ kind: "up", x, y, tol: 6 / this.zoom, mods: { shift: false, alt: false, cmd: false } });
          // A pinch selects nothing: ending the first finger's touch is a tap, which can open a box's text.
          if (!this.hadText) await session.execute("text.exit", {}).catch(() => undefined);
          if (!this.hadSelection) await session.execute("edit.deselect", {});
        } finally {
          this.undoingTap = false;
        }
        await this.refresh();
      });
    }
    this.ignoreUntilUp = true;
    this.pinch = { dist: Math.hypot(a!.x - b!.x, a!.y - b!.y) || 1, zoom: this.zoom };
    this.hideFloat();
  }

  movePinch(): void {
    const pts = [...this.pointers.values()];
    if (!this.pinch || pts.length < 2) return;
    const dist = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y) || 1;
    this.setZoom(this.pinch.zoom * (dist / this.pinch.dist), false);
  }

  hover(p: { x: number; y: number; tol: number }): void {
    const session = this.session;
    if (!session || this.hoverBusy) return;
    this.hoverBusy = true;
    void session
      .hit(p.x, p.y, p.tol)
      .then((h) => {
        const k = h?.kind;
        this.svg.style.cursor =
          k === "resize" ? (["nwse-resize", "ns-resize", "nesw-resize", "ew-resize"][Number(h?.handle ?? 0) % 4] ?? "default")
          : k === "rotate" ? "grab"
          : k === "shape" ? (h?.text ? "text" : "move")
          : k === "frame" ? "move"
          : "default";
      })
      .catch(() => undefined)
      .finally(() => setTimeout(() => (this.hoverBusy = false), 60));
  }

  // ------------------------------------------------------------------ keyboard and text input

  focusInput(): void {
    // A closed or hidden editor must not take the keyboard from the document now shown.
    if (this.disposed || !this.root.isConnected || !this.root.getClientRects().length) return;
    const a = document.activeElement;
    const ours = !a || a === document.body || a === this.input || a === this.root || (a.tagName === "BUTTON" && this.root.contains(a));
    if (ours) this.input.focus({ preventScroll: true });
  }

  onBeforeInput(e: InputEvent): void {
    if (e.isComposing) return;
    const t0 = e.inputType;
    if (this.holding()) {
      const input = { inputType: t0, data: e.data, preventDefault: () => undefined };
      e.preventDefault();
      if (e.data) this.onChange(); // see cmd
      this.hold(() => this.applyInput(input));
      return;
    }
    this.applyInput(e);
  }

  applyInput(e: Pick<InputEvent, "inputType" | "data" | "preventDefault">): void {
    const t0 = e.inputType;
    if (!this.ov.text) {
      e.preventDefault();
      return;
    }
    if ((t0 === "insertText" || t0 === "insertReplacementText") && e.data) void this.cmd("text.insert", { text: e.data });
    else if (t0 === "insertLineBreak" || t0 === "insertParagraph") {
      if (performance.now() - this.enterAt < 300) return e.preventDefault();
      void this.cmd("text.insert", { text: "\n" });
    } else if (t0 === "deleteContentBackward") void this.cmd("text.delete", { dir: "backward" });
    else if (t0 === "deleteContentForward") void this.cmd("text.delete", { dir: "forward" });
    else if (t0 === "deleteWordBackward") void this.cmd("text.delete", { dir: "wordBackward" });
    else if (t0 === "deleteWordForward") void this.cmd("text.delete", { dir: "wordForward" });
    else return;
    e.preventDefault();
    this.input.value = "";
  }

  onPaste(e: ClipboardEvent): void {
    const data = e.clipboardData;
    if (!data) return;
    const image = [...data.items].find((i) => i.kind === "file" && i.type.startsWith("image/"));
    const file = image?.getAsFile();
    if (file) {
      e.preventDefault();
      void file.arrayBuffer().then((b) => this.cmd("insert.picture", { name: file.name || "pasted.png", data: base64(new Uint8Array(b)) }));
      return;
    }
    const text = data.getData("text/plain");
    const html = data.getData("text/html");
    if (!text && !html) return;
    e.preventDefault();
    void this.cmd("edit.paste", { text: text || undefined, html: html || undefined });
  }

  onKey(e: KeyboardEvent): void {
    if (this.disposed || !this.session || !this.root.isConnected || e.defaultPrevented) return;
    const target = e.target as HTMLElement | null;
    if (target && target !== this.input && ["INPUT", "SELECT"].includes(target.tagName)) return;
    if (target && target !== this.input && target.tagName === "TEXTAREA") return;
    if (e.isComposing) return;
    if (!this.holding()) return this.applyKey(e);
    // Plain characters come as input events, held in onBeforeInput; the app's own shortcuts pass.
    const mod = e.metaKey || e.ctrlKey;
    if (mod && !e.altKey ? !/^[zyabiucxdm]$/i.test(e.key) : !HELD_KEYS.has(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    const nothing = (): void => undefined;
    const k: Key = { key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, shiftKey: e.shiftKey, preventDefault: nothing, stopPropagation: nothing };
    this.hold(() => {
      // In a box's text these three come as input events too, which holding the key kept back.
      const word = k.ctrlKey || k.altKey;
      const type = { Backspace: word ? "deleteWordBackward" : "deleteContentBackward", Delete: word ? "deleteWordForward" : "deleteContentForward", Enter: "insertLineBreak" }[k.key];
      if (type && this.ov.text) this.applyInput({ inputType: type, data: null, preventDefault: nothing });
      else this.applyKey(k);
    });
  }

  applyKey(e: Key): void {
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key;
    const editing = !!this.ov.text;
    const stop = (): void => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (mod && !e.altKey) {
      const k = key.toLowerCase();
      if (k === "z") return stop(), void this.cmd(e.shiftKey ? "edit.redo" : "edit.undo");
      if (k === "y") return stop(), void this.cmd("edit.redo");
      if (k === "a") return stop(), void this.cmd(editing ? "text.selectAll" : "edit.selectAll");
      if (k === "b") return stop(), void this.cmd("format.bold");
      if (k === "i") return stop(), void this.cmd("format.italic");
      if (k === "u") return stop(), void this.cmd("format.underline");
      if (k === "c" || k === "x") return stop(), void this.copyOut(k === "x");
      if (k === "d" && !editing) return stop(), void this.cmd("edit.duplicate");
      if (k === "m") return stop(), void this.cmd("slide.new", { at: (this.ov.slide ?? 0) + 1 }, true);
      return;
    }
    if (editing) {
      const move = (to: string): void => {
        stop();
        void this.cmd("text.move", { to, extend: e.shiftKey });
      };
      const word = e.ctrlKey || e.altKey;
      if (key === "Escape") return stop(), void this.cmd("text.exit");
      if (key === "ArrowLeft") return move(word ? "wordLeft" : "left");
      if (key === "ArrowRight") return move(word ? "wordRight" : "right");
      if (key === "ArrowUp") return move("up");
      if (key === "ArrowDown") return move("down");
      if (key === "Home") return move(mod ? "start" : "lineStart");
      if (key === "End") return move(mod ? "end" : "lineEnd");
      if (key === "Tab") return stop(), void this.cmd(e.shiftKey ? "format.outdent" : "format.indent");
      return;
    }
    const nudge = (dx: number, dy: number): void => {
      stop();
      void this.cmd("arrange.nudge", { dx: dx * (e.shiftKey ? 6 : 1), dy: dy * (e.shiftKey ? 6 : 1) });
    };
    const selected = (this.ov.selection?.length ?? 0) > 0;
    if (key === "Delete" || key === "Backspace") return selected ? (stop(), void this.cmd("edit.delete")) : undefined;
    if (key === "Escape") return stop(), void this.cmd("edit.deselect");
    if (key === "Enter" && selected) {
      this.enterAt = performance.now();
      return stop(), void this.cmd("text.edit", { id: this.ov.selection?.[0]?.id });
    }
    if (selected && key === "ArrowLeft") return nudge(-1, 0);
    if (selected && key === "ArrowRight") return nudge(1, 0);
    if (selected && key === "ArrowUp") return nudge(0, -1);
    if (selected && key === "ArrowDown") return nudge(0, 1);
    if (key === "PageUp" || key === "ArrowLeft" || key === "ArrowUp") return stop(), void this.cmd("slide.previous", {});
    if (key === "PageDown" || key === "ArrowRight" || key === "ArrowDown") return stop(), void this.cmd("slide.next", {});
    if (key === "Home") return stop(), void this.cmd("slide.first", {});
    if (key === "End") return stop(), void this.cmd("slide.last", {});
    if (key === "F5") return stop(), void this.present();
  }

  /** Copy or cut: the engine's copy goes to the system clipboard as plain text. */
  async copyOut(cut: boolean): Promise<void> {
    const r = (await this.cmd(cut ? "edit.cut" : "edit.copy", {})) as { text?: string } | undefined;
    if (r?.text) await navigator.clipboard?.writeText(r.text).catch(() => undefined);
  }

  /** The slides for the printer; the live surface is one slide among the editor's bars. */
  async printableFile(): Promise<{ bytes: Uint8Array; mime: string } | null> {
    const session = this.session;
    const bytes = session && (await this.enqueue(() => session.exportPdf({ format: "pdf", layout: "slides", perPage: 1, includeHidden: false })));
    return bytes ? { bytes, mime: "application/pdf" } : null;
  }

  exports(): ExportTarget[] {
    const index = this.ov.slide ?? 0;
    const pptx: ExportTarget[] = this.saveFormat()
      ? [{ label: "PowerPoint (.pptx)", ext: ".pptx", mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", build: () => this.pptxBytes() }]
      : [];
    return [
      ...pptx,
      { label: "PDF", ext: ".pdf", mime: "application/pdf", build: () => this.pdfBytes() },
      { label: t("pptxcraft.exportPng"), ext: ".png", mime: "image/png", suffix: `-${index + 1}`, build: () => this.pngBytes(index) },
    ];
  }

  /** Puts a play button over each audio and video of a slide; the media plays in place, in mediaplay's player (or a bare element in another window). Returns what removes them. */
  async mountMedia(
    host: HTMLElement,
    index: number,
    place: (box: number[]) => { left: number; top: number; w: number; h: number },
    o: { autoplay: boolean; doc?: Document },
  ): Promise<() => void> {
    const doc = o.doc ?? document;
    const shapes = await this.mediaShapes(index);
    const undo: (() => void)[] = [];
    for (const sh of shapes) {
      const r = place(sh.box);
      const slot = doc.createElement("div");
      slot.dataset.pxMedia = "1";
      slot.style.cssText = `position:absolute;pointer-events:none;left:${r.left}px;top:${r.top}px;width:${r.w}px;height:${r.h}px`;
      const btn = doc.createElement("button");
      btn.style.cssText = "position:absolute;left:50%;top:50%;width:56px;height:56px;margin:-28px 0 0 -28px;border-radius:50%;border:0;background:rgba(0,0,0,.6);color:#fff;font-size:24px;line-height:56px;padding:0 0 0 4px;cursor:pointer;pointer-events:auto";
      btn.type = "button";
      btn.textContent = "\u25B6";
      btn.setAttribute("aria-label", t("pptxcraft.playMedia"));
      slot.appendChild(btn);
      host.appendChild(slot);
      let stop: (() => void) | null = null;
      const start = async (): Promise<void> => {
        btn.remove();
        const m = await this.mediaBytes(sh);
        if (!m) {
          this.host.notifications.error(t("pptxcraft.mediaMissing"));
          return;
        }
        slot.style.pointerEvents = "auto";
        slot.style.background = "#000";
        const mime = m.mime || (sh.video ? "video/mp4" : "audio/mpeg");
        if (doc === document) {
          const { createMediaPlayer, setLocale } = await import("mediaplay");
          await setLocale(getLocale());
          const handle = createMediaPlayer(slot, { bytes: m.bytes, mime, filename: m.name }, { embedded: true, controls: "native", thumbnails: false, scope: false, onError: (msg) => this.host.notifications.error(msg) });
          const el = handle.getMediaElement();
          if (el) {
            el.loop = sh.loop;
            void el.play().catch(() => undefined);
          }
          stop = () => handle.destroy();
        } else {
          const v = doc.createElement(sh.video ? "video" : "audio") as HTMLMediaElement;
          const url = URL.createObjectURL(new Blob([m.bytes as BlobPart], { type: mime }));
          v.src = url;
          v.controls = true;
          v.loop = sh.loop;
          v.style.cssText = "width:100%;height:100%";
          slot.appendChild(v);
          void v.play().catch(() => undefined);
          stop = () => {
            v.pause();
            URL.revokeObjectURL(url);
          };
        }
      };
      btn.addEventListener("click", () => void start());
      undo.push(() => {
        stop?.();
        slot.remove();
      });
      if (o.autoplay && sh.autoplay) void start();
    }
    return () => undo.forEach((f) => f());
  }

  // ------------------------------------------------------------------ EditorInstance

  getText(): string {
    return "";
  }

  async getBytes(): Promise<Uint8Array> {
    // The last edits count as changes only once the engine has them.
    await this.commitPending();
    const session = this.session;
    if (!session || (!this.changed && this.original.length)) return this.original;
    const format = this.saveFormat();
    if (!format) return session.save();
    const r = await session.saveReport(format);
    this.saveLost = r.lost;
    return r.bytes;
  }

  /** The format the open file saves back in when it isn't .pptx: .ppt or an OpenDocument kind. */
  saveFormat(): SaveFormat | null {
    return this.legacy ? "ppt" : this.odf;
  }

  /** Asks the engine what saving would leave out, for saveWarnings(). */
  checkLost(): void {
    const session = this.session;
    const format = this.saveFormat();
    if (!session || this.disposed || !format) return;
    this.chain = this.chain
      .then(() => session.saveReport(format))
      .then((r) => {
        this.saveLost = r.lost;
      })
      .catch(() => undefined);
  }

  /** The engine's loss lines, translated where known. */
  saveWarnings(): string[] {
    if (!this.saveFormat()) return [];
    const known: Record<string, string> = {
      "shapes on slide layouts": t("pptxcraft.pptLostLayoutShapes"),
      "transitions a .ppt file has no effect for": t("pptxcraft.pptLostTransitions"),
      "transition sounds": t("pptxcraft.pptLostTransitionSounds"),
      animations: t("pptxcraft.pptLostAnimations"),
      "turned or flipped tables (written upright)": t("pptxcraft.pptLostTurnedTables"),
      "table styles (cells keep their own fill and borders)": t("pptxcraft.pptLostTableStyles"),
      "embedded objects without a picture": t("pptxcraft.pptLostEmbeds"),
      "3-D models": t("pptxcraft.pptLost3d"),
      charts: t("pptxcraft.pptLostCharts"),
      "audio and video": t("pptxcraft.pptLostMedia"),
      "ink drawings": t("pptxcraft.pptLostInk"),
      "freeform shapes (written as their bounding box)": t("pptxcraft.pptLostFreeforms"),
      "pictures in a format a .ppt file can't hold (GIF, WebP, SVG)": t("pptxcraft.pptLostPictureFormats"),
      "pattern fills (written as their foreground colour)": t("pptxcraft.pptLostPatterns"),
      "gradients with more than three colours (written with their end colours)": t("pptxcraft.pptLostGradients"),
      "slide transitions this format has no form for": t("pptxcraft.odpLostTransitions"),
      "some transition directions and variants": t("pptxcraft.odpLostTransitionOptions"),
      "click actions that run a custom show or play media": t("pptxcraft.odpLostShowActions"),
      "animation effects this format has no form for": t("pptxcraft.odpLostEffects"),
      "text links that are not web links or slide jumps": t("pptxcraft.odpLostTextLinks"),
      "chart types this format has no form for, 3D models and embedded objects (saved as pictures)": t("pptxcraft.odpLostObjects"),
      "shapes with missing pictures or media": t("pptxcraft.odpLostMissing"),
      "mouse-over actions on text": t("pptxcraft.odpLostTextHover"),
    };
    return this.saveLost.map((l) => known[l] ?? l);
  }

  /** A .ppt or OpenDocument file opened here exports as .pptx too. */
  private async pptxBytes(): Promise<Uint8Array> {
    await this.commitPending();
    if (!this.session) return this.original;
    const r = await this.session.saveReport("pptx");
    // Tells what the .pptx copy changes, such as a LibreOffice transition saved as its nearest one.
    const known: Record<string, string> = { "LibreOffice transitions this format has no form for (saved as the nearest one)": t("pptxcraft.pptxNearestTransitions") };
    if (r.lost.length && !this.disposed) this.host.notifications.warn(r.lost.map((l) => known[l] ?? l).join(" · "));
    return r.bytes;
  }

  selection(): unknown {
    return { slide: this.ov.slide ?? 0 };
  }

  getPosition(): ViewPosition | null {
    return this.ov.open && this.ov.slide !== undefined ? { slide: this.ov.slide } : null;
  }

  setPosition(pos: ViewPosition): void {
    const slide = typeof pos.slide === "number" ? pos.slide : -1;
    if (slide < 1) return; // the first slide is where a deck opens anyway
    whenReady(() => !!this.session && (this.ov.slides ?? 0) > slide, () => void this.cmd("slide.go", { index: slide }), () => this.disposed);
  }

  focus(): void {
    if (!this.disposed) this.input.focus({ preventScroll: true });
  }

  dispose(): void {
    this.thumbObserver?.disconnect();
    this.disposed = true;
    // Lets go of the soft keyboard before the next document opens.
    this.input?.blur();
    this.endShow?.();
    this.endBusy();
    this.resizeObserver?.disconnect();
    this.barObserver?.disconnect();
    this.barFit?.close();
    this.floatFit?.close();
    this.editMedia?.();
    this.inspector.dispose();
    window.clearTimeout(this.fontsTimer);
    window.clearTimeout(this.lostTimer);
    this.fonts?.dispose();
    this.session?.close();
    this.session = null;
    this.root?.remove();
  }
}

Object.assign(PptxCraftInstance.prototype, commandMethods);
Object.assign(PptxCraftInstance.prototype, presentMethods);

export const pptxCraftEditor: EditorModule = {
  create: (host) => new PptxCraftInstance(host),
};

// the engine's own error type, for the notification text of a failed open
void EngineError;
void icon;

/** How an OpenDocument presentation is saved: a package (.odp), a template package (.otp) or one flat XML file (.fodp). */
export type OdfKind = "odp" | "otp" | "fodp";

/** The OpenDocument kind of a presentation's bytes (the zip's mimetype, or a flat document's root), else null. */
export function odfKind(bytes: Uint8Array, name: string): OdfKind | null {
  const head = new TextDecoder().decode(bytes.subarray(0, 120));
  if (head.startsWith("PK") && head.includes("mimetypeapplication/vnd.oasis.opendocument.presentation")) {
    return head.includes("presentation-template") ? "otp" : "odp";
  }
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const xml = zip ? "" : new TextDecoder().decode(bytes.subarray(0, 16384));
  if (/<office:document\s[^>]*office:mimetype="application\/vnd\.oasis\.opendocument\.presentation(-template)?"/.test(xml)) return "fodp";
  // Old packages without a mimetype entry: go by the name.
  const ext = /\.(odp|otp|fodp)$/i.exec(name)?.[1].toLowerCase();
  if (!ext || (zip && ext === "fodp") || (!zip && ext !== "fodp")) return null;
  return ext as OdfKind;
}
