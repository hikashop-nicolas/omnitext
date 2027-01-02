import { makeBook } from "foliate-js/view.js";
import type { EditorInstance, EditorModule, EditorMountContext } from "../core/types";
import { injectStyle } from "./ui/dom";
import { hardenSections } from "./ebook-harden";
import { bookKey, loadPosition, loadTextSize, savePosition, saveTextSize, stepTextSize } from "./ebook-prefs";
import { scaleBookText, textSizeCss } from "./ebook-textsize";
import { t } from "../i18n";
import { dropPageFonts, webSheet } from "./ui/paper";

// Read-only book reader for EPUB, MOBI, AZW3/KF8 and FB2, built on foliate-js: it paginates
// reflowable books, lays out fixed-layout ones, and follows the book's page direction
// (right-to-left, vertical Japanese). DRM-free files only.

const STYLE_ID = "omnitext-ebook-style";

interface TocItem {
  label?: string;
  href?: string;
  subitems?: TocItem[];
}
interface Book {
  metadata?: { title?: unknown; identifier?: unknown };
  toc?: TocItem[];
  dir?: string;
  sections?: { load?: () => string | Promise<string>; unload?: () => void; linear?: string }[];
  rendition?: { viewport?: unknown };
}
interface Relocate {
  fraction?: number;
  cfi?: string;
  tocItem?: { label?: string; href?: string };
}
interface FoliateView extends HTMLElement {
  open(book: Book | Blob): Promise<void>;
  init(opts: { lastLocation?: string; showTextStart?: boolean }): Promise<void>;
  goTo(href: string): Promise<unknown>;
  goToFraction(frac: number): Promise<void>;
  next(): Promise<void>;
  prev(): Promise<void>;
  goLeft(): Promise<void>;
  goRight(): Promise<void>;
  close(): void;
  isFixedLayout?: boolean;
  renderer?: HTMLElement & { setStyles?(css: string): void; next?(): Promise<void>; prev?(): Promise<void> };
}

function ensureStyles(): void {
  injectStyle(STYLE_ID, `
    .ot-ebook { height:100%; display:flex; flex-direction:column; overflow:hidden; background:var(--canvas);
      color:var(--text); position:relative; }
    .ot-ebook-view { flex:1 1 auto; min-height:0; position:relative; background:#fff; color-scheme:light; }
    :root[data-doc-canvas="dark"] .ot-ebook-view { background:#1c1c1e; color-scheme:dark; }
    .ot-ebook-view:focus { outline:none; }
    .ot-ebook-view foliate-view { display:block; width:100%; height:100%; }
    .ot-ebook-bar { flex:0 0 auto; display:flex; align-items:center; gap:8px; padding:6px 10px;
      border-top:1px solid var(--border); background:var(--chrome); font:12px system-ui, sans-serif; }
    .ot-ebook-bar button { flex:0 0 auto; border:1px solid var(--border); border-radius:4px; background:var(--surface);
      color:var(--text); cursor:pointer; font:13px system-ui; padding:3px 10px; min-width:34px; }
    .ot-ebook-bar button:hover { background:var(--surface-hover, var(--surface)); }
    .ot-ebook-bar button[aria-expanded="true"] { border-color:var(--accent, #4f46e5); }
    .ot-ebook-title { flex:0 1 auto; min-width:0; max-width:40%; color:var(--muted); white-space:nowrap;
      overflow:hidden; text-overflow:ellipsis; }
    .ot-ebook-slider { flex:1 1 auto; min-width:60px; accent-color:var(--accent, #4f46e5); }
    .ot-ebook-pct { flex:0 0 auto; color:var(--muted); font-variant-numeric:tabular-nums; min-width:3.5em;
      text-align:right; }
    .ot-ebook-toc { position:absolute; left:0; top:0; bottom:41px; width:min(320px, 85%); z-index:6;
      overflow:auto; background:var(--surface); color:var(--text); border-right:1px solid var(--border);
      box-shadow:4px 0 16px rgba(0,0,0,.2); font:13px system-ui, sans-serif; padding:6px 0; }
    .ot-ebook-toc[hidden] { display:none; }
    .ot-ebook-toc ol { list-style:none; margin:0; padding:0; }
    .ot-ebook-toc ol ol { padding-left:14px; }
    .ot-ebook-toc a { display:block; padding:6px 14px; color:inherit; text-decoration:none; cursor:pointer; }
    .ot-ebook-toc a:hover, .ot-ebook-toc a:focus-visible { background:var(--surface-hover, rgba(127,127,127,.15)); }
    .ot-ebook-toc a[aria-current="true"] { font-weight:600; color:var(--accent, #4f46e5); }
    .ot-ebook-size { position:absolute; right:10px; bottom:47px; z-index:6; display:flex; align-items:center; gap:6px;
      padding:6px; background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:6px;
      box-shadow:0 4px 16px rgba(0,0,0,.2); font:13px system-ui, sans-serif; }
    .ot-ebook-size[hidden] { display:none; }
    .ot-ebook-size button { border:1px solid var(--border); border-radius:4px; background:var(--surface); color:var(--text);
      cursor:pointer; font:14px system-ui; min-width:36px; padding:3px 8px; }
    .ot-ebook-size output { min-width:3.5em; text-align:center; font-variant-numeric:tabular-nums; }
    .ot-ebook-msg { margin:auto; color:var(--muted); font:14px system-ui, sans-serif; padding:24px;
      text-align:center; white-space:pre-wrap; }
  `);
}

