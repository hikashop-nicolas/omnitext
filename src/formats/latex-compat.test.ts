// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { SILENT, compat, compatDefs, conditionals, shortVerb, tabbing, theoremDefs } from "./latex-compat";
import { renderTolerant } from "./latex-tolerant";
import { renderLatex } from "./latex-render";

const doc = (preamble: string, body: string) => `\\documentclass{article}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`;
const show = (src: string) => {
  const r = renderTolerant(src, renderLatex, { notShown: "NOT SHOWN" });
  const div = document.createElement("div");
  div.append(r.fragment);
  return { text: (div.textContent ?? "").replace(/\s+/g, " "), html: div.innerHTML, skipped: r.skipped };
};

describe("conditionals", () => {
  it("keeps the branch a known condition takes", () => {
    expect(conditionals("a\\iffalse b\\else c\\fi d")).toBe("a c d");
    expect(conditionals("\\iftrue x\\fi")).toBe(" x");
    expect(conditionals("\\ifpdf P\\else D\\fi \\ifxetex X\\fi")).toBe(" P ");
  });

  it("follows \\newif flags and drops them", () => {
    const out = conditionals("\\newif\\ifdraft\n\\drafttrue\n\\ifdraft D\\else F\\fi");
    expect(out).not.toContain("draft");
    expect(out).toContain("D");
    expect(out).not.toContain("F");
  });

  it("handles nesting and leaves unknown conditions and \\iff alone", () => {
    expect(conditionals("\\iffalse \\ifx a b \\fi x\\else y\\fi")).toBe(" y");
    expect(conditionals("$a \\iff b$ \\ifx\\a\\b c\\fi")).toBe("$a \\iff b$ \\ifx\\a\\b c\\fi");
  });
});

describe("definitions", () => {
  it("provides only the macros a document uses and does not define", () => {
    expect(compatDefs("\\bf x \\eqref{a}")).toBe("\\providecommand{\\bf}{\\normalfont\\bfseries}\\providecommand{\\eqref}[1]{(\\ref{#1})}");
    expect(compatDefs("\\newcommand{\\eqref}[1]{x} \\eqref{a}")).toBe("");
    expect(compatDefs("\\bfseries")).toBe("");
  });

  it("defines theorem environments nothing defines", () => {
    expect(theoremDefs("", "\\begin{satz}\\begin{thm}\\begin{proof}\\begin{lemma*}")).toBe("\\newtheorem{satz}{Satz}\\newtheorem{thm}{Theorem}");
    expect(theoremDefs("\\newtheorem{thm}{Satz}", "\\begin{thm}")).toBe("");
  });

  it("puts its definitions last in the preamble", () => {
    const out = compat(doc("\\usepackage{x}", "\\euro"));
    expect(out.indexOf("\\providecommand{\\euro}")).toBeLessThan(out.indexOf("\\begin{document}"));
    expect(out.indexOf("\\providecommand{\\euro}")).toBeGreaterThan(out.indexOf("\\usepackage{x}"));
  });

  it("knows which commands hide nothing", () => {
    for (const n of ["\\clubpenalty", "\\setlength", "\\pdfinfo", "\\usetikzlibrary", "\\fancyhead"]) expect(SILENT.test(n)).toBe(true);
    for (const n of ["\\mysection", "\\cvsectionx", "\\inputminted"]) expect(SILENT.test(n)).toBe(false);
  });
});

