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
  const html = await convert(text, OPTIONS);
  return cleanPreviewHtml(String(html));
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
