import type { FormatModule, ParseResult, PreviewView, ViewKind } from "../core/types";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// The preview holds the source as a Graphviz block; the preview's diagram pass draws it.
export const graphvizImpl: FormatModule = {
  parse(text): ParseResult {
    return { ok: true, model: text, diagnostics: [] };
  },
  serialize(model) {
    return String(model);
  },
  toView(model, view: ViewKind): unknown {
    if (view !== "preview") throw new Error(`graphviz cannot project to view "${view}"`);
    const out: PreviewView = { html: `<pre class="graphviz">${esc(String(model))}</pre>`, sandbox: false };
    return out;
  },
};
