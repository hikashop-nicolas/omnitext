// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { parse, HtmlGenerator } from "latex.js";
import { renderLatex } from "./latex-render";
import { cssColor, cssLength, parseTabular, splitTop, tableContext } from "./latex-tables";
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
    expect(m.rows.map((r) => r.ruleAbove.length)).toEqual([1, 1]);
    expect(m.ruleBelow).toEqual([{ weight: "normal", from: 0, to: 2, spaced: false }]);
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

describe("column types, widths, colours and rules", () => {
  it("expands \\newcolumntype letters, with their arguments", () => {
    const text = "\\newcolumntype{L}[1]{>{\\raggedleft\\arraybackslash}p{#1}}\\newcolumntype{Y}{m{2cm}}\n";
    const m = parseTabular("tabular", "{L{3cm}Y}a&b\\\\", tableContext(text, text.length))!;
    expect(m.rows[0].cells.map((c) => c.align)).toEqual(["right", "left"]);
    expect(m.widths).toEqual(["3cm", "2cm"]);
    expect(m.valign).toEqual(["top", "middle"]);
  });

  it("reads LaTeX lengths and xcolor colours", () => {
    expect(cssLength(".3\\textwidth")).toBe("30%");
    expect(cssLength("\\linewidth")).toBe("100%");
    expect(cssLength("2.5 cm")).toBe("2.5cm");
    expect(cssLength("\\fill")).toBeNull();
    expect(cssColor("red!20")).toBe("rgb(255, 204, 204)");
    expect(cssColor("red!50!blue")).toBe("rgb(128, 0, 128)");
    expect(cssColor("336699", "HTML")).toBe("rgb(51, 102, 153)");
    expect(cssColor("0.5", "gray")).toBe("rgb(128, 128, 128)");
    expect(cssColor("1,0,0,0", "cmyk")).toBe("rgb(0, 255, 255)");
    expect(cssColor("nosuch")).toBeNull();
  });

  it("joins the cells a \\multirow covers", () => {
    const m = parseTabular("tabular", "{lc}\\multirow{3}{*}{Big} & 1\\\\ & 2\\\\ & 3\\\\")!;
    expect(m.rows[0].cells[0]).toMatchObject({ source: "Big", rowspan: 3 });
    expect(m.rows[1].cells.map((c) => c.col)).toEqual([1]);
  });

  it("stops a \\multirow at a cell that has text", () => {
    const m = parseTabular("tabular", "{lc}\\multirow{3}{*}{Big} & 1\\\\ & 2\\\\ x & 3\\\\")!;
    expect(m.rows[0].cells[0]!.rowspan).toBe(2);
    expect(m.rows[2].cells.length).toBe(2);
  });

  it("gives booktabs rules their weight and \\cmidrule its columns", () => {
    const m = parseTabular("tabular", "{lll}\\toprule a&b&c\\\\\\cmidrule(lr){2-3} d&e&f\\\\\\bottomrule")!;
    expect(m.rows[0].ruleAbove).toEqual([{ weight: "heavy", from: 0, to: 2, spaced: true }]);
    expect(m.rows[1].ruleAbove).toEqual([{ weight: "light", from: 1, to: 2, spaced: true }]);
    expect(m.ruleBelow[0]!.weight).toBe("heavy");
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

  it("draws \\newcolumntype columns at their width", () => {
    const { div } = show("\\begin{tabular}{L{3cm}c}a & b\\\\\\end{tabular}", "\\usepackage{array}\n\\newcolumntype{L}[1]{>{\\raggedright\\arraybackslash}p{#1}}");
    expect((div.querySelector("table td") as HTMLElement).style.width).toBe("3cm");
    expect(div.textContent).toContain("a");
  });

  it("colours cells, rows and columns, the row over the column", () => {
    const { div, skipped } = show("\\rowcolors{2}{gray!10}{white}\\begin{tabular}{>{\\columncolor{yellow}}lc}\\rowcolor{hd}A & B\\\\ \\cellcolor{red!20}x & y\\\\ z & w\\\\\\end{tabular}", "\\usepackage[table]{xcolor}\n\\definecolor{hd}{HTML}{336699}");
    const rows = [...div.querySelectorAll("table tr")] as HTMLTableRowElement[];
    expect(rows.map((r) => r.style.backgroundColor)).toEqual(["rgb(51, 102, 153)", "rgb(242, 242, 242)", "rgb(255, 255, 255)"]);
    expect((rows[0]!.cells[0] as HTMLElement).style.backgroundColor).toBe("");
    expect((rows[1]!.cells[0] as HTMLElement).style.backgroundColor).toBe("rgb(255, 204, 204)");
    expect(skipped).not.toContain("\\rowcolors");
  });

  it("sets a tabularx to its width", () => {
    const { div } = show("\\begin{tabularx}{.8\\textwidth}{lX}a & b\\\\\\end{tabularx}", "\\usepackage{tabularx}");
    expect((div.querySelector("table") as HTMLElement).style.width).toBe("80%");
  });

  it("shows a sidewaystable upright, with its caption", () => {
    const { div, skipped } = show("\\begin{sidewaystable}\\centering\\begin{tabular}{ll}a & b\\\\\\end{tabular}\\caption{Wide}\\end{sidewaystable}", "\\usepackage{rotating}");
    expect(div.querySelector("table td")?.textContent).toBe("a");
    expect(div.querySelector("figcaption")?.textContent).toContain("Wide");
    expect(skipped).not.toContain("sidewaystable");
  });

  it("colours the rows of a plain tabular after \\rowcolors, while the setting is in force", () => {
    const table = "\\begin{tabular}{lc}A & B\\\\ x & y\\\\\\end{tabular}";
    const { div } = show(`{\\rowcolors{1}{gray!10}{white}${table}}\n\n${table}`, "\\usepackage[table]{xcolor}");
    const tables = [...div.querySelectorAll("table")];
    expect(tables.length).toBe(2);
    expect([...tables[0]!.rows].map((r) => r.style.backgroundColor)).toEqual(["rgb(242, 242, 242)", "rgb(255, 255, 255)"]);
    expect(tables[1]!.className).toBe("tabular"); // the group closed: LaTeX.js draws it
    expect(div.textContent).not.toContain("rowcolors");
  });

  it("applies a \\rowcolors of the preamble to every table", () => {
    const { div } = show("\\begin{tabular}{l}a\\\\b\\\\\\end{tabular}", "\\usepackage[table]{xcolor}\n\\rowcolors{1}{}{blue!10}");
    const rows = [...div.querySelector("table")!.rows];
    expect(rows.map((r) => r.style.backgroundColor)).toEqual(["", "rgb(230, 230, 255)"]);
  });
});
