import wasmUrl from "pmd-engine/pmd.wasm?url";
import type { EditorInstance, EditorModule, EditorMountContext, ExportTarget } from "../core/types";
import { openExternal } from "../core/external";
import { el, injectStyle } from "./ui/dom";
import { t } from "../i18n";
import { linkKind, openPmd, PMD_MAX_BYTES, rawText, type PmdFile, type PmdInfo } from "./pmd-engine";

// Experimental Portable Markdown viewer: the reference engine lays the file out and each page is
// its SVG in an <img>, so nothing in a file can run script or reach the network. Read-only.

const STYLE_ID = "omnitext-pmd-style";

function ensureStyles(): void {
  injectStyle(STYLE_ID, `
    .ot-pmd { height:100%; display:flex; flex-direction:column; background:var(--canvas); color:var(--text);
      font:14px system-ui, sans-serif; }
    .ot-pmd-bar { display:flex; flex-wrap:wrap; align-items:center; gap:6px 12px; padding:6px 12px;
      border-bottom:1px solid var(--border); background:var(--surface); }
    .ot-pmd-title { font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; }
    .ot-pmd-badge { font-size:11px; font-weight:600; text-transform:uppercase; letter-spacing:.04em;
      padding:1px 7px; border-radius:9px; border:1px solid currentColor; color:var(--accent); cursor:help; }
    .ot-pmd-count { color:var(--muted); margin-right:auto; }
    .ot-pmd-bar select { font:inherit; max-width:16rem; padding:2px 6px; border:1px solid var(--border);
      border-radius:5px; background:var(--canvas); color:var(--text); }
    .ot-pmd-scroll { flex:1; min-height:0; overflow:auto; }
    .ot-pmd-pages { display:flex; flex-direction:column; align-items:center; gap:18px; padding:20px 12px 40px; }
    .ot-pmd-sheet { position:relative; width:min(100%, 820px); background:#fff;
      box-shadow:0 1px 4px rgba(0,0,0,.25); }
    .ot-pmd-sheet img { position:absolute; inset:0; width:100%; height:100%; display:block; }
    .ot-pmd-link { position:absolute; display:block; cursor:pointer; }
    .ot-pmd-link:hover, .ot-pmd-link:focus-visible { background:rgba(40,110,220,.14); outline:none; }
    .ot-pmd-msg { max-width:820px; margin:18px auto 0; padding:12px 16px; border:1px solid var(--border);
      border-radius:8px; background:var(--surface); }
    .ot-pmd-msg ul { margin:6px 0 0; padding-left:20px; }
    .ot-pmd-msg li { margin:2px 0; }
    .ot-pmd-msg code { font:12px ui-monospace, SFMono-Regular, monospace; color:var(--muted); }
    .ot-pmd-raw { max-width:820px; margin:12px auto 30px; padding:12px 16px; white-space:pre-wrap;
      overflow-wrap:anywhere; font:12.5px/1.5 ui-monospace, SFMono-Regular, monospace;
      border:1px solid var(--border); border-radius:8px; background:var(--surface); }
  `);
}

let compiled: Promise<WebAssembly.Module> | null = null;

/** Fetches and compiles the engine once, on the first .pmd opened; a failure is retried next time. */
function engine(): Promise<WebAssembly.Module> {
  if (!compiled) {
    compiled = (async () => {
      if (!wasmUrl) throw new Error("the Portable Markdown engine is not part of this build");
      const res = await fetch(wasmUrl);
      if (!res.ok) throw new Error(`pmd.wasm: ${res.status}`);
      return WebAssembly.compile(await res.arrayBuffer());
    })();
    compiled.catch(() => (compiled = null));
  }
  return compiled;
}

