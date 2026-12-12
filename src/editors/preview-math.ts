// Typesets the math placeholders of a rendered preview (Markdown $…$, AsciiDoc latexmath) with
// KaTeX, loaded on first use. Its stylesheet and fonts are those the LaTeX preview ships.

/**
 * Fonts declared inside a shadow root are ignored, so KaTeX's @font-face rules go to the page
 * too. Its other rules only match KaTeX's own class names, so nothing else in the app changes.
 */
export function ensureKatexFonts(doc: Document = document): void {
  if (doc.getElementById("ot-katex-fonts")) return;
  const css = doc.createElement("link");
  css.id = "ot-katex-fonts";
  css.rel = "stylesheet";
  css.href = "latexjs/css/katex.css";
  doc.head.append(css);
}

/** Typesets every .ot-math under root; the KaTeX stylesheet goes into styleRoot (a shadow root). */
export async function typesetMath(root: ParentNode, styleRoot: ShadowRoot | Document): Promise<void> {
  const spots = Array.from(root.querySelectorAll<HTMLElement>(".ot-math[data-tex]"));
  if (!spots.length) return;
  const [{ default: katex }] = await Promise.all([import("katex"), import("katex/contrib/mhchem")]);
  ensureKatexFonts(styleRoot instanceof Document ? styleRoot : styleRoot.ownerDocument);
  if (!styleRoot.querySelector("#ot-katex-css")) {
    const css = (styleRoot instanceof Document ? styleRoot : styleRoot.ownerDocument).createElement("link");
    css.id = "ot-katex-css";
    css.rel = "stylesheet";
    css.href = "latexjs/css/katex.css";
    (styleRoot instanceof Document ? styleRoot.head : styleRoot).append(css);
  }
  for (const el of spots) {
    // KaTeX escapes the TeX it is given, and with trust off it leaves \href and friends out
    el.innerHTML = katex.renderToString(el.dataset.tex ?? "", {
      displayMode: el.classList.contains("ot-math-block"),
      throwOnError: false,
      output: "htmlAndMathml",
    });
    el.classList.add("ot-math-done");
  }
}
