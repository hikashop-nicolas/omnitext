// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { parse, HtmlGenerator } from "latex.js";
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
    const table = div.querySelector("table.ot-latex-table")!;
    expect(table).not.toBeNull();
    expect(table.querySelectorAll("tr").length).toBe(2);
    expect(table.querySelector("td .bf")?.textContent).toBe("Name");
    expect(table.querySelector(".katex")).not.toBeNull();
    expect(div.textContent).toContain("After");
    expect(skipped).not.toContain("tabular");
  });

  it("knows the document's own macros in cells", () => {
    const { div } = show("\\begin{tabular}{l}\\name\\end{tabular}", "\\newcommand{\\name}{Ada}");
    expect(div.querySelector("td")?.textContent).toBe("Ada");
  });

  it("renders a table nested in a cell", () => {
    const { div } = show("\\begin{tabular}{l}\\begin{tabular}{c}in\\end{tabular}\\\\\\end{tabular}");
    expect(div.querySelector("td table.ot-latex-table td")?.textContent).toBe("in");
  });
});
