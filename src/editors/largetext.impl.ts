// A text file too large to hold, shown and edited straight from the file: an index of line starts
// is built in one pass, only the lines on screen are read, and a tap or a key opens the lines around
// that spot in a text editor, which follows the reader as they scroll. Edits are kept as pieces over
// the file (core/piece-doc); Save writes the pieces out without building the whole file in memory.
import { redoDepth, undoDepth } from "@codemirror/commands";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { oneDark } from "@codemirror/theme-one-dark";
import { basicSetup } from "codemirror";
import { indexLines, readLines, type LineIndex } from "../core/line-index";
import { detectLineBreak, PieceDoc, type PieceEdits } from "../core/piece-doc";
import type { EditorInstance, EditorModule, EditorMountContext, HostAPI } from "../core/types";
import { t } from "../i18n";
import { phrases, prefersDark } from "./codemirror.impl";
import { clampZoom, followZoom, iconButton, listenZoomGestures, savedZoom, storeZoom, ZoomBar } from "./text-zoom";
import { CODE_FONT, followFont, FontButton } from "./text-font";

/** Browsers cap an element's height (Chrome near 33 million px); taller files scroll proportionally. */
const MAX_HEIGHT = 8_000_000;
const MARGIN = 60;
/** Lines opened for editing around the spot: before and after it, within a byte budget. */
const EDIT_BEFORE = 300;
const EDIT_AFTER = 700;
const EDIT_BYTES = 8 * 1024 * 1024;
/** Scrolled this many lines from an end of the open lines, the editor moves on to the next ones. */
const SLIDE_AT = 40;
const STYLE_ID = "ot-lt-style";
const SEARCH_ICON = '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>';

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = `
    .ot-lt { --ot-lt-font:calc(13px * var(--ot-zoom, 1)); height:100%; display:flex; flex-direction:column; background:var(--canvas); color:var(--text); }
    .ot-lt-bar { display:flex; gap:8px; align-items:center; padding:6px 12px; border-top:1px solid var(--border); font-size:13px; color:var(--muted); }
    .ot-lt-bar[hidden], .ot-lt-note[hidden], .ot-lt-scroll[hidden], .ot-lt-edit[hidden] { display:none; }
    .ot-lt-bar input { font:inherit; padding:4px 8px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text); flex:1; min-width:0; max-width:320px; }
    .ot-lt-btn { font:inherit; font-size:12px; padding:4px 12px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text); cursor:pointer; }
    .ot-lt-btn:hover { border-color:var(--accent); }
    .ot-lt-note { padding:6px 12px; font-size:12px; color:var(--muted); border-bottom:1px solid var(--border); }
    .ot-lt-scroll { flex:1; min-height:0; overflow:auto; outline:none; font:var(--ot-lt-font)/1.5 ${CODE_FONT}; cursor:text; }
    .ot-lt-win { position:sticky; top:0; width:max-content; min-width:100%; overflow:clip; }
    .ot-lt-line { display:flex; white-space:pre; }
    .ot-lt-num { position:sticky; left:0; flex:0 0 auto; box-sizing:content-box; text-align:right; padding:0 12px 0 8px; color:var(--muted); background:var(--canvas); user-select:none; }
    .ot-lt-text { flex:1; padding-right:16px; }
    .ot-lt-hit, .ot-lt-cur { background:color-mix(in srgb, var(--accent) 14%, transparent); }
    .ot-lt-hit .ot-lt-num, .ot-lt-cur .ot-lt-num { background:color-mix(in srgb, var(--accent) 14%, var(--canvas)); }
    .ot-lt-text mark { background:color-mix(in srgb, var(--accent) 40%, transparent); color:inherit; border-radius:2px; }
    .ot-lt-edit { flex:1; min-height:0; display:flex; flex-direction:column; }
    .ot-lt-edit .cm-editor { flex:1; min-height:0; font-size:var(--ot-lt-font); }
    .ot-lt-edit .cm-scroller { font-family:${CODE_FONT}; line-height:1.5; }
  `;
  document.head.append(s);
}

const button = (label: string, run: () => void): HTMLButtonElement => {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "ot-lt-btn";
  b.textContent = label;
  b.addEventListener("click", run);
  return b;
};

