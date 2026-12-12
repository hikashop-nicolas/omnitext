import { describe, expect, it } from "vitest";
import { chemistry, type ChemMark } from "./latex-chem";

const run = (src: string) => {
  const marks: ChemMark[] = [];
  const out = chemistry(src, (m) => { marks.push(m); return `[M${marks.length - 1}]`; });
  return { out, marks };
};

describe("LaTeX chemistry", () => {
  it("leaves a document without chemistry alone", () => {
    const src = "\\documentclass{article}\\begin{document}\\ce{H2O}? no\\end{document}";
    expect(run(src.replace("\\ce{H2O}", "x")).out).toBe(src.replace("\\ce{H2O}", "x"));
  });

  it("draws \\chemfig and keeps \\chemname's caption", () => {
    const { out, marks } = run("\\usepackage{chemfig}\\begin{document}\\chemfig{A-B} and \\chemname{\\chemfig{C=O}}{Carbon monoxide\\\\ (gas)}\\end{document}");
    // \chemname goes first, so its mark is M0
    expect(out).toContain("[M1] and [M0]");
    expect(marks[1].svg).toMatch(/^<svg/);
    expect(marks[0].name).toBe("Carbon monoxide (gas)");
  });

  it("turns schemes into KaTeX arrows and plus signs", () => {
    const { out } = run("\\begin{document}\\schemestart \\chemfig{A}\\+\\chemfig{B}\\arrow{->[$\\Delta$][heat]}\\chemfig{C}\\arrow(a--b){<=>}[90]\\chemfig{D}\\schemestop\\end{document}");
    expect(out).toContain("$+$");
    expect(out).toContain("$\\xrightarrow[\\text{heat}]{\\Delta}$");
    expect(out).toContain("$\\xrightleftharpoons{\\quad}$");
    expect(out).not.toMatch(/schemest|\[90\]/);
    expect(run("\\begin{document}\\chemfig{A}\\arrow{->[\\ce{H+}]}\\chemfig{B}\\end{document}").out).toContain("$\\xrightarrow{\\ce{H+}}$");
  });

  it("drops chemfig's setup commands and expands submolecules", () => {
    const { out, marks } = run("\\usepackage{chemfig}\\setchemfig{atom sep=2em}\\definesubmol{x}{-C}\\begin{document}\\setatomsep{2em}\\chemfig{A!x}\\end{document}");
    expect(out).not.toMatch(/setchemfig|setatomsep/);
    expect((marks[0].svg.match(/<line /g) ?? []).length).toBe(1);
  });

  it("sets \\ce and \\ch as mhchem math, inside math as they are", () => {
    const { out } = run("\\usepackage{chemmacros}\\begin{document}\\ch{2 H2O} and $x = \\ce{CO2}$ % \\ce{no}\n\\end{document}");
    expect(out).toContain("$\\ce{2 H2O}$ and $x = \\ce{CO2}$ % \\ce{no}");
  });
});
