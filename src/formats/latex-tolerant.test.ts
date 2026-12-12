// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { parse, HtmlGenerator } from "latex.js";
import { draftLatex, lazyLatex, renderLatex, typesetMath } from "./latex-render";
import { balanced, displayMath, knownClass, prepare, renderTolerant, renderTolerantAsync, skipCommand } from "./latex-tolerant";

const render = (src: string) => parse(src, { generator: new HtmlGenerator({ hyphenate: false }) }).domFragment();
const doc = (preamble: string, body: string, cls = "article") =>
  `\\documentclass{${cls}}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`;
const show = (src: string) => {
  const r = renderTolerant(src, render, { notShown: "NOT SHOWN" });
  const div = document.createElement("div");
  div.append(r.fragment);
  return { html: div.innerHTML, text: div.textContent ?? "", skipped: r.skipped };
};

describe("renderTolerant", () => {
  it("renders a document LaTeX.js accepts as it is", () => {
    const r = show(doc("", "Hello \\textbf{world}."));
    expect(r.html).toContain(`<span class="bf">world</span>`);
    expect(r.skipped).toEqual([]);
  });

  it("drops preamble commands LaTeX.js does not know, with multi-line arguments", () => {
    const r = show(doc("\\usetikzlibrary{arrows}\n\\hypersetup{\n  colorlinks=true,\n}\n\\clubpenalty = 10000 % no widows", "Body text"));
    expect(r.text).toContain("Body text");
    expect(r.skipped).toEqual(expect.arrayContaining(["\\usetikzlibrary"])); // \hypersetup loads hyperref
  });

  it("braces a braceless argument", () => {
    const r = show(doc("", "\\setlength\\parindent{0pt}Text"));
    expect(r.text).toContain("Text");
  });

  it("keeps the text of an unknown command's arguments", () => {
    const r = show(doc("", "Before \\cvsection{Education} after \\cvsection{Work}."));
    expect(r.text).toContain("Education");
    expect(r.text).toContain("Work");
    expect(r.skipped).toEqual(["\\cvsection"]);
  });

  it("unwraps an unknown environment and boxes a drawing", () => {
    const r = show(doc("", "\\begin{satz}[Name]Inside\\end{satz}\n\n\\begin{tikzpicture}\\draw (0,0) -- (1,1);\\end{tikzpicture}"));
    expect(r.text).toContain("Inside");
    expect(r.text).not.toContain("draw");
    // the box keeps the picture's source for the drawing step
    expect(r.html).toContain('<span class="ot-latex-skipped" data-tikz="\\begin{tikzpicture}\\draw (0,0) -- (1,1);\\end{tikzpicture}">tikzpicture</span>');
    expect(r.skipped).toEqual(["satz", "tikzpicture"]);
  });

  it("renders sections in a class LaTeX.js does not have", () => {
    const r = show(doc("", "\\section{Intro}Text", "scrartcl"));
    expect(r.html).toMatch(/<h\d[^>]*>.*Intro/);
  });

  it("skips a paragraph it cannot repair and keeps the rest", () => {
    const r = show(doc("", "First paragraph.\n\nA & B stray.\n\nLast paragraph."));
    expect(r.text).toContain("First paragraph.");
    expect(r.text).toContain("Last paragraph.");
    expect(r.text).not.toContain("stray");
    expect(r.html).toContain('<span class="ot-latex-skipped">NOT SHOWN</span>');
  });

  it("drops a brace that never closes", () => {
    expect(show(doc("", "Before {unclosed group\n\nAfter")).text).toContain("After");
  });

  it("drops a macro whose expansion fails", () => {
    const r = show(doc("\\newcommand{\\mystrut}{\\nosuchthing x}", "A \\mystrut{} B"));
    expect(r.text).toContain("B");
  });

  it("gives up with the error when nothing can be repaired", () => {
    expect(() => renderTolerant("\\documentclass{article}\n\\begin{document}\n", () => { throw new Error("no location"); })).toThrow("no location");
  });
});

