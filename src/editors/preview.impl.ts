import type {
  EditorInstance,
  EditorModule,
  EditorMountContext,
  PreviewView,
} from "../core/types";
import { injectStyle } from "./ui/dom";
import { DomTextZoom } from "./text-zoom";
import { t } from "../i18n";

// Read-only preview editor. It asks the format for a "preview" view (ready-to-display
// HTML) and renders it: inline when the format already sanitized it (Markdown), or in
// a sandboxed iframe for untrusted markup (HTML). getText returns the source unchanged.

const STYLE_ID = "omnitext-preview-style";

function ensureStyles(): void {
  injectStyle(STYLE_ID, `
    .ot-preview { height: 100%; overflow: auto; background: var(--canvas); }
    .ot-zoom-wrap > .ot-preview { flex: 1 1 auto; min-height: 0; height: auto; }
    /* sized by the status bar's text size; the width in em keeps the line length as it grows */
    .ot-preview-doc {
      max-width: 53em; margin: 0 auto; padding: 28px 34px;
      font: calc(15px * var(--ot-zoom, 1))/1.65 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      color: var(--text);
    }
    .ot-preview-doc h1, .ot-preview-doc h2 {
      border-bottom: 1px solid var(--border); padding-bottom: .2em;
    }
    .ot-preview-doc pre {
      background: var(--surface); padding: 12px 14px; border-radius: 7px; overflow: auto;
    }
    .ot-preview-doc code {
      background: var(--surface); padding: 1px 5px; border-radius: 4px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }
    .ot-preview-doc pre code { background: none; padding: 0; }
    .ot-preview-doc img, .ot-preview-doc video { max-width: 100%; }
    .ot-preview-doc audio { width: min(100%, 28em); }
    /* AsciiDoc (Asciidoctor) blocks */
    .ot-preview-doc .title, .ot-preview-doc #toctitle { font-weight: 600; margin: 1em 0 .35em; }
    .ot-preview-doc .toc { border: 1px solid var(--border); border-radius: 7px; padding: 2px 18px 8px;
      margin-bottom: 1.5em; background: var(--surface); }
    .ot-preview-doc .toc ul { list-style: none; padding-left: 1.1em; margin: .2em 0; }
    .ot-preview-doc .toc > ul { padding-left: 0; }
    .ot-preview-doc .admonitionblock > table { border: 0; margin: 1em 0; width: 100%; }
    .ot-preview-doc .admonitionblock td { border: 0; vertical-align: top; }
    .ot-preview-doc .admonitionblock td.icon { width: 1%; white-space: nowrap; padding-right: 14px;
      border-right: 3px solid var(--accent); }
    .ot-preview-doc .admonitionblock td.icon .title { margin: 0; text-transform: uppercase;
      font-size: .78em; letter-spacing: .06em; color: var(--accent); }
    .ot-preview-doc .admonitionblock.warning td.icon, .ot-preview-doc .admonitionblock.caution td.icon {
      border-right-color: #d9822b; }
    .ot-preview-doc .admonitionblock.warning .title, .ot-preview-doc .admonitionblock.caution .title {
      color: #d9822b; }
    .ot-preview-doc .exampleblock > .content, .ot-preview-doc .sidebarblock > .content {
      border: 1px solid var(--border); border-radius: 7px; padding: 4px 16px; }
    .ot-preview-doc .sidebarblock > .content { background: var(--surface); }
    .ot-preview-doc .quoteblock blockquote, .ot-preview-doc blockquote {
      margin: 1em 0; padding-left: 14px; border-left: 3px solid var(--border); color: var(--muted); }
    .ot-preview-doc .quoteblock .attribution { color: var(--muted); font-size: .9em; }
    .ot-preview-doc table.stretch { width: 100%; }
    .ot-preview-doc .tableblock p { margin: 0; }
    .ot-preview-doc .dlist dt { font-weight: 600; }
    .ot-preview-doc .imageblock, .ot-preview-doc .videoblock { margin: 1em 0; }
    .ot-preview-doc #footnotes { border-top: 1px solid var(--border); margin-top: 2em; font-size: .9em; }
    .ot-preview-doc table { border-collapse: collapse; }
    .ot-preview-doc th, .ot-preview-doc td { border: 1px solid var(--border); padding: 5px 9px; }
    .ot-preview-frame { width: 100%; height: 100%; border: 0; background: #fff; }
  `);
}

// Sets a string at once (no flash), a promise when it settles.
function whenReady(html: string | Promise<string>, set: (h: string) => void, fail: (e: unknown) => void): void {
  if (typeof html === "string") set(html);
  else html.then(set, fail);
}

class PreviewInstance implements EditorInstance {
  private text = "";
  private wrap: HTMLElement | null = null;
  private outer: HTMLElement | null = null;
  private zoom: DomTextZoom | null = null;

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    ensureStyles();
    this.text = ctx.text;
    const wrap = document.createElement("div");
    wrap.className = "ot-preview";

    const fmt = ctx.format;
    if (!fmt?.toView) {
      wrap.textContent = t("viewers.noPreview");
    } else {
      const view = fmt.toView(fmt.parse(ctx.text).model, "preview") as PreviewView;
      if (view.sandbox) {
        const frame = document.createElement("iframe");
        frame.className = "ot-preview-frame";
        frame.setAttribute("sandbox", ""); // no scripts, no same-origin
        whenReady(view.html, (html) => { frame.srcdoc = html; }, () => {});
        wrap.appendChild(frame);
      } else {
        const doc = document.createElement("div");
        doc.className = "ot-preview-doc";
        // format guarantees this is sanitized; an async converter fills it in when done
        whenReady(view.html, (html) => { doc.innerHTML = html; },
          (e) => { doc.textContent = String((e as Error)?.message ?? e); });
        wrap.appendChild(doc);
      }
    }

    this.wrap = wrap;
    if (wrap.querySelector(".ot-preview-doc")) {
      // Text we lay out ourselves gets a text size and fullscreen; a sandboxed page keeps its own.
      const outer = document.createElement("div");
      outer.className = "ot-zoom-wrap";
      outer.appendChild(wrap);
      container.appendChild(outer);
      this.outer = outer;
      this.zoom = new DomTextZoom(outer, wrap);
    } else {
      container.appendChild(wrap);
    }
  }

  statusItems(): HTMLElement | null {
    return this.zoom?.bar.el ?? null;
  }

  getText(): string {
    return this.text; // read-only
  }

  selection(): unknown {
    return null;
  }

  focus(): void {
    this.wrap?.focus?.();
  }

  dispose(): void {
    this.zoom?.dispose();
    this.zoom = null;
    this.outer?.remove();
    this.outer = null;
    this.wrap?.remove();
    this.wrap = null;
  }
}

export const previewEditor: EditorModule = {
  create: () => new PreviewInstance(),
};
