import { describe, expect, it } from "vitest";
import { tikzSetup } from "./latex-tikz";

describe("tikzSetup", () => {
  it("keeps TikZ statements whole, nested groups and next-line groups included", () => {
    const src = [
      "\\documentclass{article}",
      "\\usepackage[utf8]{inputenc}",
      "\\usepackage{tikz,pgfplots} % plots",
      "\\usetikzlibrary{arrows.meta, calc}",
      "\\tikzset{box/.style={draw, fill={blue!10}},",
      "  every node/.style={font=\\small}}",
      "\\tikzstyle{dot} = [circle, fill]",
      "\\definecolor{brand}{RGB}{10,20,30}",
      "\\newcommand{\\R}[1]",
      "  {#1 cm}",
      "\\def\\len#1#2{#1+#2}",
      "\\title{Not this}",
      "\\begin{document}",
    ].join("\n");
    expect(tikzSetup(src).split("\n")).toEqual([
      "\\usepackage{tikz,pgfplots}",
      "\\usetikzlibrary{arrows.meta, calc}",
      "\\tikzset{box/.style={draw, fill={blue!10}},",
      "  every node/.style={font=\\small}}",
      "\\tikzstyle{dot} = [circle, fill]",
      "\\definecolor{brand}{RGB}{10,20,30}",
      "\\newcommand{\\R}[1]",
      "  {#1 cm}",
      "\\def\\len#1#2{#1+#2}",
    ]);
  });

  it("takes body definitions made before the picture only, and skips comments", () => {
    const src = "\\begin{document}\n% \\def\\no{1}\n\\pgfmathsetmacro\\n{4}\nText \\usetikzlibrary{calc}\n\\begin{tikzpicture}\\end{tikzpicture}\n\\def\\later{2}";
    expect(tikzSetup(src, src.indexOf("\\begin{tikzpicture}"))).toBe("\\pgfmathsetmacro\\n{4}");
  });

  it("does not run into the next command after a definition", () => {
    expect(tikzSetup("\\newcommand\\x{1}\\usetikzlibrary{calc}")).toBe("\\newcommand\\x{1}\n\\usetikzlibrary{calc}");
  });
});
