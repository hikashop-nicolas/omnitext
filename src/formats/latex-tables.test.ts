// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { parse, HtmlGenerator } from "latex.js";
import { renderLatex } from "./latex-render";
import { parseTabular, splitTop } from "./latex-tables";
import { renderTolerant } from "./latex-tolerant";

const render = (src: string) => parse(src, { generator: new HtmlGenerator({ hyphenate: false }) }).domFragment();
const show = (body: string, preamble = "") => {
  const r = renderTolerant(`\\documentclass{article}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`, render);
  const div = document.createElement("div");
  div.append(r.fragment);
  return { div, skipped: r.skipped };
};

describe("parseTabular", () => {
  it("reads columns, rows, rules and spans", () => {
    const m = parseTabular("tabular", "{|l|c r|}\\hline a & b & c\\\\ \\hline \\multicolumn{2}{c}{wide} & z \\\\\\hline")!;
    expect(m.rows.map((r) => r.cells.map((c) => c.source.trim()))).toEqual([["a", "b", "c"], ["wide", "z"]]);
    expect(m.rows[0].cells.map((c) => c.align)).toEqual(["left", "center", "right"]);
    expect(m.rows[1].cells[0]).toMatchObject({ colspan: 2, align: "center" });
    expect(m.rows.map((r) => r.ruleAbove)).toEqual([true, true]);
    expect(m.ruleBelow).toBe(true);
    expect(m.vrules).toEqual([true, true, false, true]);
  });

  it("skips the width of tabularx and expands repeated columns", () => {
    const m = parseTabular("tabularx", "{\\textwidth}{*{3}{c}}1&2&3\\\\")!;
    expect(m.rows[0].cells.map((c) => c.align)).toEqual(["center", "center", "center"]);
  });

  it("does not split inside groups, math or nested environments", () => {
    expect(splitTop("a & {b & c} & $x$ & \\begin{tabular}{c}d & e\\end{tabular}", "&").length).toBe(4);
    expect(splitTop("a \\& b & c", "&")).toEqual(["a \\& b ", " c"]);
  });
});

describe("tables in the preview", () => {
  it("renders a tabular as a table with LaTeX in its cells", () => {
    const { div, skipped } = show("Before\n\n\\begin{tabular}{lr}\n\\textbf{Name} & $x^2$ \\\\\n\\hline\nA & 1\\\\\n\\end{tabular}\n\nAfter");
    const table = div.querySelector("table.tabular")!;
    expect(table).not.toBeNull();
    expect(div.querySelector(".ot-latex-table")).toBeNull();
    expect(table.querySelector("td.l .bf")?.textContent).toBe("Name");
    expect(table.querySelector(".katex")).not.toBeNull();
    expect(div.textContent).toContain("After");
    expect(skipped).not.toContain("tabular");
  });

  it("knows the document's own macros in cells", () => {
    const { div } = show("\\begin{tabular}{l}\\name\\end{tabular}", "\\newcommand{\\name}{Ada}");
    expect(div.querySelector("td.l")?.textContent).toBe("Ada");
  });

  it("renders a table nested in a cell", () => {
    const { div } = show("\\begin{tabular}{l}\\begin{tabular}{c}in\\end{tabular}\\\\\\end{tabular}");
    expect(div.querySelector("td table.tabular td.c")?.textContent).toBe("in");
  });

  it("reads the tables LaTeX.js cannot draw itself, and only those", () => {
    const { div, skipped } = show("\\begin{tabular}{l}plain\\end{tabular}\n\n\\begin{tabular}{lm{2cm}}\n\\toprule\nName & Age \\\\\n\\midrule\nAda & 36\\\\\n\\bottomrule\n\\end{tabular}");
    expect(div.querySelector("table.tabular")?.textContent).toContain("plain");
    const own = div.querySelectorAll("table.ot-latex-table");
    expect(own.length).toBe(1);
    expect([...own[0].querySelectorAll("td")].map((td) => td.textContent)).toEqual(["Name", "Age", "Ada", "36"]);
    expect(skipped).toEqual([]);
  });

  it("leaves booktabs and \\multirow to LaTeX.js, also when the package is loaded by a missing class", () => {
    const { div, skipped } = show("\\begin{tabular}{lcc}\n\\toprule\n\\multirow{2}{*}{Name} & \\multicolumn{2}{c}{Scores} \\\\\n\\cmidrule(lr){2-3}\n & a & b \\\\\n\\bottomrule\n\\end{tabular}");
    expect(div.querySelector(".ot-latex-table")).toBeNull();
    expect(div.querySelector(".tabular td[rowspan]")?.textContent).toBe("Name");
    expect(div.querySelectorAll(".tabular .spacedrule").length).toBe(3);
    expect(skipped).toEqual([]);
  });

  it("leaves a footnote of the author out of the cells", () => {
    const { div } = show("\\begin{tabular}{m{2cm}}a \\\\ b\\end{tabular}", "\\author{Me\\footnote{licence}}");
    expect(div.textContent!.split("licence").length - 1).toBe(1);
  });

  it("ends a row at \\tabularnewline", () => {
    expect(parseTabular("longtable", "{ll}a & b \\tabularnewline c & d \\tabularnewline")!.rows.length).toBe(2);
  });

  it("keeps the text of table commands left outside a table", () => {
    const { div } = show("\\hline\n{one}\n\\multicolumn{2}{c}{wide} & a \\& b & c \\tabularnewline\n\nAfter");
    const text = div.textContent!.replace(/\s+/g, " ");
    for (const t of ["one", "wide", "a & b", "c", "After"]) expect(text).toContain(t);
    expect(text).not.toContain("&  c");
  });

  it("gives a box its share of the preview's column, and keeps a width in cm", () => {
    const div = document.createElement("div");
    div.append(renderLatex("\\documentclass{article}\\begin{document}\\begin{minipage}{0.45\\textwidth}a\\end{minipage}\\hfill\\begin{minipage}{5cm}b\\end{minipage}\\end{document}"));
    expect([...div.querySelectorAll<HTMLElement>(".minipage")].map((b) => b.style.width.replace(/[\d.]+px/, "px"))).toEqual(["45%", "px"]);
  });
});
