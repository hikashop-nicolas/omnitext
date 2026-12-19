// A text file too large to hold, shown and edited straight from the file: an index of line starts
// is built in one pass, only the lines on screen are read, and typing opens the lines around that
// spot in a text editor. Edits are kept as pieces over the file (core/piece-doc); Save writes the
// pieces out without building the whole file in memory.
import { EditorState } from "@codemirror/state";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { oneDark } from "@codemirror/theme-one-dark";
import { basicSetup } from "codemirror";
import { indexLines, readLines, type LineIndex } from "../core/line-index";
import { detectLineBreak, PieceDoc, type PieceEdits } from "../core/piece-doc";
import type { EditorInstance, EditorModule, EditorMountContext, HostAPI } from "../core/types";
import { t } from "../i18n";
import { phrases, prefersDark } from "./codemirror.impl";

/** Browsers cap an element's height (Chrome near 33 million px); taller files scroll proportionally. */
const MAX_HEIGHT = 8_000_000;
const MARGIN = 60;
/** Lines opened for editing around the spot: before and after it, within a byte budget. */
const EDIT_BEFORE = 300;
const EDIT_AFTER = 700;
const EDIT_BYTES = 8 * 1024 * 1024;
const STYLE_ID = "ot-lt-style";

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = `
    .ot-lt { height:100%; display:flex; flex-direction:column; background:var(--canvas); color:var(--text); }
    .ot-lt-bar { display:flex; gap:8px; align-items:center; padding:6px 12px; border-bottom:1px solid var(--border); font-size:13px; color:var(--muted); }
    .ot-lt-bar[hidden], .ot-lt-note[hidden], .ot-lt-scroll[hidden], .ot-lt-edit[hidden] { display:none; }
    .ot-lt-bar input { font:inherit; padding:4px 8px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text); flex:1; min-width:0; max-width:320px; }
    .ot-lt-btn { font:inherit; font-size:12px; padding:4px 12px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text); cursor:pointer; }
    .ot-lt-btn:hover { border-color:var(--accent); }
    .ot-lt-grow { flex:1; }
    .ot-lt-note { padding:6px 12px; font-size:12px; color:var(--muted); border-bottom:1px solid var(--border); }
    .ot-lt-scroll { flex:1; min-height:0; overflow:auto; outline:none; font:13px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .ot-lt-win { position:sticky; top:0; width:max-content; min-width:100%; overflow:hidden; }
    .ot-lt-line { display:flex; white-space:pre; }
    .ot-lt-num { position:sticky; left:0; flex:0 0 auto; box-sizing:content-box; text-align:right; padding:0 12px 0 8px; color:var(--muted); background:var(--canvas); user-select:none; }
    .ot-lt-text { padding-right:16px; }
    .ot-lt-hit, .ot-lt-cur { background:color-mix(in srgb, var(--accent) 14%, transparent); }
    .ot-lt-hit .ot-lt-num, .ot-lt-cur .ot-lt-num { background:color-mix(in srgb, var(--accent) 14%, var(--canvas)); }
    .ot-lt-text mark { background:color-mix(in srgb, var(--accent) 40%, transparent); color:inherit; border-radius:2px; }
    .ot-lt-edit { flex:1; min-height:0; display:flex; flex-direction:column; }
    .ot-lt-edit .cm-editor { flex:1; min-height:0; font-size:13px; }
    .ot-lt-edit .cm-scroller { font-family:ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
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
  private editBar!: HTMLElement;
  private editLabel!: HTMLElement;
  private editHost!: HTMLElement;
  private window: EditWindow | null = null;
  private opening = false;
  /** Keys typed while the editor opens, inserted once it is there. */
  private typedAhead = "";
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

  constructor(private readonly host: HostAPI) {}

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    ensureStyles();
    this.ctx = ctx;
    this.blob = ctx.blob ?? new Blob([(ctx.bytes ?? new Uint8Array()) as BlobPart]);
    const root = document.createElement("div");
    root.className = "ot-lt";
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
    this.editBar = document.createElement("div");
    this.editBar.className = "ot-lt-bar";
    this.editBar.hidden = true;
    this.editLabel = document.createElement("span");
    this.editLabel.className = "ot-lt-grow";
    this.editBar.append(this.editLabel, button(t("large.done"), () => this.closeEdit()));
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
    root.append(this.bar, this.editBar, this.note, this.scroll, this.editHost);
    container.append(root);
    this.root = root;

    const probe = document.createElement("div");
    probe.className = "ot-lt-line";
    probe.textContent = "0";
    this.win.append(probe);
    this.lineHeight = probe.getBoundingClientRect().height || 20;
    probe.remove();

    this.scroll.addEventListener("scroll", () => this.onScroll());
    this.scroll.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
    this.win.addEventListener("click", (e) => this.onClick(e));
    this.win.addEventListener("dblclick", (e) => {
      const line = this.lineAt(e);
      if (line >= 0) void this.openEdit(line);
    });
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
    });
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

  /** The highest top line: the last line sits at the bottom of the view. */
  private get maxTop(): number {
    return Math.max(0, this.total - Math.floor(this.scroll.clientHeight / this.lineHeight));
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
    if (!this.scaled || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault();
    const lines = e.deltaMode === 1 ? e.deltaY : e.deltaMode === 2 ? e.deltaY * this.visible : e.deltaY / this.lineHeight;
    this.setTop(this.top + lines);
  }

  private lineAt(e: MouseEvent): number {
    const row = (e.target as HTMLElement).closest<HTMLElement>(".ot-lt-line");
    return row ? Number(row.dataset.line ?? -1) : -1;
  }

  private onClick(e: MouseEvent): void {
    const line = this.lineAt(e);
    if (line < 0) return;
    this.cursor = line;
    // Only the highlight moves: redrawing the rows would swallow a double-click.
    for (const row of this.win.querySelectorAll<HTMLElement>(".ot-lt-line")) row.classList.toggle("ot-lt-cur", row.dataset.line === String(line));
  }

  private onKey(e: KeyboardEvent): void {
    if (this.window) return; // the text editor has the keys
    const mod = e.ctrlKey || e.metaKey;
    if (this.opening && !mod && !e.altKey && (e.key.length === 1 || e.key === "Enter")) {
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
      void this.openEdit(this.cursor >= 0 ? this.cursor : Math.floor(this.top), e.key.length === 1 ? e.key : "");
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

  /** Opens the lines around `line` in a text editor, the cursor on that line (after `typed`). */
  private async openEdit(line: number, typed = ""): Promise<void> {
    const doc = this.doc;
    if (!doc || !this.editable || this.window || this.opening) return;
    this.opening = true;
    try {
      let from = Math.max(0, line - EDIT_BEFORE);
      let to = Math.min(doc.lines, line + EDIT_AFTER);
      // Lines holding more than the budget: narrow to the line itself, or refuse a giant one.
      if ((await doc.byteSize(from, to)) > EDIT_BYTES) {
        from = line;
        to = Math.min(doc.lines, line + 1);
        if ((await doc.byteSize(from, to)) > EDIT_BYTES) {
          this.host.notifications.info(t("large.lineTooLong"));
          return;
        }
      }
      const text = (await doc.readExact(from, to)).join("\n");
      if (this.disposed) return;
      const view = new EditorView({
        parent: this.editHost,
        state: EditorState.create({
          doc: text,
          extensions: [
            keymap.of([{ key: "Escape", run: () => (this.closeEdit(), true) }]),
            basicSetup,
            lineNumbers({ formatNumber: (n) => String(n + from) }),
            phrases(),
            EditorView.updateListener.of((u) => {
              if (!u.docChanged) return;
              this.label();
              this.ctx?.onChange();
            }),
            ...(prefersDark() ? [oneDark] : []),
          ],
        }),
      });
      this.window = { from, to, text, view };
      this.scroll.hidden = true;
      this.bar.hidden = true;
      this.editHost.hidden = false;
      this.editBar.hidden = false;
      this.label();
      const at = view.state.doc.line(Math.min(line - from + 1, view.state.doc.lines)).from;
      typed += this.typedAhead;
      this.typedAhead = "";
      view.dispatch(typed ? { changes: { from: at, insert: typed }, selection: { anchor: at + typed.length }, scrollIntoView: true } : { selection: { anchor: at }, scrollIntoView: true });
      view.focus();
    } finally {
      this.opening = false;
      this.typedAhead = "";
    }
  }

  private label(): void {
    const w = this.window;
    if (w) this.editLabel.textContent = t("large.editing", { from: String(w.from + 1), to: String(w.from + w.view.state.doc.lines) });
  }

  /** Puts the edited lines into the document; the editor stays open on them. */
  private commitEdit(): void {
    const w = this.window;
    if (!w || !this.doc) return;
    const text = w.view.state.doc.toString();
    if (text === w.text) return;
    const lines = text.split("\n");
    this.doc.replace(w.from, w.to, lines);
    w.to = w.from + lines.length;
    w.text = text;
    this.cache = null;
  }

  private closeEdit(): void {
    const w = this.window;
    if (!w) return;
    this.commitEdit();
    const cursorLine = w.from + w.view.state.doc.lineAt(w.view.state.selection.main.head).number - 1;
    w.view.destroy();
    this.window = null;
    this.editHost.hidden = true;
    this.editBar.hidden = true;
    this.scroll.hidden = false;
    this.cursor = cursorLine;
    this.layout();
    this.setTop(cursorLine - Math.floor(this.visible / 3));
    this.scroll.focus();
  }

  async commitPending(): Promise<void> {
    this.commitEdit();
  }

  recoveryEdits(): PieceEdits | null {
    this.commitEdit();
    return this.doc?.edited ? this.doc.exportEdits() : null;
  }

  async getBlob(): Promise<Blob> {
    this.commitEdit();
    return this.doc ? this.doc.toBlob() : this.blob;
  }

  savedBlob(file: File | null): void {
    // Written over in place: the old file can no longer be read, so the new one is read afresh.
    if (!file || this.disposed) return;
    this.closeEdit();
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
    this.scroll.focus();
  }

  private async findNext(): Promise<void> {
    const needle = this.input.value;
    const doc = this.doc;
    if (!needle || !doc) return;
    const seq = ++this.searching;
    const keepGoing = (): Promise<boolean> => new Promise((r) => setTimeout(() => r(!this.disposed && seq === this.searching), 0));
    const start = this.hit >= 0 && needle === this.hitNeedle ? this.hit + 1 : Math.floor(this.top);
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
    this.setTop(line - 3);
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
