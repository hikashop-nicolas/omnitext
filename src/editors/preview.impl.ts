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
    .ot-preview-doc img { max-width: 100%; }
    .ot-preview-doc table { border-collapse: collapse; }
    .ot-preview-doc th, .ot-preview-doc td { border: 1px solid var(--border); padding: 5px 9px; }
    .ot-preview-frame { width: 100%; height: 100%; border: 0; background: #fff; }
  `);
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
        frame.srcdoc = view.html;
        wrap.appendChild(frame);
      } else {
        const doc = document.createElement("div");
        doc.className = "ot-preview-doc";
        doc.innerHTML = view.html; // format guarantees this is sanitized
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
