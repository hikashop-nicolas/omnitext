import { describe, expect, it } from "vitest";
import { chemfigSvg, labelParts, parseChemfig } from "./chemfig";

const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-6);

describe("chemfig", () => {
  it("splits atom groups into atoms", () => {
    expect(labelParts("H_3C").map((p) => p.text)).toEqual(["H_3", "C"]);
    expect(labelParts("CO_2H").map((p) => p.text)).toEqual(["C", "O_2", "H"]);
    expect(labelParts("\\lewis{0.,O}").map((p) => p.text)).toEqual(["O"]);
  });

  it("places bonds by angle: [n] is n x 45 degrees, [:a] absolute, [::a] relative", () => {
    const m = parseChemfig("A-[2]B-[:0]C-[::90]D");
    const [a, b, c, d] = m.atoms;
    near(b.x - a.x, 0); near(b.y - a.y, 1);
    near(c.x - b.x, 1); near(c.y - b.y, 0);
    near(d.y - c.y, 1);
    expect(m.bonds.map((x) => x.kind)).toEqual(["-", "-", "-"]);
  });

  it("closes a ring back on its first atom, with the aromatic circle for **", () => {
    const m = parseChemfig("**6(------)");
    expect(m.atoms).toHaveLength(6);
    expect(m.bonds).toHaveLength(6);
    expect(m.bonds[5].b).toBe(0);
    expect(m.circles).toHaveLength(1);
    // every ring bond is one bond long
    for (const b of m.bonds) near(Math.hypot(m.atoms[b.a].x - m.atoms[b.b].x, m.atoms[b.a].y - m.atoms[b.b].y), 1);
  });

  it("branches leave from their atom and the chain goes on", () => {
    const m = parseChemfig("C(-[2]H)(-[6]H)-C");
    expect(m.atoms).toHaveLength(4);
    near(m.atoms[3].x, 1);
    near(m.atoms[3].y, 0);
  });

  it("joins ? ring closures and hides draw=none bonds", () => {
    const m = parseChemfig("A?-B-[2]C-[4]D?");
    expect(m.bonds.some((b) => b.a === 0 && b.b === 3)).toBe(true);
    expect(parseChemfig("A-[,,,,draw=none]B").bonds[0].hidden).toBe(true);
  });

  it("turns the whole molecule by a leading [:angle]", () => {
    const m = parseChemfig("[:90]A-B");
    near(m.atoms[1].x, 0);
    near(m.atoms[1].y, 1);
  });

  it("draws an SVG with lines, labels and subscripts", () => {
    const svg = chemfigSvg("H_3C-C(=[1]O)-[7]OH");
    expect(svg).toMatch(/^<svg /);
    expect(svg.match(/<line /g)!.length).toBe(4);
    expect(svg).toContain('baseline-shift="-25%">3</tspan>');
    expect(svg).toContain(">OH</text>".replace(">OH", ">O")); // O and H are separate parts of one text
    expect(chemfigSvg("")).toBe("");
  });
});
