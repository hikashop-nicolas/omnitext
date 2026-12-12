import { parse, HtmlGenerator } from "latex.js";
import katex from "katex";

// The LaTeX.js renders the preview uses. KaTeX never throws (throwOnError is off), so math cannot
// cause an error, and it is most of the time a large document takes: the repair attempts skip it
// (draftLatex), and the preview typesets it after the text shows (lazyLatex, then typesetMath).

type MathFn = (this: HtmlGenerator, math: string, display: boolean) => Node;
const realMath = (HtmlGenerator.prototype as unknown as { parseMath: MathFn }).parseMath;

function withMath(src: string, parseMath: MathFn): DocumentFragment {
  const g = new HtmlGenerator({ hyphenate: false });
  (g as unknown as { parseMath: MathFn }).parseMath = parseMath;
  return parse(src, { generator: g }).domFragment();
}

export function renderLatex(src: string): DocumentFragment {
  return parse(src, { generator: new HtmlGenerator({ hyphenate: false }) }).domFragment();
}

export function draftLatex(src: string): DocumentFragment {
  return withMath(src, () => document.createTextNode(""));
}

/** Like renderLatex, with each formula left as a placeholder holding its source, for typesetMath. */
export function lazyLatex(src: string): DocumentFragment {
  return withMath(src, function (math, display) {
    // the real wrapper (a font size, if any) around an empty formula
    const out = realMath.call(this, "", display);
    const box = out.nodeType === 1 ? (out as HTMLElement) : document.createElement("span");
    if (box !== out) box.append(out);
    box.dataset.otTex = math;
    if (display) box.dataset.otDisplay = "";
    return box;
  });
}

/** Typesets the placeholders of lazyLatex, a slice at a time so the page stays responsive. */
export async function typesetMath(root: ParentNode, alive: () => boolean = () => true): Promise<void> {
  const boxes = [...root.querySelectorAll<HTMLElement>("[data-ot-tex]")];
  let slice = performance.now();
  for (const box of boxes) {
    if (performance.now() - slice > 40) {
      await new Promise((ok) => setTimeout(ok, 0));
      if (!alive()) return;
      slice = performance.now();
    }
    katex.render(box.dataset.otTex ?? "", box, { displayMode: "otDisplay" in box.dataset, throwOnError: false });
    delete box.dataset.otTex;
    delete box.dataset.otDisplay;
  }
}
