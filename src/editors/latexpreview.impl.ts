import { ensureKatexFonts } from "./preview-math";
import { renderTolerantAsync } from "../formats/latex-tolerant";
import { draftLatex, lazyLatex, typesetMath } from "../formats/latex-render";
import { drawPictures, stillSkipped } from "./latex-drawings";
import { t } from "../i18n";
import type { EditorInstance, EditorModule, EditorMountContext } from "../core/types";

// Read-only LaTeX preview: renders the .tex source to HTML with latex.js (a faithful
// subset, no PDF, no arbitrary packages) inside a shadow root so its stylesheet does not
// leak into the app. The stylesheet + KaTeX woff2 fonts are served from public/latexjs/
// (see scripts/copy-latex-assets.mjs); Computer Modern body fonts are omitted, so body
// text falls back to a system serif while math renders correctly.

class LatexPreviewInstance implements EditorInstance {
  private text = "";
  private host: HTMLElement | null = null;

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    this.text = ctx.text;
    const host = document.createElement("div");
    host.style.cssText = "height:100%;overflow:auto;background:#fff;";
    const root = host.attachShadow({ mode: "open" });
    this.host = host;

    const style = document.createElement("style");
    style.textContent =
      ".latex-body{max-width:760px;margin:0 auto;padding:32px 28px;color:#111;}" +
      ".latex-err{color:#b00;font:13px/1.5 ui-monospace,Menlo,monospace;padding:20px;white-space:pre-wrap;}" +
      ".latex-skipped-note{max-width:760px;margin:12px auto 0;padding:8px 12px;border-radius:6px;background:#f4f4f5;" +
      "color:#555;font:13px/1.45 system-ui,sans-serif;}" +
      ".latex-waiting{color:#777;font:13px/1.45 system-ui,sans-serif;}" +
      ".ot-latex-table{border-collapse:collapse;margin:1em auto;text-indent:0;}" +
      ".ot-latex-table td{padding:2px 8px;vertical-align:top;}" +
      ".ot-latex-skipped{display:inline-block;margin:2px 0;padding:2px 8px;border:1px dashed #999;border-radius:4px;" +
      "color:#666;font:12px/1.4 ui-monospace,Menlo,monospace;text-indent:0;}" +
      ".ot-latex-drawing{display:inline-block;vertical-align:middle;max-width:100%;text-indent:0;}" +
      ".ot-latex-drawing svg{display:block;max-width:100%;height:auto;}" +
      "p:has(> .ot-latex-drawing:only-child){text-align:center;text-indent:0;}" +
      ".ot-latex-chem{display:inline-flex;flex-direction:column;align-items:center;vertical-align:middle;max-width:100%;text-indent:0;}" +
      ".ot-latex-chem svg{display:block;max-width:100%;height:auto;overflow:visible;}" +
      ".ot-latex-chem-name{font-size:.9em;margin-top:.2em;}";
    // the class option's font size sets the lengths, as LaTeX.js's own page does
    const size = /\\documentclass\s*\[[^\]]*\b(11|12)pt\b/.exec(ctx.text)?.[1] ?? "10";
    root.append(style, link("latexjs/css/article.css"), link(`latexjs/css/size${size}.css`), link("latexjs/css/katex.css"));
    ensureKatexFonts();

    const body = document.createElement("div");
    body.className = "latex-body";
    const waiting = document.createElement("div");
    waiting.className = "latex-waiting";
    waiting.textContent = t("viewers.latexPreview.rendering");
    body.append(waiting);
    const alive = () => this.host === host;
    // Repairs run between turns of the event loop, so a large document never freezes the app
    renderTolerantAsync(
      ctx.text,
      lazyLatex,
      { notShown: t("viewers.latexPreview.notShown"), budgetMs: 60_000, draft: draftLatex },
      alive,
    ).then((r) => {
      if (!r || !alive()) return;
      body.replaceChildren(r.fragment);
      void typesetMath(body, alive);
      const note = document.createElement("div");
      note.className = "latex-skipped-note";
      const showNote = (list: string[]) => {
        if (list.length) note.textContent = t("viewers.latexPreview.skipped", { list: list.join(", ") });
        else note.remove();
      };
      showNote(r.skipped);
      if (r.skipped.length) root.insertBefore(note, body);
      // TikZ pictures are drawn after the text shows; the note then names only what stayed boxed
      if (body.querySelector("[data-tikz]")) {
        void drawPictures(body, ctx.text, alive).then((failed) => {
          if (alive()) showNote(stillSkipped(r.skipped, failed));
        });
      }
    }, (e) => {
      if (!alive()) return;
      body.className = "latex-err";
      body.textContent = t("viewers.latexPreview.error") + "\n" + ((e as Error)?.message ?? String(e));
    });
    root.appendChild(body);
    container.appendChild(host);
  }

  getText(): string {
    return this.text; // read-only
  }

  selection(): unknown {
    return null;
  }

  focus(): void {
    this.host?.focus?.();
  }

  dispose(): void {
    this.host?.remove();
    this.host = null;
  }
}

function link(href: string): HTMLLinkElement {
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = href;
  return l;
}

export const latexPreviewEditor: EditorModule = {
  create: () => new LatexPreviewInstance(),
};
