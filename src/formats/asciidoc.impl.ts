import { StreamLanguage } from "@codemirror/language";
import type { FormatModule, ParseResult, PreviewView, ViewKind } from "../core/types";
import { asciidocMode } from "./asciidoc-mode";
import { cleanPreviewHtml } from "./preview-html";

// Secure mode: include:: becomes a link and nothing is read from disk or the network.
const OPTIONS = {
  safe: "secure",
  standalone: false,
  attributes: { showtitle: "", "source-highlighter": null, icons: null },
};

export async function asciidocToHtml(text: string): Promise<string> {
  const { convert, LoggerManager, NullLogger } = await import("@asciidoctor/core");
  LoggerManager.logger = new NullLogger(); // warnings about the document are not app errors
  const html = await convert(diagramsAsSource(text), OPTIONS);
  return markLatexMath(cleanPreviewHtml(String(html)));
}

/** [mermaid] and [graphviz] blocks as source blocks of their language, which the preview draws;
 *  without the diagram extension Asciidoctor would drop the name. Target and format options go. */
export function diagramsAsSource(text: string): string {
  return text.replace(/^\[(mermaid|graphviz)(?:,[^\]\n]*)?\][ \t]*$/gm, (_, name: string) => `[source,${name === "graphviz" ? "dot" : name}]`);
}

const INLINE_LATEX = /\\\(([\s\S]+?)\\\)/g;
const BLOCK_LATEX = /^\s*\\\[([\s\S]*)\\\]\s*$/;

// Asciidoctor leaves latexmath as \(…\) and \[…\] for a script to typeset; these become math
// placeholders for the preview (asciimath, the default stem, stays as written). Code is left alone.
export function markLatexMath(html: string): string {
  if (!html.includes("\\(") && !html.includes("\\[")) return html;
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  const doc = tpl.content.ownerDocument!;
  const spot = (tex: string, block: boolean, source: string) => {
    const el = doc.createElement(block ? "div" : "span");
    el.className = block ? "ot-math ot-math-block" : "ot-math";
    el.setAttribute("data-tex", tex);
    el.textContent = source;
    return el;
  };
  for (const box of Array.from(tpl.content.querySelectorAll(".stemblock > .content"))) {
    const m = BLOCK_LATEX.exec(box.textContent ?? "");
    if (m && !box.querySelector("*")) box.replaceChildren(spot(m[1].trim(), true, box.textContent!.trim()));
  }
  const walker = doc.createTreeWalker(tpl.content, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!(n.parentElement?.closest("pre, code, .ot-math")) && (n as Text).data.includes("\\(")) texts.push(n as Text);
  }
  for (const node of texts) {
    const frag = doc.createDocumentFragment();
    let at = 0;
    for (const m of node.data.matchAll(INLINE_LATEX)) {
      frag.append(node.data.slice(at, m.index), spot(m[1], false, m[0]));
      at = m.index! + m[0].length;
    }
    frag.append(node.data.slice(at));
    node.replaceWith(frag);
  }
  return tpl.innerHTML;
}

export const asciidocImpl: FormatModule = {
  parse(text): ParseResult {
    return { ok: true, model: text, diagnostics: [] };
  },
  serialize(model) {
    return String(model);
  },
  toView(model, view: ViewKind): unknown {
    if (view !== "preview") throw new Error(`asciidoc cannot project to view "${view}"`);
    const out: PreviewView = { html: asciidocToHtml(String(model)), sandbox: false };
    return out;
  },
  language() {
    return StreamLanguage.define(asciidocMode);
  },
};
