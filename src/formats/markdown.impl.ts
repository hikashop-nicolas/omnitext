import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { yamlFrontmatter } from "@codemirror/lang-yaml";
import { languages } from "@codemirror/language-data";
import { Marked } from "marked";
import type { FormatModule, ParseResult, PreviewView, ViewKind } from "../core/types";
import { cleanPreviewHtml } from "./preview-html";

// Markdown behavior (lazy-loaded). Text-model: byte-exact editing plus highlighting,
// and a "preview" view rendered with marked and sanitized by cleanPreviewHtml.

const ALERTS = ["note", "tip", "important", "warning", "caution"];
const ALERT_MARK = /^<p>\[!(note|tip|important|warning|caution)\](?:\n|<\/p>\n?)/i;
const FRONT_MATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// GitHub alerts: a quote opening on [!NOTE] (TIP, IMPORTANT, WARNING, CAUTION) becomes a callout.
const md = new Marked({
  renderer: {
    blockquote({ tokens }) {
      const body = this.parser.parse(tokens);
      const m = ALERT_MARK.exec(body);
      if (!m || !ALERTS.includes(m[1].toLowerCase())) return false;
      const kind = m[1].toLowerCase();
      const rest = body.slice(m[0].length);
      const title = kind[0].toUpperCase() + kind.slice(1);
      return `<div class="markdown-alert markdown-alert-${kind}"><p class="markdown-alert-title">${title}</p>` +
        (rest.startsWith("<") || !rest.trim() ? rest : `<p>${rest}`) + "</div>\n";
    },
  },
});

export function renderMarkdown(text: string): string {
  // YAML front matter shows as a block, as on GitHub, instead of a rule and a heading
  const fm = FRONT_MATTER.exec(text);
  const head = fm ? `<pre class="ot-front-matter"><code class="language-yaml">${esc(fm[1])}</code></pre>\n` : "";
  return head + (md.parse(fm ? text.slice(fm[0].length) : text, { async: false }) as string);
}

export const markdownImpl: FormatModule = {
  parse(text): ParseResult {
    return { ok: true, model: text, diagnostics: [] };
  },
  serialize(model) {
    return String(model);
  },
  toView(model, view: ViewKind): unknown {
    if (view !== "preview") throw new Error(`markdown cannot project to view "${view}"`);
    const out: PreviewView = { html: cleanPreviewHtml(renderMarkdown(String(model)), { headingIds: true }), sandbox: false };
    return out;
  },
  language() {
    // GFM (tables, task lists, strikethrough, autolinks) as the preview renders it, YAML front
    // matter, and fenced code in its own language (each loaded when a block first names it)
    return yamlFrontmatter({ content: markdown({ base: markdownLanguage, codeLanguages: languages }) });
  },
};