/** Book-page CSS: follow the document-page palette and keep long lines readable. */
function pageCss(dark: boolean, size: number): string {
  return `
    html { color-scheme: ${dark ? "dark" : "light"}; }
    ${textSizeCss(size)}
    ${dark ? "a:link { color: #8ab4f8; }" : ""}
    pre { white-space: pre-wrap !important; }
  `;
}

/** The size a fixed-layout page declares: its viewport, or its picture's. */
async function pageSize(url: string): Promise<{ width: number; height: number }> {
  const text = await (await fetch(url)).text();
  const meta = /name=["']viewport["'][^>]*content=["']([^"']+)|content=["']([^"']+)["'][^>]*name=["']viewport/i.exec(text);
  const of = (k: string): number => Number(new RegExp(`${k}\\s*=\\s*([\\d.]+)`).exec(meta?.[1] ?? meta?.[2] ?? "")?.[1] ?? 0);
  const box = /viewBox=["']\s*[\d.-]+[\s,]+[\d.-]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(text);
  return { width: of("width") || Number(box?.[1] ?? 0) || 1000, height: of("height") || Number(box?.[2] ?? 0) || 1414 };
}

function metaTitle(v: unknown): string {
  if (typeof v === "string") return v;
  if (v && typeof v === "object") return String(Object.values(v)[0] ?? "");
  return "";
}

class EbookInstance implements EditorInstance {
  private root: HTMLElement | null = null;
  private view: FoliateView | null = null;
  private bytes: Uint8Array | null = null;
  private book: Book | null = null;
  private urls = new Set<string>();

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    ensureStyles();
    this.bytes = ctx.bytes ?? null;
    const root = document.createElement("div");
    root.className = "ot-ebook";
    container.appendChild(root);
    this.root = root;
    const msg = document.createElement("div");
    msg.className = "ot-ebook-msg";
    msg.textContent = t("viewers.loading");
    root.appendChild(msg);
    void this.render(root, ctx.bytes ?? new Uint8Array(), ctx.filename ?? "book");
  }

  private fail(root: HTMLElement, message: string): void {
    root.textContent = "";
    const m = document.createElement("div");
    m.className = "ot-ebook-msg";
    m.textContent = t("viewers.ebook.failed", { message });
    root.appendChild(m);
  }

  private async render(root: HTMLElement, bytes: Uint8Array, filename: string): Promise<void> {
    if (bytes.length === 0) {
      root.textContent = "";
      const m = document.createElement("div");
      m.className = "ot-ebook-msg";
      m.textContent = t("viewer.empty");
      root.appendChild(m);
      return;
    }
    let book: Book;
    try {
      book = (await makeBook(new File([bytes as BlobPart], filename))) as Book;
    } catch (e) {
      if (this.root === root) this.fail(root, (e as Error)?.message ?? String(e));
      return;
    }
    if (this.root !== root) return; // disposed while parsing
    hardenSections(book.sections, this.urls);
    this.book = book;

    const view = document.createElement("foliate-view") as FoliateView;
    const viewWrap = document.createElement("div");
    viewWrap.className = "ot-ebook-view";
    viewWrap.tabIndex = 0;
    viewWrap.appendChild(view);

    const btn = (text: string, label: string, act: () => void): HTMLButtonElement => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = text;
      b.title = label;
      b.setAttribute("aria-label", label);
      b.addEventListener("click", act);
      return b;
    };
    const toc = document.createElement("nav");
    toc.className = "ot-ebook-toc";
    toc.hidden = true;
    toc.setAttribute("aria-label", t("viewers.ebook.contents"));
    const tocBtn = btn("☰", t("viewers.ebook.contents"), () => setToc(toc.hidden === true));
    tocBtn.setAttribute("aria-expanded", "false");
    const setToc = (open: boolean): void => {
      toc.hidden = !open;
      tocBtn.setAttribute("aria-expanded", String(open));
      if (open) (toc.querySelector('a[aria-current="true"]') ?? toc.querySelector("a"))?.scrollIntoView({ block: "nearest" });
    };
    // The arrows point the way the pages turn: right-to-left books advance to the left.
    const rtl = book.dir === "rtl";
    const left = btn("◀", t(rtl ? "viewer.nextPage" : "viewer.prevPage"), () => void view.goLeft());
    const right = btn("▶", t(rtl ? "viewer.prevPage" : "viewer.nextPage"), () => void view.goRight());
    const title = document.createElement("span");
    title.className = "ot-ebook-title";
    const slider = document.createElement("input");
    slider.type = "range";
    slider.className = "ot-ebook-slider";
    slider.min = "0";
    slider.max = "1000";
    slider.value = "0";
    slider.setAttribute("aria-label", t("viewers.ebook.position"));
    if (rtl) slider.dir = "rtl";
    slider.addEventListener("change", () => void view.goToFraction(Number(slider.value) / 1000));
    const pct = document.createElement("span");
    pct.className = "ot-ebook-pct";
    // Text size, for reflowable books only (shown once the book says which it is).
    const dark = document.documentElement.dataset.docCanvas === "dark";
    let size = loadTextSize();
    const sizePanel = document.createElement("div");
    sizePanel.className = "ot-ebook-size";
    sizePanel.hidden = true;
    sizePanel.setAttribute("role", "group");
    sizePanel.setAttribute("aria-label", t("viewers.ebook.textSize"));
    const sizeOut = document.createElement("output");
    const applySize = (next: number): void => {
      size = next;
      saveTextSize(size);
      sizeOut.textContent = `${size}%`;
      view.renderer?.setStyles?.(pageCss(dark, size));
    };
    sizeOut.textContent = `${size}%`;
    sizePanel.append(
      btn("A−", t("viewers.ebook.smaller"), () => applySize(stepTextSize(size, -1))),
      sizeOut,
      btn("A+", t("viewers.ebook.larger"), () => applySize(stepTextSize(size, 1))),
    );
    const sizeBtn = btn("Aa", t("viewers.ebook.textSize"), () => setSize(sizePanel.hidden === true));
    sizeBtn.setAttribute("aria-expanded", "false");
    sizeBtn.hidden = true;
    const setSize = (open: boolean): void => {
      sizePanel.hidden = !open;
      sizeBtn.setAttribute("aria-expanded", String(open));
    };
    const bar = document.createElement("div");
    bar.className = "ot-ebook-bar";
    const hasToc = (book.toc?.length ?? 0) > 0;
    if (hasToc) bar.append(tocBtn);
    bar.append(left, right, title, slider, pct, sizeBtn);

    const bookTitle = metaTitle(book.metadata?.title) || filename;
    const key = bookKey(book.metadata?.identifier, filename, bytes.length);
    title.textContent = bookTitle;
    const tocLinks: HTMLAnchorElement[] = [];
    const buildToc = (items: TocItem[]): HTMLOListElement => {
      const ol = document.createElement("ol");
      for (const it of items) {
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.textContent = (it.label ?? "").trim() || (it.href ?? "");
        a.tabIndex = 0;
        if (it.href) {
          a.dataset.href = it.href;
          const go = (): void => {
            void view.goTo(it.href!);
            if (window.matchMedia("(max-width: 700px)").matches) setToc(false);
          };
          a.addEventListener("click", go);
          a.addEventListener("keydown", (e) => e.key === "Enter" && go());
          tocLinks.push(a);
        }
        li.appendChild(a);
        if (it.subitems?.length) li.appendChild(buildToc(it.subitems));
        ol.appendChild(li);
      }
      return ol;
    };
    if (hasToc) toc.appendChild(buildToc(book.toc!));

    view.addEventListener("relocate", (e) => {
      const d = (e as CustomEvent<Relocate>).detail ?? {};
      if (typeof d.fraction === "number") {
        pct.textContent = `${Math.round(d.fraction * 100)}%`;
        if (document.activeElement !== slider) slider.value = String(Math.round(d.fraction * 1000));
      }
      const chapter = d.tocItem?.label?.trim();
      title.textContent = chapter ? `${bookTitle} · ${chapter}` : bookTitle;
      title.title = title.textContent;
      if (d.cfi) savePosition(key, d.cfi);
      for (const a of tocLinks) a.setAttribute("aria-current", String(!!d.tocItem?.href && a.dataset.href === d.tocItem.href));
    });

    const onKey = (e: KeyboardEvent): void => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === "ArrowLeft") void view.goLeft();
      else if (e.key === "ArrowRight") void view.goRight();
      else if (e.key === "PageDown" || (e.key === " " && !e.shiftKey)) void view.next();
      else if (e.key === "PageUp" || (e.key === " " && e.shiftKey)) void view.prev();
      else if (e.key === "Escape" && toc.hidden !== true) setToc(false);
      else if (e.key === "Escape" && sizePanel.hidden !== true) setSize(false);
      else return;
      e.preventDefault();
    };
    viewWrap.addEventListener("keydown", onKey);
    toc.addEventListener("keydown", (e) => e.key === "Escape" && (setToc(false), tocBtn.focus()));
    // Keys pressed inside a page's iframe never reach the wrapper.
    view.addEventListener("load", (e) => {
      const doc = (e as CustomEvent<{ doc?: Document }>).detail?.doc;
      if (!doc) return;
      if (!view.isFixedLayout) scaleBookText(doc);
      doc.addEventListener("keydown", onKey);
      // foliate pages vertical (Japanese) books with an up/down swipe; a sideways swipe,
      // as in other readers, turns the page too.
      if (!doc.defaultView?.getComputedStyle(doc.documentElement).writingMode.startsWith("vertical")) return;
      let start: { x: number; y: number } | null = null;
      doc.addEventListener("touchstart", (t) => {
        const p = t.touches.length === 1 ? t.touches[0] : null;
        start = p ? { x: p.screenX, y: p.screenY } : null;
      }, { passive: true });
      doc.addEventListener("touchend", (t) => {
        const p = t.changedTouches[0];
        if (!start || !p) return;
        const dx = p.screenX - start.x, dy = p.screenY - start.y;
        start = null;
        if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) void (dx > 0 ? view.goLeft() : view.goRight());
      });
    });
    // In-book links stay in the reader; external ones open in the browser (foliate's default).

    root.textContent = "";
    sizePanel.addEventListener("keydown", (e) => e.key === "Escape" && (setSize(false), sizeBtn.focus()));
    root.append(viewWrap, toc, sizePanel, bar);
    this.view = view;
    try {
      await view.open(book);
      if (this.root !== root) return;
      if (!view.isFixedLayout) {
        view.renderer?.setAttribute("max-inline-size", "720px");
        view.renderer?.setAttribute("margin", "40px");
        view.renderer?.setStyles?.(pageCss(dark, size));
        sizeBtn.hidden = false;
      }
      // Reopen where the book was left; a position the book no longer resolves starts over.
      const last = loadPosition(key);
      try {
        await view.init({ lastLocation: last, showTextStart: true });
      } catch (e) {
        if (!last) throw e;
        await view.init({ showTextStart: true });
      }
    } catch (e) {
      if (this.root === root) this.fail(root, (e as Error)?.message ?? String(e));
    }
  }

  getText(): string {
    return "";
  }
  getBytes(): Uint8Array | undefined {
    return this.bytes ?? undefined; // carries the file across a view switch
  }
  /** The whole book, each chapter on a new page: the reader holds only the pages on screen. */
  async printable(): Promise<HTMLElement | null> {
    if (!this.view || !this.book) return null;
    dropPageFonts();
    const sheet = document.createElement("div");
    for (const section of this.book.sections ?? []) {
      const url = section.linear === "no" ? "" : await section.load?.();
      if (!url) continue;
      sheet.append(await webSheet({ url, size: this.view.isFixedLayout ? await pageSize(url) : undefined }));
    }
    return sheet.childElementCount ? sheet : null;
  }
  selection(): unknown {
    return null;
  }
  focus(): void {
    (this.root?.querySelector(".ot-ebook-view") as HTMLElement | null)?.focus();
  }
  dispose(): void {
    try {
      this.view?.close();
    } catch {
      /* a half-opened book can throw on teardown */
    }
    this.view = null;
    for (const u of this.urls) URL.revokeObjectURL(u);
    this.urls.clear();
    this.root?.remove();
    this.root = null;
  }
}

export const ebookViewer: EditorModule = {
  create: () => new EbookInstance(),
};
