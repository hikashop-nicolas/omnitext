import { LanguageDescription, defaultHighlightStyle, type HighlightStyle } from "@codemirror/language";
import { highlightTree } from "@lezer/highlight";
import { oneDarkHighlightStyle } from "@codemirror/theme-one-dark";

// Colours the code blocks of a rendered preview as the text editor colours code: the same
// parsers (loaded per language, on first use) and the same light or dark highlight style.

const MAX_CODE = 200_000; // past this a block stays plain; parsing it would stall the preview

/** The language a rendered block names: language-x (Markdown, AsciiDoc) or data-lang (AsciiDoc). */
export function codeLanguage(code: Element): string | null {
  const named = code.getAttribute("data-lang") ?? /(?:^|\s)language-(\S+)/.exec(code.className)?.[1];
  return named ? named.toLowerCase() : null;
}

function styleFor(): HighlightStyle {
  const dark = typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  return dark ? oneDarkHighlightStyle : defaultHighlightStyle;
}

// Wraps the highlighted ranges of each text node in spans, so what sits inside the code
// (AsciiDoc callout markers) is kept.
function paint(code: Element, ranges: [number, number, string][]): void {
  const doc = code.ownerDocument;
  const walker = doc.createTreeWalker(code, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
  let offset = 0, r = 0;
  for (const node of nodes) {
    const text = node.data, start = offset, end = offset + text.length;
    offset = end;
    while (r < ranges.length && ranges[r][1] <= start) r++;
    if (r >= ranges.length || ranges[r][0] >= end) continue;
    const frag = doc.createDocumentFragment();
    let at = start;
    for (let i = r; i < ranges.length && ranges[i][0] < end; i++) {
      const [from, to, cls] = ranges[i];
      const a = Math.max(from, start), b = Math.min(to, end);
      if (a > at) frag.append(text.slice(at - start, a - start));
      const span = doc.createElement("span");
      span.className = cls;
      span.textContent = text.slice(a - start, b - start);
      frag.append(span);
      at = b;
    }
    if (at < end) frag.append(text.slice(at - start));
    node.replaceWith(frag);
  }
}

/** Colours every named code block under root; styles are mounted on the given root (a shadow root). */
export async function colourCodeBlocks(root: ParentNode, styleRoot: Document | ShadowRoot): Promise<void> {
  const blocks = Array.from(root.querySelectorAll("pre code, pre.highlight > code"))
    .map((code) => ({ code, name: codeLanguage(code) }))
    .filter((b): b is { code: Element; name: string } => !!b.name && (b.code.textContent ?? "").length <= MAX_CODE);
  if (!blocks.length) return;
  const { languages } = await import("@codemirror/language-data");
  const style = styleFor();
  const id = style === defaultHighlightStyle ? "ot-code-light" : "ot-code-dark";
  if (style.module && !styleRoot.querySelector(`#${id}`)) {
    const sheet = (styleRoot instanceof Document ? styleRoot : styleRoot.ownerDocument).createElement("style");
    sheet.id = id;
    sheet.textContent = style.module.getRules();
    (styleRoot instanceof Document ? styleRoot.head : styleRoot).append(sheet);
  }
  for (const { code, name } of blocks) {
    const desc = LanguageDescription.matchLanguageName(languages, name, true);
    if (!desc) continue;
    try {
      const support = await desc.load();
      const text = code.textContent ?? "";
      const ranges: [number, number, string][] = [];
      highlightTree(support.language.parser.parse(text), style, (from, to, cls) => ranges.push([from, to, cls]));
      if (ranges.length && code.isConnected) paint(code, ranges);
    } catch {
      // a language that fails to load leaves its block plain
    }
  }
}