describe("rendering", () => {
  it("renders documentation macros", () => {
    const r = show(doc("", "\\cs{foo}, \\pkg{amsmath}, \\cmd{\\bar}, \\meta{arg} and \\LuaTeX."));
    // \textlangle is U+2329, without the zero-width spaces after control words
    expect(r.text.replace(/[\u200b\u00ad]/g, "")).toContain("\\foo, amsmath, \\bar, \u2329arg\u232a and LuaTeX.");
    expect(r.skipped).toEqual([]);
  });

  it("renders a CV in the awesome-cv style", () => {
    const r = show(doc("", "\\cvsection{Work}\n\\begin{cventries}\n\\cventry{Developer}{ACME}{Paris}{2020}{\\begin{cvitems}\\item Built things\\end{cvitems}}\n\\end{cventries}"));
    expect(r.html).toMatch(/<h\d[^>]*>Work/);
    for (const t of ["Developer", "ACME", "Paris", "2020", "Built things"]) expect(r.text).toContain(t);
    expect(r.skipped).toEqual([]);
  });

  it("renders a letter", () => {
    const r = show(doc("\\signature{Me}\n\\address{Street}", "\\begin{letter}{Bob}\n\\opening{Dear Bob,}\nText.\n\\closing{Yours,}\n\\end{letter}"));
    for (const t of ["Bob", "Dear Bob,", "Text.", "Yours,"]) expect(r.text).toContain(t);
    expect(r.skipped).toEqual([]);
  });

  it("turns a \\renewcommand of an unknown command into its definition", () => {
    const r = show(doc("\\renewcommand{\\inghead}{Zutaten}", "\\inghead"));
    expect(r.text).toContain("Zutaten");
    expect(r.skipped).toEqual([]);
  });

  it("drops layout settings without listing them", () => {
    const r = show(doc("\\clubpenalty=10000\n\\widowpenalty10000\n\\pdfinfo{/Title (x)}", "\\setlength\\rightskip{0pt plus 3em}\nText."));
    expect(r.text).toContain("Text.");
    expect(r.skipped).toEqual([]);
  });

  it("renders a tabbing as a table", () => {
    expect(tabbing("\\begin{tabbing}\nA: \\= x\\kill\nIBAN: \\> 123\\\\\nBIC: \\> 456\n\\end{tabbing}")).toBe(
      "\\begin{tabular}{ll}IBAN: & 123 \\\\\nBIC: & 456\\end{tabular}",
    );
    const r = show(doc("", "\\begin{tabbing}\nIBAN: \\= 123\\\\\nBIC: \\> 456\n\\end{tabbing}"));
    expect(r.html).toContain("<table");
    expect(r.text).toContain("456");
  });

  it("shows the doc package's |code| as code, but not a table's rules or |x| in math", () => {
    expect(shortVerb("\\begin{document}use |\\foo_bar| here, $|x|$, \\begin{tabular}{|l|}a\\end{tabular}")).toBe(
      "\\begin{document}use \\texttt{\\textbackslash{}foo\\_bar} here, $|x|$, \\begin{tabular}{|l|}a\\end{tabular}",
    );
  });

  it("stops at \\endinput", () => {
    const r = show(doc("", "Seen.\n\\endinput\nNot seen."));
    expect(r.text).toContain("Seen.");
    expect(r.text).not.toContain("Not seen");
  });

  it("renders beamer frames as titled blocks", () => {
    const r = show("\\documentclass{beamer}\n\\begin{document}\n\\begin{frame}{Intro}\n\\begin{itemize}\\item<2-> One\\pause\\item Two\\end{itemize}\n\\end{frame}\n\\end{document}\n");
    expect(r.html).toMatch(/<h\d[^>]*>Intro/);
    expect(r.text).toContain("One");
    expect(r.text).not.toContain("2-");
    expect(r.skipped).toEqual([]);
  });

  it("drops a second label of the same name, an assignment's value, and a figure's width", () => {
    const r = show(doc("", "A\\label{x} B\\label{x}\n\n\\itemsep=0pt C\n\n\\begin{subfigure}{0.3\\textwidth}D\\end{subfigure}"));
    expect(r.text).toContain("A B");
    expect(r.text).not.toContain("0pt");
    expect(r.text).not.toContain("0.3");
    expect(r.html).not.toContain("NOT SHOWN");
  });

  it("drops a silent command with its arguments, and one without arguments alone", () => {
    const r = show(doc("", "\\begin{thebibliography}{9}\n\\addcontentsline{toc}{section}{\\refname}\n\\bibitem{a} Item A.\n\\end{thebibliography}\n\\relax\\textbf{Bold}"));
    expect(r.text).toContain("Item A.");
    expect(r.text).not.toContain("toc");
    expect(r.html).toContain("Bold</span>");
    expect(r.html).not.toContain("NOT SHOWN");
  });

  it("keeps the short verbatim going past a \\verb holding a dollar", () => {
    const r = show(doc("\\MakeShortVerb{\\|}", "via \\verb'\\hbox{$' then |\\beq| and $x$."));
    expect(r.text).toContain("\\beq");
    expect(r.html).not.toContain("NOT SHOWN");
  });

  it("reads minipage* as minipage and {\\begin} as the command name", () => {
    const r = show(doc("", "\\begin{minipage*}{5cm}Boxed\\end{minipage*}\n\nbefore the {\\begin}\\texttt{\\{document\\}} tag"));
    expect(r.text).toContain("Boxed");
    expect(r.text).toContain("\\begin{document} tag");
    expect(r.html).not.toContain("NOT SHOWN");
  });

  it("gives a starred theorem with no definition of its own an unnumbered heading", () => {
    const r = show(doc("\\newtheorem{satz}{Satz}", "\\begin{satz*}[Euklid]\nText.\n\\end{satz*}\n\n\\begin{satz}\nT2.\n\\end{satz}\nAfter."));
    expect(r.text).toMatch(/Satz \(Euklid\)\.\u200b? Text\./);
    expect(r.text).toContain("Satz 1");
    expect(r.html).not.toContain("NOT SHOWN");
  });

  it("sets parskip's lengths where the package loads, before the document's own", () => {
    const r = show(doc("\\usepackage{parskip}", "A\n\nB"));
    expect(r.html).toContain("--parindent: 0px");
    expect(r.html).toMatch(/--parskip: [1-9]/);
    const own = show(doc("\\usepackage{parskip}\\setlength{\\parindent}{1em}", "A\n\nB"));
    expect(own.html).not.toContain("--parindent: 0px");
  });

  it("indents by \\parindent at \\indent", () => {
    const r = show(doc("", "A line\\\\\\indent indented"));
    expect(r.text).toContain("indented");
    expect(r.html).not.toContain("NOT SHOWN");
  });

  it("shows ltxguide's titles and \\textcircled letters", () => {
    const r = show(doc("", "\\LaTeXGcomp, \\SLiTeX, \\m{name} and \\textcircled{a}\\textcircled{3}"));
    expect(r.text).toContain("Graphics Companion");
    expect(r.text).toContain("\u24d0\u2462");
    expect(r.html).not.toContain("NOT SHOWN");
  });

  it("shows CJK text, with the environment opened and closed by the document hooks", () => {
    const pre = "\\usepackage{CJKutf8}\\usepackage{etoolbox}\\def\\cjklang{min}\n\\newenvironment{cjkenv}[1]{\\begin{CJK*}{UTF8}{\\cjklang}}{\\end{CJK*}}\n\\AfterEndPreamble{\\begin{cjkenv}}\n\\AtEndDocument{\\end{cjkenv}}";
    // cjkenv takes an argument it never uses, as in latexcv: TeX takes the \\par
    const r = show(doc(pre, "\\par \u65e5\u672c\u8a9e\u306e\u6587\u66f8\n\n\\begin{CJK}{UTF8}{gbsn}\u4e2d\u6587\\end{CJK}"));
    expect(r.text).toContain("\u65e5\u672c\u8a9e\u306e\u6587\u66f8");
    expect(r.text).toContain("\u4e2d\u6587");
    expect(r.html).not.toContain("NOT SHOWN");
  });
});
