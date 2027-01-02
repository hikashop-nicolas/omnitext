import type {
  EditorInstance,
  EditorModule,
  EditorMountContext,
  PreviewView,
  ViewPosition,
} from "../core/types";
import { injectStyle } from "./ui/dom";
import { ScrollPosition } from "./ui/position";
import { DomTextZoom } from "./text-zoom";
import { t } from "../i18n";
import { openExternal } from "../core/external";
import { HEADING_ID_PREFIX } from "../formats/preview-html";
import { showWithWebPictures, webPictureHosts } from "./web-pictures";
import { requestWebPictures } from "../remote-consent";
import { colourCodeBlocks } from "./code-colours";
import { typesetMath } from "./preview-math";
import { drawDiagrams, lightDiagrams } from "./preview-diagrams";
import { dropPageFonts, webSheet } from "./ui/paper";

// Read-only preview editor. It asks the format for a "preview" view (ready-to-display
// HTML) and renders it: inline in a shadow root when the format already sanitized it
// (Markdown, AsciiDoc), so the document's own styles apply to it alone, or in a sandboxed
// iframe for untrusted markup (HTML). getText returns the source unchanged.

const STYLE_ID = "omnitext-preview-style";

const PREVIEW_CSS = `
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
    .ot-preview-doc .ot-diagram { margin: 1em 0; overflow-x: auto; text-align: center; }
    .ot-preview-doc .ot-diagram svg { max-width: 100%; height: auto; }
    .ot-preview-doc .ot-diagram.is-graphviz svg { border-radius: 6px; }
    .ot-preview-doc:has(> .ot-diagram:only-child) { max-width: none; }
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
    .ot-preview-doc .footnotes { border-top: 1px solid var(--border); margin-top: 2em; font-size: .9em; }
    .ot-preview-doc .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden;
      clip: rect(0 0 0 0); white-space: nowrap; }
    .ot-preview-doc .ot-math-block { margin: 1em 0; overflow-x: auto; overflow-y: hidden; }
    .ot-preview-doc .ot-math:not(.ot-math-done) { font-family: ui-monospace, Menlo, Consolas, monospace; }
    .ot-preview-doc #footnotes { border-top: 1px solid var(--border); margin-top: 2em; font-size: .9em; }
    .ot-preview-doc table { border-collapse: collapse; }
    .ot-preview-doc .ot-table-scroll { overflow-x: auto; }
    .ot-preview-doc th, .ot-preview-doc td { border: 1px solid var(--border); padding: 5px 9px; }
    .ot-preview-doc .halign-center { text-align: center; } .ot-preview-doc .halign-right { text-align: right; }
    .ot-preview-doc .valign-middle { vertical-align: middle; } .ot-preview-doc .valign-bottom { vertical-align: bottom; }
    .ot-preview-doc .valign-top { vertical-align: top; }
    .ot-preview-doc table.frame-none, .ot-preview-doc table.frame-sides, .ot-preview-doc table.frame-ends { border: 0; }
    .ot-preview-doc table.frame-sides { border-left: 1px solid var(--border); border-right: 1px solid var(--border); }
    .ot-preview-doc table.frame-ends { border-top: 1px solid var(--border); border-bottom: 1px solid var(--border); }
    .ot-preview-doc table.grid-none > * > tr > * { border-width: 0; }
    .ot-preview-doc table.grid-rows > * > tr > * { border-left-width: 0; border-right-width: 0; }
    .ot-preview-doc table.grid-cols > * > tr > * { border-top-width: 0; border-bottom-width: 0; }
    .ot-preview-doc table.frame-none > * > tr > :first-child,
    .ot-preview-doc table.frame-ends > * > tr > :first-child { border-left-width: 0; }
    .ot-preview-doc table.frame-none > * > tr > :last-child,
    .ot-preview-doc table.frame-ends > * > tr > :last-child { border-right-width: 0; }
    .ot-preview-doc table:is(.frame-none, .frame-sides) > thead > tr:first-child > *,
    .ot-preview-doc table:is(.frame-none, .frame-sides):not(:has(> thead)) > tbody:first-of-type > tr:first-child > * {
      border-top-width: 0; }
    .ot-preview-doc table.frame-none > :last-child > tr:last-child > *,
    .ot-preview-doc table.frame-sides > :last-child > tr:last-child > * { border-bottom-width: 0; }
    .ot-preview-doc .hdlist td { border: 0; padding: 4px 16px 4px 0; vertical-align: top; }
    .ot-preview-doc .hdlist1 { font-weight: 600; }
    .ot-preview-doc .verseblock pre { background: none; padding: 0 0 0 14px; border-radius: 0;
      border-left: 3px solid var(--border); font-family: inherit; white-space: pre-wrap; }
    .ot-preview-doc .verseblock + .attribution, .ot-preview-doc .verseblock .attribution { color: var(--muted); }
    .ot-preview-doc ul.checklist { list-style: none; padding-left: 1.2em; }
    /* Markdown (GitHub-flavoured): alerts, task lists, front matter */
    .ot-preview-doc .markdown-alert { margin: 1em 0; padding: 1px 14px; border-left: 3px solid var(--accent); }
    .ot-preview-doc .markdown-alert-title { margin: .5em 0 .3em; font-weight: 600; color: var(--accent); }
    .ot-preview-doc .markdown-alert-tip { border-left-color: #30a46c; }
    .ot-preview-doc .markdown-alert-tip > .markdown-alert-title { color: #30a46c; }
    .ot-preview-doc .markdown-alert-important { border-left-color: #9254de; }
    .ot-preview-doc .markdown-alert-important > .markdown-alert-title { color: #9254de; }
    .ot-preview-doc .markdown-alert-warning { border-left-color: #d9822b; }
    .ot-preview-doc .markdown-alert-warning > .markdown-alert-title { color: #d9822b; }
    .ot-preview-doc .markdown-alert-caution { border-left-color: #e5484d; }
    .ot-preview-doc .markdown-alert-caution > .markdown-alert-title { color: #e5484d; }
    .ot-preview-doc li:has(> input[type="checkbox"]:first-child) { list-style: none; }
    .ot-preview-doc li > input[type="checkbox"]:first-child { margin: 0 .45em 0 -1.4em; vertical-align: middle; }
    .ot-preview-doc .ot-front-matter { font-size: .85em; color: var(--muted); }
    .ot-preview-doc details { margin: 1em 0; } .ot-preview-doc summary { cursor: pointer; font-weight: 600; }
    .ot-preview-doc mark { background: rgba(245, 217, 10, .35); color: inherit; padding: 0 2px; }
    .ot-preview-doc hr { border: 0; border-top: 1px solid var(--border); margin: 1.5em 0; }
    .ot-preview-doc dt { font-weight: 600; }
    .ot-preview-doc .conum { display: inline-block; min-width: 1.3em; border-radius: 1em; padding: 0 .3em;
      background: var(--accent); color: var(--canvas); font: bold .8em/1.3em system-ui, sans-serif;
      text-align: center; }
    .ot-preview-doc .colist td { border: 0; padding: 2px 8px 2px 0; vertical-align: top; }
    .ot-preview-doc kbd, .ot-preview-doc b.button { font: .85em ui-monospace, Menlo, Consolas, monospace;
      padding: 1px 5px; border: 1px solid var(--border); border-bottom-width: 2px; border-radius: 4px;
      background: var(--surface); }
    .ot-preview-doc .menuseq, .ot-preview-doc .menuref { font-weight: 600; }
    .ot-preview-doc .lead { font-size: 1.15em; }
    .ot-preview-doc .big { font-size: 1.2em; } .ot-preview-doc .small { font-size: .85em; }
    .ot-preview-doc .underline { text-decoration: underline; }
    .ot-preview-doc .overline { text-decoration: overline; }
    .ot-preview-doc .line-through { text-decoration: line-through; }
    .ot-preview-doc .text-left { text-align: left; } .ot-preview-doc .text-right { text-align: right; }
    .ot-preview-doc .text-center { text-align: center; } .ot-preview-doc .text-justify { text-align: justify; }
    .ot-preview-doc .nowrap pre { white-space: pre; } .ot-preview-doc .pre-wrap pre { white-space: pre-wrap; }
    .ot-preview-doc .red { color: #e5484d; } .ot-preview-doc .green { color: #30a46c; }
    .ot-preview-doc .blue { color: #3e8ef7; } .ot-preview-doc .yellow { color: #d6a91e; }
    .ot-preview-doc .aqua { color: #12a5b5; } .ot-preview-doc .fuchsia { color: #d23cc8; }
    .ot-preview-doc .lime { color: #7cc33a; } .ot-preview-doc .maroon { color: #a63a3a; }
    .ot-preview-doc .navy { color: #4a5fc1; } .ot-preview-doc .olive { color: #8f8f2b; }
    .ot-preview-doc .purple { color: #9254de; } .ot-preview-doc .teal { color: #1f9e8f; }
    .ot-preview-doc .gray, .ot-preview-doc .silver { color: var(--muted); }
    .ot-preview-doc .ot-held-picture { display: inline-block; min-width: 3em; min-height: 1.4em;
      padding: 2px 8px; border: 1px dashed var(--border); border-radius: 4px; color: var(--muted);
      font-size: .9em; }
    /* a document's own styles stay inside its shadow root, and nothing paints outside this box */
    .ot-preview-clip { contain: paint; }
    .ot-preview-frame { width: 100%; height: 100%; border: 0; background: #fff; }
    @media print {
      .ot-preview, .ot-zoom-wrap > .ot-preview { height: auto; overflow: visible; outline: none; background: none; }
      .ot-preview-clip { contain: none; }
      .ot-preview-doc { max-width: none; padding: 0; }
      .ot-preview-doc pre { white-space: pre-wrap; overflow-wrap: anywhere; overflow: visible; }
      .ot-preview-doc .ot-diagram svg { min-width: 0 !important; max-height: 95vh; }
    }
  `;

