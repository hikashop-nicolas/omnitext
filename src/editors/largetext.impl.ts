// A text file too large to edit here, shown read-only straight from the file: an index of
// line starts is built in one pass, then only the lines on screen (and a margin) are read.
// Memory stays small at any size, so a phone shows a 1 GB log as readily as a computer.
import { findLine, indexLines, readLines, type LineIndex } from "../core/line-index";
import type { EditorInstance, EditorModule, EditorMountContext, HostAPI } from "../core/types";
import { t } from "../i18n";

/** Browsers cap an element's height (Chrome near 33 million px); taller files scroll proportionally. */
const MAX_HEIGHT = 8_000_000;
const MARGIN = 60;
const STYLE_ID = "ot-lt-style";

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = `
    .ot-lt { height:100%; display:flex; flex-direction:column; background:var(--canvas); color:var(--text); }
    .ot-lt-bar { display:flex; gap:8px; align-items:center; padding:6px 12px; border-bottom:1px solid var(--border); font-size:13px; color:var(--muted); }
    .ot-lt-bar[hidden], .ot-lt-note[hidden] { display:none; }
    .ot-lt-bar input { font:inherit; padding:4px 8px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text); flex:1; min-width:0; max-width:320px; }
    .ot-lt-btn { font:inherit; font-size:12px; padding:4px 12px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text); cursor:pointer; }
    .ot-lt-btn:hover { border-color:var(--accent); }
    .ot-lt-note { padding:6px 12px; font-size:12px; color:var(--muted); border-bottom:1px solid var(--border); }
    .ot-lt-scroll { flex:1; min-height:0; overflow:auto; outline:none; font:13px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .ot-lt-win { position:sticky; top:0; width:max-content; min-width:100%; overflow:hidden; }
    .ot-lt-line { display:flex; white-space:pre; }
    .ot-lt-num { position:sticky; left:0; flex:0 0 auto; box-sizing:content-box; text-align:right; padding:0 12px 0 8px; color:var(--muted); background:var(--canvas); user-select:none; }
    .ot-lt-text { padding-right:16px; }
    .ot-lt-hit { background:color-mix(in srgb, var(--accent) 14%, transparent); }
    .ot-lt-hit .ot-lt-num { background:color-mix(in srgb, var(--accent) 14%, var(--canvas)); }
    .ot-lt-text mark { background:color-mix(in srgb, var(--accent) 40%, transparent); color:inherit; border-radius:2px; }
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

class LargeTextInstance implements EditorInstance {
  private blob: Blob = new Blob([]);
  private index: LineIndex | null = null;
  private root: HTMLElement | null = null;
  private scroll!: HTMLElement;
  private win!: HTMLElement;
  private spacer!: HTMLElement;
  private note!: HTMLElement;
  private bar!: HTMLElement;
  private input!: HTMLInputElement;
  private found!: HTMLElement;
  private lineHeight = 20;
  private top = 0;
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

  constructor(_host: HostAPI) {}

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    ensureStyles();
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
    root.append(this.bar, this.note, this.scroll);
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

    this.note.textContent = t("status.largeTextReading", { percent: "0" });
    void indexLines(this.blob, async (index) => {
      if (this.disposed) return false;
      this.index = index;
      this.note.textContent = t("status.largeTextReading", { percent: String(Math.floor((index.scanned / Math.max(1, this.blob.size)) * 100)) });
      this.layout();
      await new Promise((r) => setTimeout(r, 0));
      return !this.disposed;
    }).then((index) => {
      if (!index || this.disposed) return;
      this.note.hidden = true;
      this.layout();
    });
  }

  private get total(): number {
    return this.index?.lines ?? 0;
  }

  private get visible(): number {
    return Math.max(1, Math.ceil(this.scroll.clientHeight / this.lineHeight));
  }

  /** The highest top line: the last line sits at the bottom of the view. */
  private get maxTop(): number {
    return Math.max(0, this.total - Math.floor(this.scroll.clientHeight / this.lineHeight));
  }

  private layout(): void {
    if (this.disposed) return;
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

  private onKey(e: KeyboardEvent): void {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey && e.key.toLowerCase() === "f") {
      e.preventDefault();
      e.stopPropagation();
      this.openFind();
      return;
    }
    if (e.target !== this.scroll) return;
    const page = Math.max(1, this.visible - 1);
    const moves: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, PageDown: page, PageUp: -page };
    if (e.key in moves && !mod) {
      e.preventDefault();
      this.setTop(Math.floor(this.top) + moves[e.key]!);
    } else if (mod && (e.key === "Home" || e.key === "End")) {
      e.preventDefault();
      this.setTop(e.key === "Home" ? 0 : this.maxTop);
    }
  }

  private render(): void {
    if (!this.index || this.disposed) return;
    const first = Math.floor(this.top);
    const count = this.visible + 1;
    const c = this.cache;
    if (c && first >= c.from && Math.min(first + count, this.total) <= c.from + c.lines.length) {
      this.paint(first, count);
      return;
    }
    const seq = ++this.fetching;
    const from = Math.max(0, first - MARGIN);
    void readLines(this.blob, this.index, from, count + 2 * MARGIN).then((lines) => {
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
      row.className = i === this.hit ? "ot-lt-line ot-lt-hit" : "ot-lt-line";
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
    if (!needle || !this.index) return;
    const seq = ++this.searching;
    const keepGoing = (): Promise<boolean> => new Promise((r) => setTimeout(() => r(!this.disposed && seq === this.searching), 0));
    const start = this.hit >= 0 && needle === this.hitNeedle ? this.hit + 1 : Math.floor(this.top);
    this.found.textContent = t("large.searching");
    let line = await findLine(this.blob, this.index, needle, start, this.total, keepGoing);
    if (line < 0 && start > 0 && seq === this.searching) line = await findLine(this.blob, this.index, needle, 0, start, keepGoing);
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
    this.scroll?.focus();
  }

  dispose(): void {
    this.disposed = true;
    this.resize?.disconnect();
    this.root?.remove();
    this.root = null;
    this.index = null;
    this.cache = null;
  }
}

export const largeTextEditor: EditorModule = {
  create: (host) => new LargeTextInstance(host),
};
