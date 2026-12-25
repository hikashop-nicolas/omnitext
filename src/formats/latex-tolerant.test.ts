// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { parse, HtmlGenerator } from "latex.js";
import { arraySpecs, draftLatex, lazyLatex, mathMacros, renderLatex, typesetMath } from "./latex-render";
import { balanced, displayMath, intertext, knownClass, prepare, renderTolerant, renderTolerantAsync, skipCommand, splitRows } from "./latex-tolerant";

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
    const r = show(doc("\\myclasssetup{arrows}\n\\hypersetup{\n  colorlinks=true,\n}\n\\clubpenalty = 10000 % no widows", "Body text"));
    expect(r.text).toContain("Body text");
    // the preamble shows nothing itself, so what it loses is not listed
    expect(r.skipped).toEqual([]);
  });

  it("braces a braceless argument", () => {
    const r = show(doc("", "\\setlength\\parindent{0pt}Text"));
    expect(r.text).toContain("Text");
  });

  // Newer LaTeX.js versions refuse a color that is not defined; this one ignores it, so the error is raised here
  const strictColors = (src: string) => {
    const body = src.indexOf("\\begin{document}");
    for (const m of src.matchAll(/\\(?:textcolor|color|colorbox|fcolorbox\{red\})\{(\w+)\}/g)) {
      if (m.index < body || m[1] === "red" || src.includes(`\\definecolor{${m[1]}}`)) continue;
      throw Object.assign(new Error(`undefined color '${m[1]}'`), { location: { start: { offset: m.index + m[0].length } } });
    }
    return render(src);
  };
  const showStrict = (src: string) => {
    const r = renderTolerant(src, strictColors, { notShown: "NOT SHOWN" });
    return { text: r.fragment.textContent ?? "", skipped: r.skipped };
  };

  it("keeps the text of a color that is not defined", () => {
    const r = showStrict(doc("\\usepackage{xcolor}\n\\colorlet{accent}{red!50}",
      "One \\textcolor{accent}{two} three.\n\n{\\color{other} Four} more.\n\n\\colorbox{accent}{Six} \\fcolorbox{red}{third}{seven}."));
    for (const word of ["One", "two", "three", "Four", "more", "Six", "seven"]) expect(r.text).toContain(word);
    expect(r.text).not.toContain("NOT SHOWN");
    expect(r.skipped).toEqual([]);
  });

  it("keeps a table whose text has a color that is not defined", () => {
    const r = showStrict(doc("\\usepackage{xcolor}", "\\begin{tabular}{ll}\n\\textcolor{accent}{Left} & Right\n\\end{tabular}"));
    expect(r.text).toContain("Left");
    expect(r.text).toContain("Right");
    expect(r.skipped).toEqual([]);
  });

  it("gives up on a color that stays refused", () => {
    const refuse = (src: string) => {
      const at = src.indexOf("\\textcolor{accent}");
      if (at >= 0) throw Object.assign(new Error("undefined color 'accent'"), { location: { start: { offset: at } } });
      return render(src);
    };
    const r = renderTolerant(doc("\\usepackage{xcolor}", "First.\n\n\\textcolor{accent}{x}\n\nLast."), refuse, { notShown: "NOT SHOWN" });
    expect(r.fragment.textContent).toContain("First.");
    expect(r.fragment.textContent).toContain("Last.");
  });

  it("keeps the text of an unknown command's arguments", () => {
    const r = show(doc("", "Before \\mysection{Education} after \\mysection{Work}."));
    expect(r.text).toContain("Education");
    expect(r.text).toContain("Work");
    expect(r.skipped).toEqual(["\\mysection"]);
  });

  it("unwraps an unknown environment and boxes a drawing", () => {
    const r = show(doc("", "\\begin{boxed}[Name]Inside\\end{boxed}\n\n\\begin{tikzpicture}\\draw (0,0) -- (1,1);\\end{tikzpicture}"));
    expect(r.text).toContain("Inside");
    expect(r.text).not.toContain("draw");
    // the box keeps the picture's source for the drawing step
    expect(r.html).toContain('<span class="ot-latex-skipped" data-tikz="\\begin{tikzpicture}\\draw (0,0) -- (1,1);\\end{tikzpicture}">tikzpicture</span>');
    expect(r.skipped).toEqual(["boxed", "tikzpicture"]);
  });

  it("renders sections in a class LaTeX.js does not have", () => {
    const r = show(doc("", "\\section{Intro}Text", "scrartcl"));
    expect(r.html).toMatch(/<h\d[^>]*>.*Intro/);
  });

  it("skips a paragraph it cannot repair and keeps the rest", () => {
    const r = show(doc("", "First paragraph.\n\nA \\verb|B stray.\n\nLast paragraph."));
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
    expect(displayMath("\\begin{alignat*}{2}a&=b\\end{alignat*}")).toBe("\\[\\begin{alignedat}{2}a&=b\\end{alignedat}\\]");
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

  it("defines an unknown theorem environment, and gives a proof its heading", () => {
    const r = show(doc("", "\\begin{satz}[Euklid]\nEs gibt unendlich viele Primzahlen.\n\\end{satz}\n\\begin{beweis}\nKlar.\n\\end{beweis}"));
    expect(r.text).toContain("Satz 1 (Euklid)");
    expect(r.text).toContain("Primzahlen");
    expect(r.text).toContain("Beweis.");
    expect(r.skipped).toEqual([]);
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

  it("gives KaTeX the document's own macros, in both renders", async () => {
    const pre = "\\newcommand{\\BV}{\\text{BV}}\n\\newcommand{\\abs}[1]{\\left|#1\\right|}\n\\def\\N{\\mathbb{N}}\n\\DeclareMathOperator{\\sgn}{sgn}";
    const src = prepare(doc(pre, "$f\\in\\BV[a,b]$, $\\abs{x}$, $\\N$ and $\\sgn x$"));
    const lazy = document.createElement("div");
    lazy.append(lazyLatex(src));
    await typesetMath(lazy);
    const real = document.createElement("div");
    real.append(renderLatex(src));
    for (const div of [lazy, real]) {
      expect(div.querySelectorAll(".katex").length).toBe(4);
      // KaTeX marks what it does not know in red
      expect(div.innerHTML).not.toContain("#cc0000");
    }
  });

  it("keeps text-mode definitions away from KaTeX", () => {
    const m = mathMacros("\\newcommand{\\R}{\\mathbb{R}}\\newcommand{\\note}[1]{\\marginpar{#1}}\\newcommand{\\o}[2][x]{#1}\\providecommand{\\bf}{\\normalfont\\bfseries}");
    expect(m["\\R"]).toBe("\\mathbb{R}");
    expect(["\\note", "\\o", "\\bf"].filter((k) => k in m)).toEqual([]);
  });

  it("reads \\def and \\DeclareMathOperator, and the document's own definitions win", () => {
    const m = mathMacros(String.raw`\def\dx{\text{d}x}\def\BV#1{BV(#1)}\def\hl{\vspace{1em}}\DeclareMathOperator{\supp}{supp}\DeclareMathOperator*\esssup{ess\,sup}\newcommand{\second}{2nd}`);
    expect(m["\\dx"]).toBe("\\text{d}x");
    expect(m["\\BV"]).toBe("BV(#1)");
    expect(m["\\hl"]).toBeUndefined();
    expect(m["\\supp"]).toBe("\\operatorname{supp}");
    expect(m["\\esssup"]).toBe("\\operatorname*{ess\\,sup}");
    expect(m["\\second"]).toBe("2nd");
  });

  it("draws common package commands KaTeX lacks: siunitx, \\mathds, \\mbox, \\nicefrac", () => {
    const d = document.createElement("div");
    d.append(renderLatex(doc("", String.raw`$\SI{36}{\kilo\meter\per\second}$, $\num{2000}$, $\mathds{1}_A \mbox{ if } \nicefrac{1}{2}$`)));
    expect(d.querySelector(".katex-error")).toBeNull();
    expect(d.innerHTML).not.toContain("#cc0000");
    expect(d.textContent).toContain("km/s");
  });

  it("marks each numbered row, splitting only the alignment's own rows", () => {
    expect(splitRows(String.raw`a \\ b \begin{cases} 1 \\ 2 \end{cases} {x \\ y} \\[2pt] c`)).toEqual({
      rows: ["a ", String.raw` b \begin{cases} 1 \\ 2 \end{cases} {x \\ y} `, " c"], seps: ["\\\\", "\\\\[2pt]"] });
    expect(displayMath(String.raw`\begin{align} a&=1 \label{x} \\ b&=2 \nonumber \\ c&=3 \tag{$*$} \end{align}`)).toBe(
      String.raw`\[\begin{align} a&=1   \otEq{x}\\ b&=2   \notag\\ c&=3   \otTag{}{$*$}\end{align}\]`);
    expect(displayMath(String.raw`\begin{equation*} n \label{y} \end{equation*}`)).toBe(String.raw`\[ n  \]`);
  });

  it("numbers equations and resolves \\ref and \\eqref to them, in text and in formulas", async () => {
    const src = (cls: string, pre: string) => doc(`\\usepackage{amsmath,amsthm}\\newtheorem{satz}{Satz}${pre}`, String.raw`\chapter{C}\section{S}
By \eqref{sum} and Satz~\ref{sa}.
\begin{equation}\label{sum} a+b=c \end{equation}
\begin{satz}\label{sa} Hi \end{satz}
\begin{align} x &= 1 \\ y &= 2 \nonumber \\ z &= 3 \label{star} \tag{$\ast$} \end{align}
\[ q \overset{\eqref{sum}}{=} r \text{ by } \ref{sa}, \ref{star}, \eqref{late} \]
\begin{equation*} n \end{equation*}
\begin{gather} u \label{late} \end{gather}`, cls);
    for (const [cls, pre, n] of [["report", "", "1.1"], ["article", "\\numberwithin{equation}{section}", "1.1"], ["article", "", "1"]] as const) {
      for (const render of [lazyLatex, renderLatex]) {
        const r = renderTolerant(src(cls, pre).replace(cls === "article" ? "\\chapter{C}" : "@@", ""), render, { draft: draftLatex });
        const d = document.createElement("div");
        d.append(r.fragment);
        await typesetMath(d);
        d.querySelectorAll(".katex-mathml").forEach((m) => m.remove());
        const last = n.replace(/1$/, "3");
        const text = (d.textContent ?? "").replace(/\s+/g, " ");
        expect(text).toContain(`a+b=c(${n})`);
        expect(text.replace(/\u200b/g, "")).toContain(`=3(${n.replace(/1$/, "2")})(∗)`);
        expect(text.replace(/\u200b/g, "")).toContain(`n u(${last})`);
        expect(text).toContain(`By (${n}) and Satz 1.`);
        expect(text).toContain(`q=(${n})r by 1,∗,(${last})`);
        expect(d.innerHTML).not.toContain("#cc0000");
      }
    }
  });

  it("spells array column specs out for KaTeX", () => {
    expect(arraySpecs(String.raw`\left(\begin{array}{*{3}{c}|r@{}l} a\end{array}\right) \begin{array}{*4c} \end{array} \begin{array}{p{2cm}>{\bfseries}c}`)).toBe(
      String.raw`\left(\begin{array}{ccc|rl} a\end{array}\right) \begin{array}{cccc} \end{array} \begin{array}{lc}`);
    const d = document.createElement("div");
    d.append(renderLatex(doc("", String.raw`\[ J = \left(\begin{array}{*{2}{c}} a & b \\ c & d \end{array}\right) \]`)));
    expect(d.innerHTML).not.toContain("#cc0000");
  });

  it("reads \\ensuremath inside math, as siunitx's \\SI in $...$ gives", () => {
    const d = document.createElement("div");
    d.append(renderLatex(doc("\\usepackage{siunitx}", "about $\\SI{19}{\\metre\\squared}$ here")));
    expect(d.querySelector(".katex-error")).toBeNull();
    expect(d.textContent).toContain("19");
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

  it("shows enumitem's inline lists as ordinary lists", () => {
    const r = show(doc("\\usepackage[inline]{enumitem}", "\\begin{enumerate*}[label=(\\roman*)]\\item x \\item y\\end{enumerate*}\n\nAfter."));
    expect(r.text).toContain("After.");
    expect(r.html.match(/<li>/g)?.length).toBe(2);
  });

  it("gives a call short of an argument an empty one", () => {
    const r = show(doc("\\newcommand{\\two}[2]{[#1|#2]}", "A {\\two{x}} B\n\nAfter."));
    expect(r.text).toContain("A [x|]");
    expect(r.text).toContain("After.");
  });

  it("reads a \\def whose name is followed by a fixed sign", () => {
    const src = prepare(doc("", "\\def\\intab*{\\int_a^b}\nText $\\intab* f$.\n\nAfter."));
    expect(src).toContain("\\providecommand{\\intab}{\\int_a^b}");
    expect(src).toContain("$\\intab  f$");
    const div = document.createElement("div");
    div.append(renderLatex(src));
    expect(div.textContent).toContain("After.");
    expect(div.innerHTML).not.toContain("#cc0000");
  });

  it("splits an alignment at \\intertext", () => {
    expect(intertext("\\[\\begin{aligned}a&=b\n\\intertext{so \\(x\\) holds}\nc&=d\\end{aligned}\\]"))
      .toBe("\\[\\begin{aligned}a&=b\n\\end{aligned}\\]\nso \\(x\\) holds\n\\[\\begin{aligned}\nc&=d\\end{aligned}\\]");
    const r = show(doc("\\usepackage{amsmath}", "\\begin{align*}a&=b\\intertext{and}c&=d\\end{align*}\nAfter."));
    expect(r.text).toContain("and");
    expect(r.text).toContain("After.");
    expect(r.html).not.toContain("NOT SHOWN");
  });

  it("reads an unknown environment with a column spec and cells as a table", () => {
    const r = show(doc("", "Packages:\n\\begin{ctab}{lll}\nA& B& C\\\\\nD& E\\\\\n\\end{ctab}\nAfter."));
    expect(r.html).toContain("<table");
    expect(r.text).not.toContain("lll");
    expect(r.text).toContain("After.");
  });
});