class PmdInstance implements EditorInstance {
  private root: HTMLElement | null = null;
  private text = "";
  private file: PmdFile | null = null;
  private urls: string[] = [];
  private sheets: HTMLElement[] = [];
  private disposed = false;

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    ensureStyles();
    this.text = ctx.text;
    const root = el("div", "ot-pmd");
    container.appendChild(root);
    this.root = root;
    void this.render(root, ctx);
  }

  private async render(root: HTMLElement, ctx: EditorMountContext): Promise<void> {
    const bar = el("div", "ot-pmd-bar");
    const title = el("span", "ot-pmd-title", ctx.filename ?? "");
    const badge = el("span", "ot-pmd-badge", t("viewers.pmd.experimental"));
    badge.title = t("viewers.pmd.experimentalHint");
    const count = el("span", "ot-pmd-count", t("viewers.pmd.loading"));
    bar.append(title, badge, count);
    const scroll = el("div", "ot-pmd-scroll");
    root.append(bar, scroll);

    const bytes = new TextEncoder().encode(this.text);
    let file: PmdFile;
    try {
      if (bytes.length > PMD_MAX_BYTES) throw new Error(t("viewers.pmd.tooLarge", { mb: PMD_MAX_BYTES >> 20 }));
      file = await openPmd(await engine(), bytes);
    } catch (e) {
      if (this.disposed) return;
      count.textContent = "";
      this.showProblems(scroll, t("viewers.pmd.failed", { message: (e as Error)?.message ?? String(e) }), null);
      return;
    }
    if (this.disposed) return;
    this.file = file;
    const info = file.info;
    if (info.title) title.textContent = info.title;
    if (info.lang) root.lang = info.lang;

    if (!info.valid || !info.pages) {
      count.textContent = "";
      this.showProblems(scroll, t("viewers.pmd.invalid"), info);
      return;
    }
    count.textContent = t("viewers.pmd.pages", { n: info.pages });
    if (info.outline?.length) bar.append(this.outline(info));
    const warnings = info.problems.filter((p) => p.warning || info.stale);
    if (warnings.length) this.showProblems(scroll, t(info.stale ? "viewers.pmd.stale" : "viewers.pmd.warnings"), { ...info, problems: warnings }, false);

    const pages = el("div", "ot-pmd-pages");
    scroll.appendChild(pages);
    const w = info.width ?? 595.276, h = info.height ?? 841.89;
    for (let i = 0; i < info.pages; i++) {
      const sheet = el("div", "ot-pmd-sheet");
      sheet.style.aspectRatio = `${w} / ${h}`;
      sheet.setAttribute("role", "img");
      sheet.setAttribute("aria-label", t("viewers.pmd.page", { n: info.labels?.[i] ?? String(i + 1), total: info.pages }));
      pages.appendChild(sheet);
      this.sheets.push(sheet);
    }
    // One page at a time, yielding between them, so a long document never freezes the app.
    for (let i = 0; i < info.pages; i++) {
      if (this.disposed) return;
      try {
        this.fillSheet(this.sheets[i]!, file, i, w, h);
      } catch (e) {
        this.sheets[i]!.appendChild(el("div", "ot-pmd-msg", (e as Error)?.message ?? String(e)));
      }
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  private fillSheet(sheet: HTMLElement, file: PmdFile, i: number, w: number, h: number): void {
    const url = URL.createObjectURL(new Blob([file.page(i)], { type: "image/svg+xml" }));
    this.urls.push(url);
    const img = el("img");
    img.alt = "";
    img.decoding = "async";
    img.draggable = false;
    img.src = url;
    sheet.appendChild(img);
    for (const [target, x, y, lw, lh] of file.text(i).links) {
      const kind = linkKind(target);
      if (!kind) continue;
      const a = el("a", "ot-pmd-link");
      a.href = kind === "external" ? target : "#";
      a.title = target;
      a.setAttribute("aria-label", target);
      Object.assign(a.style, { left: `${(x / w) * 100}%`, top: `${(y / h) * 100}%`, width: `${(lw / w) * 100}%`, height: `${(lh / h) * 100}%` });
      a.addEventListener("click", (e) => {
        e.preventDefault();
        if (kind === "external") openExternal(target);
        else this.goTo(target.slice(1));
      });
      sheet.appendChild(a);
    }
  }

  private goTo(id: string): void {
    const at = this.file?.info.anchors?.[decodeURIComponent(id)];
    if (at) this.scrollToPage(at[0], at[1]);
  }

  private scrollToPage(page: number, y: number): void {
    const sheet = this.sheets[page];
    const h = this.file?.info.height;
    if (!sheet || !h) return;
    const scroller = sheet.closest(".ot-pmd-scroll") as HTMLElement | null;
    if (!scroller) return;
    const box = sheet.getBoundingClientRect();
    const top = scroller.scrollTop + box.top - scroller.getBoundingClientRect().top + (y / h) * box.height - 12;
    scroller.scrollTo({ top: Math.max(0, top) });
  }

  private outline(info: PmdInfo): HTMLSelectElement {
    const select = el("select");
    select.setAttribute("aria-label", t("viewers.pmd.contents"));
    select.appendChild(el("option", undefined, t("viewers.pmd.contents")));
    for (const [level, text, page, y] of info.outline ?? []) {
      const o = el("option", undefined, `${"  ".repeat(Math.max(0, level - 1))}${text}`);
      o.value = `${page}:${y}`;
      select.appendChild(o);
    }
    select.addEventListener("change", () => {
      const [page, y] = select.value.split(":").map(Number);
      if (Number.isFinite(page)) this.scrollToPage(page!, y ?? 0);
      select.selectedIndex = 0;
    });
    return select;
  }

  /** The engine's problems with their lines; for a file it cannot lay out, its text below them. */
  private showProblems(into: HTMLElement, heading: string, info: PmdInfo | null, withRaw = true): void {
    const box = el("div", "ot-pmd-msg");
    box.setAttribute("role", withRaw ? "alert" : "status");
    box.appendChild(el("div", undefined, heading));
    const problems = info?.problems ?? [];
    if (problems.length) {
      const list = el("ul");
      for (const p of problems.slice(0, 50)) {
        const li = el("li", undefined, `${t("viewers.pmd.line", { n: p.line })}: ${p.message} `);
        li.appendChild(el("code", undefined, `[${p.code}]`));
        list.appendChild(li);
      }
      box.appendChild(list);
    }
    into.appendChild(box);
    if (withRaw) into.appendChild(el("pre", "ot-pmd-raw", rawText(this.text)));
  }

  getText(): string {
    return this.text;
  }
  exports(): ExportTarget[] {
    const file = this.file;
    if (!file?.info.valid || file.info.stale) return [];
    return [{ label: "PDF", ext: ".pdf", mime: "application/pdf", build: async () => file.pdf() }];
  }
  printableFile(): Promise<{ bytes: Uint8Array; mime: string } | null> {
    try {
      const file = this.file;
      return Promise.resolve(file?.info.valid && !file.info.stale ? { bytes: file.pdf(), mime: "application/pdf" } : null);
    } catch {
      return Promise.resolve(null);
    }
  }
  selection(): unknown {
    return null;
  }
  focus(): void {}
  dispose(): void {
    this.disposed = true;
    for (const u of this.urls) URL.revokeObjectURL(u);
    this.urls = [];
    this.sheets = [];
    this.file = null;
    this.root?.remove();
    this.root = null;
  }
}

export const pmdViewer: EditorModule = {
  create: () => new PmdInstance(),
};