/** The lines open for editing: document lines [from, to) as they were when last put back. */
interface EditWindow {
  from: number;
  to: number;
  text: string;
  view: EditorView;
  /** The document's version and these lines' text when they were opened. */
  base: unknown;
  baseText: string;
}

/** Where the editor opens: the caret's column (or a selection's length), and the line's height on screen. */
interface OpenAt {
  typed?: string;
  column?: number;
  select?: number;
  y?: number;
  focus?: boolean;
}

class LargeTextInstance implements EditorInstance {
  private blob: Blob = new Blob([]);
  private index: LineIndex | null = null;
  private doc: PieceDoc | null = null;
  private ctx: EditorMountContext | null = null;
  private root: HTMLElement | null = null;
  private scroll!: HTMLElement;
  private win!: HTMLElement;
  private spacer!: HTMLElement;
  private note!: HTMLElement;
  private bar!: HTMLElement;
  private input!: HTMLInputElement;
  private found!: HTMLElement;
  private editHost!: HTMLElement;
  private window: EditWindow | null = null;
  private opening = false;
  private sliding = false;
  /** Keys typed while the editor opens, inserted once it is there. */
  private typedAhead = "";
  /** A tap or key while the file is still being read: where to open once it is. */
  private pendingOpen: { line: number; at: OpenAt } | null = null;
  private lineHeight = 20;
  private top = 0;
  private cursor = -1;
  private scaled = false;
  private height = 0;
  private placed = -1;
  private cache: { from: number; lines: string[] } | null = null;
  private fetching = 0;
  private hit = -1;
  private hitNeedle = "";
  private searching = 0;
  private disposed = false;
  private resize: ResizeObserver | null = null;
  /** The document's version when last saved, or as read from the file. */
  private savedVersion: unknown = null;
  private zoom = savedZoom();
  private zoomBar: ZoomBar | null = null;
  private follow = (z: number): void => this.setZoom(z);
  private unfollow = followZoom(this.follow);
  private unfollowFont = followFont("code", () => this.fontChanged());
  private font: FontButton | null = null;

  constructor(private readonly host: HostAPI) {}

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    ensureStyles();
    this.ctx = ctx;
    this.blob = ctx.blob ?? new Blob([(ctx.bytes ?? new Uint8Array()) as BlobPart]);
    const root = document.createElement("div");
    root.className = "ot-lt";
    root.style.setProperty("--ot-zoom", String(this.zoom / 100));
    this.bar = document.createElement("div");
    this.bar.className = "ot-lt-bar";
    this.bar.hidden = true;
    this.input = document.createElement("input");
    this.input.type = "search";
    this.input.placeholder = t("large.find");
    this.input.setAttribute("aria-label", t("large.find"));
    this.found = document.createElement("span");
    this.found.setAttribute("role", "status");
    this.bar.append(this.input, button(t("large.next"), () => void this.findNext()), this.found, button(t("large.close"), () => this.closeFind()));
    this.note = document.createElement("div");
    this.note.className = "ot-lt-note";
    this.note.setAttribute("role", "status");
    this.scroll = document.createElement("div");
    this.scroll.className = "ot-lt-scroll";
    this.scroll.tabIndex = 0;
    this.win = document.createElement("div");
    this.win.className = "ot-lt-win";
    this.spacer = document.createElement("div");
    this.scroll.append(this.win, this.spacer);
    this.editHost = document.createElement("div");
    this.editHost.className = "ot-lt-edit";
    this.editHost.hidden = true;
    // The find bar sits at the bottom, just above the search button, as the code editor's does.
    root.append(this.note, this.scroll, this.editHost, this.bar);
    container.append(root);
    this.root = root;
    this.measure();

    this.font = new FontButton("code", root);
    this.zoomBar = new ZoomBar({
      wrap: root,
      font: this.font.el,
      lead: [iconButton(SEARCH_ICON, t("code.search"), () => (this.bar.hidden ? this.openFind() : this.closeFind()))],
      zoom: this.zoom,
      onInput: (z) => this.setZoom(z),
      onCommit: () => storeZoom(this.zoom, this.follow),
      onFullscreen: () => {
        this.layout();
        this.window?.view.requestMeasure();
      },
    });
    listenZoomGestures<{ line: number }>(this.scroll, {
      zoom: () => this.zoom,
      anchor: (_x, y) => ({ line: this.firstShown + (y - this.scroll.getBoundingClientRect().top) / this.lineHeight }),
      apply: (z, a, _from, y) => {
        this.setZoom(z);
        if (a) this.setTop(a.line - (y - this.scroll.getBoundingClientRect().top) / this.lineHeight);
      },
      commit: () => storeZoom(this.zoom, this.follow),
    });