function ensureStyles(): void {
  injectStyle(STYLE_ID, PREVIEW_CSS);
}

// A page for the sandboxed frame, behind a CSP: web pictures, styles and fonts load only once
// allowed, players stay open (they wait for play), and the document's own scripts never run.
// One script of ours, let in by a nonce, hands link clicks to the app to open in the browser.
const LINK_SCRIPT =
  'document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[href]");if(!a)return;' +
  // a #fragment would reload a srcdoc frame blank, so the script scrolls to it instead
  'var h=a.getAttribute("href");e.preventDefault();if(h.charAt(0)==="#"){var id=decodeURIComponent(h.slice(1));' +
  'var t=document.getElementById(id)||document.getElementsByName(id)[0];if(t)t.scrollIntoView();return}' +
  'parent.postMessage({otOpen:a.href},"*")},true)';

export function lockedPage(page: Document, web: boolean): string {
  const copy = page.cloneNode(true) as Document;
  const nonce = crypto.randomUUID().replace(/-/g, "");
  const meta = copy.createElement("meta");
  meta.httpEquiv = "Content-Security-Policy";
  const src = web ? "* data: blob:" : "data: blob:";
  meta.content = `default-src 'none'; script-src 'nonce-${nonce}'; img-src ${src}; ` +
    `style-src 'unsafe-inline' ${web ? "*" : ""}; font-src ${src}; media-src * data: blob:`;
  const script = copy.createElement("script");
  script.setAttribute("nonce", nonce); // the property alone is not serialized
  script.textContent = LINK_SCRIPT;
  copy.head.prepend(meta, script);
  return (page.doctype ? "<!DOCTYPE html>" : "") + copy.documentElement.outerHTML;
}