describe("helpers", () => {
  it("skipCommand spans arguments, braceless ones and assignments", () => {
    const t = "\\setlength\\x{2mm} rest";
    expect(t.slice(0, skipCommand(t, 0))).toBe("\\setlength\\x{2mm}");
    const u = "\\foo*[a]{b{c}}\n{d} rest";
    expect(u.slice(0, skipCommand(u, 0))).toBe("\\foo*[a]{b{c}}\n{d}");
    const v = "\\clubpenalty = 10000 % x\nnext";
    expect(v.slice(0, skipCommand(v, 0))).toBe("\\clubpenalty = 10000 % x");
  });

  it("balanced skips escapes and comments", () => {
    const t = "{a\\}b % }\n c}";
    expect(balanced(t, 0)).toBe(t.length);
    expect(balanced("{open", 0)).toBeNull();
  });

  it("knownClass maps classes and keeps options", () => {
    expect(knownClass("\\documentclass[a4paper]{scrartcl}")).toBe("\\documentclass[a4paper]{article}");
    expect(knownClass("\\documentclass{scrbook}")).toBe("\\documentclass{book}");
    expect(knownClass("\\documentclass{scrreprt}")).toBe("\\documentclass{report}");
    expect(knownClass("\\documentclass{book}")).toBe("\\documentclass{book}");
  });
});

describe("repairs that keep the rest intact", () => {
  it("keeps the enclosing argument when dropping an unknown command inside it", () => {
    const r = show(doc("\\author{Team \\href{http://x}{site}\n}\n\\title{T}", "\\maketitle\nBody"));
    expect(r.text).toContain("Body");
  });

  it("drops a \\begin that never ends", () => {
    const r = show(doc("", "\\begin{center}\nCentred\n\nMore"));
    expect(r.text).toContain("More");
  });
});

describe("last resort", () => {
  it("keeps the paragraphs before an error it cannot place", () => {
    const fail = (src: string) => {
      if (src.includes("BROKEN")) throw Object.assign(new Error("groups need to be balanced!"), { location: { start: { offset: src.length } } });
      return render(src);
    };
    const r = renderTolerant(doc("", "First.\n\nSecond.\n\nBROKEN here.\n\nFourth."), fail, { notShown: "NOT SHOWN" });
    const div = document.createElement("div");
    div.append(r.fragment);
    expect(div.textContent).toContain("Second.");
    expect(div.textContent).not.toContain("Fourth.");
    expect(div.innerHTML).toContain('<span class="ot-latex-skipped">NOT SHOWN</span>');
  });
});

describe("prepare", () => {
  it("renders a chapter fragment as a book", () => {
    const r = show("\\chapter{One}\nText of the chapter.");
    expect(r.html).toMatch(/<h1[^>]*>.*One/);
    expect(r.skipped).toEqual([]);
  });

  it("drops what the preview package only uses for cropping", () => {
    const r = show(doc("\\usepackage[active,tightpage]{preview}\n\\setlength\\PreviewBorder{2mm}", "\\begin{preview}Kept\\end{preview}"));
    expect(r.text).toContain("Kept");
    expect(r.skipped).toEqual([]);
  });
});

describe("simpleDefs", () => {
  it("turns simple \\def and \\let into \\providecommand", async () => {
    const { simpleDefs } = await import("./latex-tolerant");
    expect(simpleDefs("\\def\\x{X}")).toBe("\\providecommand{\\x}{X}");
    expect(simpleDefs("\\def\\pair#1#2{(#1,#2)}")).toBe("\\providecommand{\\pair}[2]{(#1,#2)}");
    expect(simpleDefs("\\let\\a=\\b \\a{x} \\let\\c\\relax")).toBe(" \\b{x} \\providecommand{\\c}{}");
    expect(simpleDefs("\\def\\cdf(#1){x}")).toBe("\\def\\cdf(#1){x}");
  });

  it("renders a document using them", () => {
    const r = show(doc("\\def\\pair#1#2{(#1, #2)}\n\\let\\hl\\textbf", "A \\pair{1}{2} and \\hl{bold}."));
    expect(r.text).toContain("(1, 2)");
    expect(r.html).toContain("bold");
    expect(r.skipped).toEqual([]);
  });
});

