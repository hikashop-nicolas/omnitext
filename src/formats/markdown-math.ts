import type { MarkedExtension, Tokens } from "marked";

// Math in Markdown, as GitHub and the Rich view (remark-math) read it: $…$ inline, $$…$$ on their
// own lines or ```math fences as blocks. A $ must hug its formula ("$5 and $10" stays text).
// It renders a placeholder carrying the TeX; the preview typesets it (src/editors/preview-math.ts).

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function mathPlaceholder(tex: string, block: boolean, source: string): string {
  const tag = block ? "div" : "span";
  return `<${tag} class="ot-math${block ? " ot-math-block" : ""}" data-tex="${esc(tex)}">${esc(source)}</${tag}>`;
}

const INLINE = /^\$(?!\s)((?:\\.|[^\\$\n])+?)(?<!\s)\$(?!\d)/;
const INLINE_DISPLAY = /^\$\$(?!\$)((?:\\.|[^\\$])+?)\$\$/;
const BLOCK = /^ {0,3}\$\$[ \t]*\n([\s\S]*?)\n {0,3}\$\$[ \t]*(?:\n+|$)/;

interface MathToken extends Tokens.Generic { tex: string }

export const markdownMath: MarkedExtension = {
  extensions: [
    {
      name: "mathBlock",
      level: "block",
      start: (src) => src.match(/^ {0,3}\$\$/m)?.index,
      tokenizer(src) {
        const m = BLOCK.exec(src);
        return m ? { type: "mathBlock", raw: m[0], tex: m[1].trim() } : undefined;
      },
      renderer: (token) => mathPlaceholder((token as MathToken).tex, true, (token as MathToken).raw.trim()) + "\n",
    },
    {
      name: "mathInline",
      level: "inline",
      start: (src) => src.indexOf("$") < 0 ? undefined : src.indexOf("$"),
      tokenizer(src) {
        const d = INLINE_DISPLAY.exec(src);
        if (d) return { type: "mathInline", raw: d[0], tex: d[1].trim(), display: true };
        const m = INLINE.exec(src);
        return m ? { type: "mathInline", raw: m[0], tex: m[1] } : undefined;
      },
      renderer: (token) => mathPlaceholder((token as MathToken).tex, !!token.display, (token as MathToken).raw),
    },
  ],
  renderer: {
    code({ lang, text }) {
      return lang?.trim().toLowerCase() === "math" ? mathPlaceholder(text, true, text) + "\n" : false;
    },
  },
};