// Links in a preview: web and mail addresses open in the browser, #anchors scroll the preview,
// anything else (a relative file) does nothing rather than navigate the app away.
function followLink(e: MouseEvent): void {
  const a = (e.target as Element | null)?.closest?.("a[href]");
  if (!a) return;
  e.preventDefault();
  const href = a.getAttribute("href") ?? "";
  if (href.startsWith("#")) {
    const id = CSS.escape(decodeURIComponent(href.slice(1)));
    const root = e.currentTarget as HTMLElement;
    const target = root.querySelector(`[id="${id}"], [name="${id}"], [id="${HEADING_ID_PREFIX}${id}"]`);
    target?.scrollIntoView({ block: "start" });
  } else {
    openExternal(href);
  }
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
  /** A sandboxed page scrolls inside its frame, out of reach: only inline previews keep a position. */
  private place = new ScrollPosition(() => this.outer);
  private zoom: DomTextZoom | null = null;
  /** The sandboxed page as the frame shows it. */
  private page: { html: string; web: boolean } | null = null;
  private onMessage: ((e: MessageEvent) => void) | null = null;

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    ensureStyles();
    this.text = ctx.text;
    const wrap = document.createElement("div");
    wrap.className = "ot-preview";

    let inline = false;
    const fmt = ctx.format;
    if (!fmt?.toView) {
      wrap.textContent = t("viewers.noPreview");
    } else {
      const view = fmt.toView(fmt.parse(ctx.text).model, "preview") as PreviewView;
      if (view.sandbox) {
        const frame = document.createElement("iframe");
        frame.className = "ot-preview-frame";
        // no same-origin: the page cannot reach the app; its CSP lets only our link script run
        frame.setAttribute("sandbox", "allow-scripts");
        this.onMessage = (e: MessageEvent) => {
          const href = (e.data as { otOpen?: unknown } | null)?.otOpen;
          if (e.source === frame.contentWindow && typeof href === "string") openExternal(href);
        };
        window.addEventListener("message", this.onMessage);
        const name = ctx.filename ?? "";
        whenReady(view.html, (html) => {
          const page = new DOMParser().parseFromString(html, "text/html");
          const show = (web: boolean): void => {
            frame.srcdoc = lockedPage(page, web);
            this.page = { html: frame.srcdoc, web };
          };
          show(false);
          const hosts = webPictureHosts(page);
          if (hosts.length) void requestWebPictures(hosts, name).then((ok) => { if (ok) show(true); });
        }, () => {});
        wrap.appendChild(frame);
      } else {
        const clip = document.createElement("div");
        clip.className = "ot-preview-clip";
        const host = clip.appendChild(document.createElement("div"));
        const shadow = host.attachShadow({ mode: "open" });
        const sheet = document.createElement("style");
        sheet.textContent = PREVIEW_CSS;
        const doc = document.createElement("div");
        doc.className = "ot-preview-doc";
        shadow.append(sheet, doc);
        inline = true;
        // format guarantees this is sanitized; an async converter fills it in when done
        whenReady(view.html, (html) => {
          const tpl = document.createElement("template"); // inert until its web pictures are allowed
          tpl.innerHTML = html;
          showWithWebPictures(tpl.content, doc, ctx.filename ?? "");
          void drawDiagrams(doc, () => clip.isConnected);
          void colourCodeBlocks(doc, shadow);
          void typesetMath(doc, shadow);
        }, (e) => { doc.textContent = String((e as Error)?.message ?? e); });
        doc.addEventListener("click", followLink);
        wrap.appendChild(clip);
      }
    }

    this.wrap = wrap;
    if (inline) {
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

  async printable(): Promise<HTMLElement | null> {
    dropPageFonts();
    if (this.page) return webSheet(this.page);
    const shown = this.wrap?.querySelector(".ot-preview-clip > div")?.shadowRoot;
    if (!shown) return null;
    const host = document.createElement("div");
    const shadow = host.attachShadow({ mode: "open" });
    shadow.append(...Array.from(shown.childNodes, (n) => n.cloneNode(true)));
    shadow.querySelector("#ot-code-dark")?.remove(); // its colours are for a dark page
    await lightDiagrams(shadow);
    return host;
  }

  selection(): unknown {
    return null;
  }

  getPosition(): ViewPosition | null {
    return this.place.get();
  }

  setPosition(pos: ViewPosition): void {
    this.place.set(pos);
  }

  focus(): void {
    this.wrap?.focus?.();
  }

  dispose(): void {
    if (this.onMessage) window.removeEventListener("message", this.onMessage);
    this.onMessage = null;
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
