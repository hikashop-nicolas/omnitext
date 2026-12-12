import { describe, expect, it } from "vitest";
import { siNumber, siUnit, siunitx } from "./latex-siunitx";

describe("siunitx", () => {
  it("writes numbers as math", () => {
    expect(siNumber("1.5e3")).toBe("1.5\\times 10^{3}");
    expect(siNumber("2 x 3")).toBe("2\\times 3");
    expect(siNumber("1,5")).toBe("1{,}5");
    expect(siNumber("3 +- 0.1")).toBe("3 \\pm  0.1");
  });

  it("writes units as upright math", () => {
    expect(siUnit("\\kilo\\metre\\per\\second\\squared")).toBe("\\mathrm{km}\\,\\mathrm{s}^{-2}");
    expect(siUnit("\\square\\metre")).toBe("\\mathrm{m}^{2}");
    expect(siUnit("\\meter/\\second^2")).toBe("\\mathrm{m}/\\mathrm{s}^{2}");
    expect(siUnit("\\degreeCelsius")).toBe("{}^{\\circ}\\mathrm{C}");
    expect(siUnit("\\kilo\\ohm")).toBe("\\mathrm{k}\\Omega");
    expect(siUnit("km/h")).toBe("\\mathrm{km}/\\mathrm{h}");
  });

  it("rewrites the commands of a document that loads siunitx, and leaves others alone", () => {
    const pre = "\\usepackage{siunitx}\n";
    expect(siunitx(pre + "\\SI[round-mode=places]{9.81}{\\metre\\per\\second\\squared} x"))
      .toBe(pre + "\\ensuremath{9.81\\,\\mathrm{m}\\,\\mathrm{s}^{-2}} x");
    expect(siunitx(pre + "\\SIrange{1}{5}{\\milli\\ampere}")).toBe(pre + "\\ensuremath{1\\,\\mathrm{mA}} to \\ensuremath{5\\,\\mathrm{mA}}");
    expect(siunitx(pre + "\\ang{30;15;}\\sisetup{locale=DE}")).toBe(pre + "\\ensuremath{30^{\\circ}15'}");
    expect(siunitx("\\SI{3}{\\metre}")).toBe("\\SI{3}{\\metre}");
  });

  it("keeps the document's macros, expands declared units, and reads \\si{n}{unit} as \\SI", () => {
    const pre = "\\usepackage{siunitx}\\newcommand{\\Area}{19}\\DeclareSIUnit\\rpm{\\per\\minute}\n";
    const out = "\\usepackage{siunitx}\\newcommand{\\Area}{19}\n";
    expect(siunitx(pre + "$\\si{\\Area}{\\meter^2}$")).toBe(out + "$\\ensuremath{\\Area\\,\\mathrm{m}^{2}}$");
    expect(siunitx(pre + "\\SI{3}{\\rpm}")).toBe(out + "\\ensuremath{3\\,\\mathrm{min}^{-1}}");
    expect(siunitx(pre + "\\si{\\metre}{x}")).toBe(out + "\\ensuremath{\\mathrm{m}}{x}");
  });
});