    this.scroll.addEventListener("scroll", () => this.onScroll());
    this.scroll.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
    this.win.addEventListener("click", (e) => this.onClick(e));
    root.addEventListener("keydown", (e) => this.onKey(e));
    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        void this.findNext();
      } else if (e.key === "Escape") {
        e.preventDefault();
        this.closeFind();
      }
    });
    this.resize = new ResizeObserver(() => this.layout());
    this.resize.observe(this.scroll);
    this.load(this.blob);
  }

  statusItems(): HTMLElement | null {
    return this.zoomBar?.el ?? null;
  }

  /** Indexes `blob` and shows it as the document, the lines drawn as soon as they are known. */
  private load(blob: Blob): void {
    this.blob = blob;
    this.doc = null;
    this.cache = null;
    this.note.hidden = false;
    this.note.textContent = t("status.largeTextReading", { percent: "0" });
    void indexLines(blob, async (index) => {
      if (this.disposed || this.blob !== blob) return false;
      this.index = index;
      this.note.textContent = t("status.largeTextReading", { percent: String(Math.floor((index.scanned / Math.max(1, blob.size)) * 100)) });
      this.layout();
      await new Promise((r) => setTimeout(r, 0));
      return !this.disposed && this.blob === blob;
    }).then(async (index) => {
      if (!index || this.disposed || this.blob !== blob) return;
      this.doc = new PieceDoc(blob, index, await detectLineBreak(blob, index));
      this.savedVersion = this.doc.version;
      this.note.hidden = true;
      this.cache = null; // lines drawn while indexing came from the file alone
      // Crash recovery: the edits go back over the file they were made on, or not at all.
      const edits = this.ctx?.restoreEdits as PieceEdits | undefined;
      if (edits && this.ctx) {
        this.ctx.restoreEdits = undefined;
        if (this.doc.restoreEdits(edits)) this.ctx.onChange();
        else {
          this.host.notifications.error(t("large.recoverChanged", { name: this.ctx.filename ?? "" }));
          this.ctx.restoreFailed?.();
        }
      }
      this.layout();
      const pending = this.pendingOpen;
      this.pendingOpen = null;
      if (pending && this.editable) void this.openEdit(pending.line, { ...pending.at, y: this.offsetOf(pending.line) });
    });
  }

  /** Editable once the file is read: what is asked meanwhile waits for it. */
  private get willEdit(): boolean {
    return !this.ctx?.readOnly;
  }

  private get editable(): boolean {
    return !!this.doc && !this.ctx?.readOnly;
  }

  private get total(): number {
    return this.doc?.lines ?? this.index?.lines ?? 0;
  }

  private get visible(): number {
    return Math.max(1, Math.ceil(this.scroll.clientHeight / this.lineHeight));
  }

  /** The line drawn at the top edge (past the height cap, lines are drawn from a whole line). */
  private get firstShown(): number {
    return this.scaled ? Math.floor(this.top) : this.top;
  }

  /** The highest top line: the last line sits at the bottom of the view. */
  private get maxTop(): number {
    return Math.max(0, this.total - Math.floor(this.scroll.clientHeight / this.lineHeight));
  }

  /** A line's height at the current text size. */
  private measure(): void {
    const probe = document.createElement("div");
    probe.className = "ot-lt-line";
    probe.textContent = "0";
    this.win.append(probe);
    this.lineHeight = probe.getBoundingClientRect().height || 20;
    probe.remove();
  }

  private setZoom(zoom: number): void {
    const z = clampZoom(zoom);
    if (z === this.zoom || !this.root) return;
    this.zoom = z;
    this.zoomBar?.show(z);
    this.root.style.setProperty("--ot-zoom", String(z / 100));
    this.window?.view.requestMeasure();
    if (this.scroll.hidden) return;
    this.measure();
    this.layout();
    this.setTop(this.top);
  }

  private fontChanged(): void {
    if (!this.root) return;
    this.window?.view.requestMeasure();
    if (this.scroll.hidden) return;
    this.measure();
    this.layout();
    this.setTop(this.top);
  }

  private layout(): void {
    if (this.disposed || this.scroll.hidden) return;
    const view = this.scroll.clientHeight;
    const full = this.total * this.lineHeight;
    this.scaled = full > MAX_HEIGHT;
    this.height = Math.min(full, MAX_HEIGHT);
    this.win.style.height = `${view}px`;
    this.spacer.style.height = `${Math.max(0, this.height - view)}px`;
    this.render();
  }

  private scrollFor(top: number): number {
    if (!this.scaled) return top * this.lineHeight;
    return (top / Math.max(1, this.maxTop)) * Math.max(0, this.height - this.scroll.clientHeight);
  }

  private onScroll(): void {
    // Our own scroll lands where setTop put it; anything else (the scrollbar, a touch) sets the top.
    if (Math.abs(this.scroll.scrollTop - this.placed) >= 1) {
      const y = this.scroll.scrollTop;
      this.top = this.scaled ? (y / Math.max(1, this.height - this.scroll.clientHeight)) * this.maxTop : y / this.lineHeight;
      this.placed = -1;
    }
    this.render();
  }

  private setTop(top: number): void {
    this.top = Math.min(Math.max(0, top), this.maxTop);
    this.placed = this.scrollFor(this.top);
    this.scroll.scrollTop = this.placed;
    this.render();
  }

  private onWheel(e: WheelEvent): void {
    // Past the height cap a pixel is many lines: the wheel moves by lines instead.
    if (e.ctrlKey || !this.scaled || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault();
    const lines = e.deltaMode === 1 ? e.deltaY : e.deltaMode === 2 ? e.deltaY * this.visible : e.deltaY / this.lineHeight;
    this.setTop(this.top + lines);
  }

  private lineAt(e: MouseEvent): number {
    const row = (e.target as HTMLElement).closest<HTMLElement>(".ot-lt-line");
    return row ? Number(row.dataset.line ?? -1) : -1;
  }

  /** The column under a click: within the line's text, at its end past it, at its start on the number. */
  private columnAt(e: MouseEvent, row: HTMLElement): number {
    const text = row.querySelector<HTMLElement>(".ot-lt-text");
    if (!text || (e.target as HTMLElement).closest(".ot-lt-num")) return 0;
    const d = document as Document & {
      caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null;
      caretRangeFromPoint?(x: number, y: number): Range | null;
    };
    const p = d.caretPositionFromPoint?.(e.clientX, e.clientY);
    const r = p ? null : d.caretRangeFromPoint?.(e.clientX, e.clientY);
    const node = p?.offsetNode ?? r?.startContainer;
    const offset = p?.offset ?? r?.startOffset ?? 0;
    if (!node || !text.contains(node)) return Number.MAX_SAFE_INTEGER;
    // The text can be split by a search match: count the pieces before the one hit.
    let column = 0;
    const walk = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n === node) return column + offset;
      column += n.textContent?.length ?? 0;
    }
    return column;
  }

  /** How far below the top of the view `line` is drawn. */
  private offsetOf(line: number): number {
    const y = (line - this.firstShown) * this.lineHeight;
    return y >= 0 && y < this.scroll.clientHeight - this.lineHeight ? y : Math.floor(this.scroll.clientHeight / 3);
  }

  private onClick(e: MouseEvent): void {
    const line = this.lineAt(e);
    if (line < 0) return;
    // Text picked out with the mouse is a selection to copy, not a place to type.
    if (!(window.getSelection()?.isCollapsed ?? true)) return;
    const row = (e.target as HTMLElement).closest<HTMLElement>(".ot-lt-line")!;
    this.cursor = line;
    for (const r of this.win.querySelectorAll<HTMLElement>(".ot-lt-line")) r.classList.toggle("ot-lt-cur", r.dataset.line === String(line));
    if (this.editable) {
      const y = row.getBoundingClientRect().top - this.scroll.getBoundingClientRect().top;
      void this.openEdit(line, { column: this.columnAt(e, row), y });
    } else if (this.willEdit && !this.doc) {
      this.pendingOpen = { line, at: { column: this.columnAt(e, row) } };
    }
  }

  private onKey(e: KeyboardEvent): void {
    if (this.window) return; // the text editor has the keys
    const mod = e.ctrlKey || e.metaKey;
    const typing = !mod && !e.altKey && (e.key.length === 1 || e.key === "Enter");
    if (typing && this.willEdit && !this.doc && e.target === this.scroll) {
      // Still reading the file: the keys wait, with the place they go.
      e.preventDefault();
      const line = this.cursor >= 0 ? this.cursor : Math.floor(this.top);
      const p = this.pendingOpen ?? { line, at: {} };
      p.at.typed = (p.at.typed ?? "") + (e.key.length === 1 ? e.key : "\n");
      this.pendingOpen = p;
      return;
    }
    if (this.opening && typing) {
      e.preventDefault();
      this.typedAhead += e.key.length === 1 ? e.key : "\n";
      return;
    }
    const key = e.key.toLowerCase();
    if (mod && !e.altKey && key === "f") {
      e.preventDefault();
      e.stopPropagation();
      this.openFind();
      return;
    }
    if (e.target !== this.scroll) return;
    if (mod && !e.altKey && this.editable && (key === "z" || key === "y")) {
      e.preventDefault();
      const redo = key === "y" || e.shiftKey;
      if (redo ? this.doc!.redo() : this.doc!.undo()) this.changed();
      return;
    }
    const page = Math.max(1, this.visible - 1);
    const moves: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, PageDown: page, PageUp: -page };
    if (e.key in moves && !mod) {
      e.preventDefault();
      this.setTop(Math.floor(this.top) + moves[e.key]!);
    } else if (mod && (e.key === "Home" || e.key === "End")) {
      e.preventDefault();
      this.setTop(e.key === "Home" ? 0 : this.maxTop);
    } else if (this.editable && !mod && !e.altKey && (e.key.length === 1 || e.key === "Enter")) {
      // Typing starts editing at the chosen line (or the first one shown), the letter included.
      e.preventDefault();
      const line = this.cursor >= 0 ? this.cursor : Math.floor(this.top);
      void this.openEdit(line, { typed: e.key.length === 1 ? e.key : "", y: this.offsetOf(line) });
    }
  }

  /** The document changed under the view: redraw it and tell the host. */
  private changed(): void {
    this.cache = null;
    this.layout();
    this.ctx?.onChange();
  }

  private render(): void {
    if (!this.index || this.disposed || this.scroll.hidden) return;
    const first = Math.floor(this.top);
    const count = this.visible + 1;
    const c = this.cache;
    if (c && first >= c.from && Math.min(first + count, this.total) <= c.from + c.lines.length) {
      this.paint(first, count);
      return;
    }
    const seq = ++this.fetching;
    const from = Math.max(0, first - MARGIN);
    const read = this.doc ? this.doc.read(from, count + 2 * MARGIN) : readLines(this.blob, this.index, from, count + 2 * MARGIN);
    void read.then((lines) => {
      if (seq !== this.fetching || this.disposed) return;
      this.cache = { from, lines };
      this.paint(Math.floor(this.top), this.visible + 1);
    });
  }

  private paint(first: number, count: number): void {
    const c = this.cache;
    if (!c) return;
    const width = `${String(this.total).length}ch`;
    const shift = this.scaled ? 0 : -(this.top - first) * this.lineHeight;
    const frag = document.createDocumentFragment();
    for (let i = first; i < Math.min(first + count, this.total); i++) {
      const row = document.createElement("div");
      row.className = i === this.hit ? "ot-lt-line ot-lt-hit" : i === this.cursor ? "ot-lt-line ot-lt-cur" : "ot-lt-line";
      row.dataset.line = String(i);
      const num = document.createElement("span");
      num.className = "ot-lt-num";
      num.style.minWidth = width;
      num.textContent = String(i + 1);
      const text = document.createElement("span");
      text.className = "ot-lt-text";
      const line = c.lines[i - c.from] ?? "";
      const at = i === this.hit && this.hitNeedle ? line.toLowerCase().indexOf(this.hitNeedle.toLowerCase()) : -1;
      if (at >= 0) {
        const mark = document.createElement("mark");
        mark.textContent = line.slice(at, at + this.hitNeedle.length);
        text.append(line.slice(0, at), mark, line.slice(at + this.hitNeedle.length));
      } else text.textContent = line || " ";
      row.append(num, text);
      frag.append(row);
    }
    this.win.replaceChildren(frag);
    this.win.style.transform = shift ? `translateY(${shift}px)` : "";
  }

  // --- editing ------------------------------------------------------------------

  /** Lines [from, to) around `line` to open, within the byte budget; null for a line too long to edit. */
  private async rangeAround(line: number, before: number, after: number): Promise<{ from: number; to: number } | null> {
    const doc = this.doc!;
    let from = Math.max(0, line - before);
    let to = Math.min(doc.lines, line + after);
    if ((await doc.byteSize(from, to)) > EDIT_BYTES) {
      from = line;
      to = Math.min(doc.lines, line + 1);
      if ((await doc.byteSize(from, to)) > EDIT_BYTES) return null;
    }
    return { from, to };
  }

  private editExtensions(): Extension[] {
    return [
      keymap.of([
        { key: "Escape", run: () => (this.closeEdit(), true) },
        // The editor's own history ends where its lines were loaded: further back is the document's.
        { key: "Mod-z", run: (v) => undoDepth(v.state) === 0 && this.documentHistory(false) },
        { key: "Mod-y", run: (v) => redoDepth(v.state) === 0 && this.documentHistory(true) },
        { key: "Mod-Shift-z", run: (v) => redoDepth(v.state) === 0 && this.documentHistory(true) },
      ]),
      basicSetup,
      lineNumbers({ formatNumber: (n) => String(n + (this.window?.from ?? 0)) }),
      phrases(),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) this.ctx?.onChange();
      }),
      ...(prefersDark() ? [oneDark] : []),
    ];
  }

  /** The editor's position for document line `line`, column `column`. */
  private posIn(state: EditorState, from: number, line: number, column: number): number {
    const l = state.doc.line(Math.min(Math.max(1, line - from + 1), state.doc.lines));
    return l.from + Math.min(column, l.length);
  }

  /** Opens the lines around `line` in a text editor, that line kept where it was on screen. */
  private async openEdit(line: number, at: OpenAt = {}): Promise<void> {
    const doc = this.doc;
    if (!doc || !this.editable || this.window || this.opening) return;
    this.opening = true;
    let typed = at.typed ?? "";
    try {
      const range = await this.rangeAround(line, EDIT_BEFORE, EDIT_AFTER);
      if (!range) {
        this.host.notifications.info(t("large.lineTooLong"));
        return;
      }
      const text = (await doc.readExact(range.from, range.to)).join("\n");
      if (this.disposed) return;
      this.window = { ...range, text, view: null as unknown as EditorView, base: doc.version, baseText: text };
      const view = new EditorView({ parent: this.editHost, state: EditorState.create({ doc: text, extensions: this.editExtensions() }) });
      this.window.view = view;
      view.scrollDOM.addEventListener("scroll", () => this.maybeSlide());
      listenZoomGestures<{ at: number; off: number }>(view.scrollDOM, {
        zoom: () => this.zoom,
        anchor: (x, y) => {
          const pos = view.posAtCoords({ x, y }, false);
          const c = view.coordsAtPos(pos);
          return c ? { at: pos, off: y - c.top } : null;
        },
        apply: (z, a, from, y) => {
          this.setZoom(z);
          if (!a) return;
          const yMargin = y - view.scrollDOM.getBoundingClientRect().top - (a.off * this.zoom) / from;
          view.dispatch({ effects: EditorView.scrollIntoView(a.at, { y: "start", yMargin }) });
        },
        commit: () => storeZoom(this.zoom, this.follow),
      });
      this.scroll.hidden = true;
      this.editHost.hidden = false;
      const pos = this.posIn(view.state, range.from, line, at.column ?? 0);
      typed += this.typedAhead;
      this.typedAhead = "";
      // A search match is brought into view across too, not left at the edge.
      const effects = EditorView.scrollIntoView(pos, { y: "start", yMargin: at.y ?? this.offsetOf(line), ...(at.select ? { x: "center" as const } : {}) });
      view.dispatch(
        typed
          ? { changes: { from: pos, insert: typed }, selection: { anchor: pos + typed.length }, effects }
          : { selection: { anchor: pos, head: pos + (at.select ?? 0) }, effects },
      );
      if (at.focus !== false) view.focus();
    } finally {
      this.opening = false;
      this.typedAhead = "";
    }
  }

  /** Near an end of the open lines, with more beyond: open the lines around the ones shown instead. */
  private maybeSlide(): void {
    const w = this.window;
    if (!w || this.sliding || !this.doc) return;
    const s = w.view.scrollDOM;
    const near = SLIDE_AT * this.lineHeight;
    if ((s.scrollTop < near && w.from > 0) || (s.scrollHeight - s.scrollTop - s.clientHeight < near && w.to < this.doc.lines)) void this.reopen();
  }

  /** Reloads the editor on the lines around those shown, keeping the view and the caret where they are. */
  private async reopen(): Promise<boolean> {
    const w = this.window;
    const doc = this.doc;
    if (!w || !doc || this.sliding) return false;
    this.sliding = true;
    try {
      this.commitEdit();
      const view = w.view;
      const rect = view.scrollDOM.getBoundingClientRect();
      const block = view.lineBlockAtHeight(rect.top - view.documentTop);
      const topLine = w.from + view.state.doc.lineAt(block.from).number - 1;
      const y = view.documentTop + block.top - rect.top;
      const head = view.state.selection.main.head;
      const headLine = w.from + view.state.doc.lineAt(head).number - 1;
      const headColumn = head - view.state.doc.lineAt(head).from;
      const shown = Math.ceil(rect.height / Math.max(1, block.height));
      const range = await this.rangeAround(topLine + Math.floor(shown / 2), 500, 500);
      if (!range || this.window !== w) return false;
      const text = (await doc.readExact(range.from, range.to)).join("\n");
      // Typed into meanwhile: those keys must not be lost; the next scroll tries again.
      if (this.window !== w || this.disposed || view.state.doc.toString() !== w.text) return false;
      const focused = view.hasFocus;
      w.from = range.from;
      w.to = range.to;
      w.text = text;
      w.base = doc.version;
      w.baseText = text;
      const state = EditorState.create({ doc: text, extensions: this.editExtensions() });
      const caret = headLine >= range.from && headLine < range.to ? this.posIn(state, range.from, headLine, headColumn) : this.posIn(state, range.from, topLine, 0);
      view.setState(state.update({ selection: { anchor: caret } }).state);
      view.dispatch({ effects: EditorView.scrollIntoView(this.posIn(view.state, range.from, topLine, 0), { y: "start", yMargin: y }) });
      if (focused) view.focus();
      return true;
    } finally {
      this.sliding = false;
    }
  }

  /** Undo or redo in the document itself, then show the lines again. */
  private documentHistory(redo: boolean): boolean {
    const doc = this.doc;
    if (!doc || !(redo ? doc.redo() : doc.undo())) return false;
    this.cache = null;
    const w = this.window;
    if (w) {
      // The open lines no longer match the document: reload them as they now are.
      w.text = w.view.state.doc.toString();
      void this.reopen();
    }
    this.ctx?.onChange();
    return true;
  }

  /** Puts the edited lines into the document; the editor stays open on them. */
  private commitEdit(): void {
    const w = this.window;
    if (!w || !this.doc) return;
    const text = w.view.state.doc.toString();
    if (text === w.text) return;
    const lines = text.split("\n");
    // Typed back to what was opened (undone in the editor): the document goes back to that version.
    if (text === w.baseText) this.doc.revertTo(w.base);
    else this.doc.replace(w.from, w.to, lines);
    w.to = w.from + lines.length;
    w.text = text;
    this.cache = null;
  }

  /** Back to the view read from the file, at the same place. */
  private closeEdit(focus = true): void {
    const w = this.window;
    if (!w) return;
    this.commitEdit();
    const view = w.view;
    const rect = view.scrollDOM.getBoundingClientRect();
    const block = view.lineBlockAtHeight(rect.top - view.documentTop);
    const topLine = w.from + view.state.doc.lineAt(block.from).number - 1;
    const cursorLine = w.from + view.state.doc.lineAt(view.state.selection.main.head).number - 1;
    view.destroy();
    this.window = null;
    this.editHost.hidden = true;
    this.scroll.hidden = false;
    this.cursor = cursorLine;
    this.layout();
    this.setTop(topLine);
    if (focus) this.scroll.focus();
  }

  async commitPending(): Promise<void> {
    this.commitEdit();
  }

  recoveryEdits(): PieceEdits | null | undefined {
    // Still reading the file: edits waiting to go back over it are still the ones to keep.
    if (!this.doc) return (this.ctx?.restoreEdits as PieceEdits | undefined) ?? undefined;
    this.commitEdit();
    return this.doc.version === this.savedVersion ? null : this.doc.exportEdits();
  }

  async getBlob(): Promise<Blob> {
    this.commitEdit();
    return this.doc ? this.doc.toBlob() : this.blob;
  }

  savedBlob(file: File | null): void {
    if (this.disposed) return;
    if (!file) {
      this.savedVersion = this.doc?.version ?? null;
      return;
    }
    // Written over in place: the old file can no longer be read, so the new one is read afresh.
    this.closeEdit(false);
    this.load(file);
  }

  // --- find -----------------------------------------------------------------------

  private openFind(): void {
    this.bar.hidden = false;
    this.input.focus();
    this.input.select();
  }

  private closeFind(): void {
    this.bar.hidden = true;
    this.found.textContent = "";
    if (this.window) this.window.view.focus();
    else this.scroll.focus();
  }

  /** Android's Back closes the find bar first. */
  back(): boolean {
    if (this.bar.hidden) return false;
    this.closeFind();
    return true;
  }

  private async findNext(): Promise<void> {
    const needle = this.input.value;
    const doc = this.doc;
    if (!needle || !doc) return;
    this.commitEdit();
    const seq = ++this.searching;
    const keepGoing = (): Promise<boolean> => new Promise((r) => setTimeout(() => r(!this.disposed && seq === this.searching), 0));
    const start = this.hit >= 0 && needle === this.hitNeedle ? this.hit + 1 : Math.floor(this.window ? this.window.from : this.top);
    this.found.textContent = t("large.searching");
    let line = await doc.find(needle, start, doc.lines, keepGoing);
    if (line < 0 && start > 0 && seq === this.searching) line = await doc.find(needle, 0, start, keepGoing);
    if (seq !== this.searching || this.disposed) return;
    if (line < 0) {
      this.found.textContent = t("large.noMatch");
      return;
    }
    this.found.textContent = "";
    this.hit = line;
    this.hitNeedle = needle;
    this.cache = null;
    if (!this.editable) {
      this.setTop(line - 3);
      return;
    }
    // Editable: the match is selected in the editor, the find bar keeping the keys for the next one.
    const column = ((await doc.readExact(line, line + 1))[0] ?? "").toLowerCase().indexOf(needle.toLowerCase());
    const w = this.window;
    if (w && line >= w.from && line < w.to) {
      const pos = this.posIn(w.view.state, w.from, line, Math.max(0, column));
      w.view.dispatch({ selection: { anchor: pos, head: pos + needle.length }, effects: EditorView.scrollIntoView(pos, { y: "center", x: "center" }) });
      return;
    }
    this.closeEdit(false);
    this.setTop(line - 3);
    await this.openEdit(line, { column: Math.max(0, column), select: needle.length, y: this.offsetOf(line), focus: false });
  }

  getText(): string {
    return "";
  }

  selection(): unknown {
    return Math.floor(this.top);
  }

  focus(): void {
    if (this.window) this.window.view.focus();
    else this.scroll?.focus();
  }

  dispose(): void {
    this.disposed = true;
    this.unfollow();
    this.unfollowFont();
    this.font?.dispose();
    this.zoomBar?.dispose();
    this.zoomBar = null;
    this.window?.view.destroy();
    this.window = null;
    this.resize?.disconnect();
    this.root?.remove();
    this.root = null;
    this.index = null;
    this.doc = null;
    this.cache = null;
  }
}

export const largeTextEditor: EditorModule = {
  create: (host) => new LargeTextInstance(host),
};