describe("math, lists and theorems", () => {
  it("renders amsmath display environments with KaTeX", () => {
    const r = show(doc("\\usepackage{amsmath}", "\\begin{align*}\na &= b \\label{eq:a} \\\\\nc &= d \\nonumber\n\\end{align*}\nand \\begin{math}x\\end{math}."));
    expect(r.html).toContain("katex-display");
    expect(r.text).not.toContain("eq:a");
    expect(r.html).not.toContain("NOT SHOWN");
  });

  it("leaves math environments in comments and verbatim alone", () => {
    expect(displayMath("% \\begin{align}x\\end{align}\n")).toBe("% \\begin{align}x\\end{align}\n");
    const v = "\\begin{verbatim}\\begin{equation}x\\end{equation}\\end{verbatim}";
    expect(displayMath(v)).toBe(v);
    expect(displayMath("\\begin{alignat}{2}a&=b\\end{alignat}")).toBe("\\[\\begin{alignedat}{2}a&=b\\end{alignedat}\\]");
  });

  it("keeps an unknown list environment a list", () => {
    const r = show(doc("", "\\begin{cvitems}\n\\item One\n\\item Two\n\\end{cvitems}"));
    expect(r.html).toContain("<ul");
    expect(r.text).toContain("Two");
  });

  it("shows an \\item outside any list as a line of its own", () => {
    const r = show(doc("", "Text\n\\begin{center}\\item[A] item\\end{center}"));
    expect(r.text).toContain("item");
    expect(r.html).not.toContain("NOT SHOWN");
  });

  it("gives an unknown theorem environment a heading", () => {
    const r = show(doc("", "\\begin{satz}[Euklid]\nEs gibt unendlich viele Primzahlen.\n\\end{satz}"));
    expect(r.text).toContain("Satz (Euklid).");
    expect(r.text).toContain("Primzahlen");
  });

  it("forgets an environment whose definition fails", () => {
    const r = show(doc("\\newenvironment{satz}[1]{\\providecommand{}{}#1}{}", "\\begin{satz}{Euklid}\nText.\n\\end{satz}"));
    expect(r.text).toContain("Satz.");
    expect(r.html).not.toContain("NOT SHOWN");
  });

  it("keeps a math formula when dropping an unknown macro used in it", () => {
    const r = show(doc("", "In \\MdR\\ gilt $\\MdR$ und $x$."));
    expect(r.html).not.toContain("NOT SHOWN");
    expect(r.html).not.toContain("katex-display");
  });

  it("drops enumitem options, stray braces and a dropped macro's numbers", () => {
    const r = show(doc("", "\\begin{enumerate}[1.]\n\\item one\n\\end{enumerate}\nText } more \\fontsize{9.3}{11.3}\\selectfont end"));
    expect(r.text).toContain("one");
    expect(r.text).not.toContain("1.]");
    expect(r.text).not.toContain("9.3");
    expect(r.html).not.toContain("NOT SHOWN");
  });

  it("loads hyperref when \\href is used without it", () => {
    expect(prepare("\\documentclass{article}\n\\usepackage{local}\n\\begin{document}\\href{http://a.b}{x}\\end{document}")).toContain("\\usepackage{hyperref}");
    expect(prepare("\\documentclass{article}\\usepackage{url}\\begin{document}\\url{x}\\end{document}")).not.toContain("hyperref");
  });
});

describe("draft render", () => {
  it("repairs with the draft and renders the math only at the end", () => {
    let real = 0;
    const counted = (s: string) => { real++; return renderLatex(s); };
    const r = renderTolerant(doc("", "A $x^2$ \\unknownmacro{kept} and \\begin{foo}b\\end{foo}."), counted, { draft: draftLatex });
    expect(real).toBe(1);
    const div = document.createElement("div");
    div.append(r.fragment);
    expect(div.innerHTML).toContain("katex");
    expect(div.textContent).toContain("kept");
  });
});

describe("lazy math", () => {
  it("leaves placeholders, then typesets them like the real render", async () => {
    const src = doc("", "Inline $x^2$ and\n\\[\\frac{a}{b}\\]\n");
    const div = document.createElement("div");
    div.append(lazyLatex(src));
    expect(div.querySelectorAll("[data-ot-tex]").length).toBe(2);
    await typesetMath(div);
    expect(div.querySelector("[data-ot-tex]")).toBeNull();
    expect(div.querySelector(".katex-display")).not.toBeNull();
    expect(div.textContent).toContain("x2");
  });
});

describe("renderTolerantAsync", () => {
  it("gives the same result as the synchronous render", async () => {
    const src = doc("", "A \\unknownmacro{kept} and \\begin{foo}b\\end{foo}.");
    const r = await renderTolerantAsync(src, render);
    expect(r?.skipped).toEqual(renderTolerant(src, render).skipped);
  });

  it("stops once the preview is gone", async () => {
    const r = await renderTolerantAsync(doc("", "\\unknownmacro x"), render, {}, () => false);
    expect(r).toBeNull();
  });
});
