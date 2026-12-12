import { describe, expect, it } from "vitest";
import { Molecule, Reaction } from "openchemlib";
import { chemKind, drawChem, sdfRecords, smilesLines } from "./chem-draw";

const aspirin = Molecule.fromSmiles("CC(=O)Oc1ccccc1C(=O)O").toMolfile();
const ethanol = Molecule.fromSmiles("CCO").toMolfile();
const sdf = `${aspirin}\n> <NAME>\naspirin\n\n> <CAS>\n50-78-2\n\n$$$$\n${ethanol}\n> <NAME>\nethanol\n\n$$$$\n`;

describe("chemical files", () => {
  it("tells the kinds apart by name, then by content", () => {
    expect(chemKind("", "a.SDF")).toBe("sdf");
    expect(chemKind("$RXN\n")).toBe("rxn");
    expect(chemKind(sdf)).toBe("sdf");
    expect(chemKind(aspirin)).toBe("mol");
    expect(chemKind("CCO ethanol")).toBe("smiles");
  });

  it("reads the records of an SDF with their fields, and the lines of a SMILES file", () => {
    const r = sdfRecords(sdf);
    expect(r).toHaveLength(2);
    expect(r[0].fields).toEqual([["NAME", "aspirin"], ["CAS", "50-78-2"]]);
    expect(smilesLines("# comment\nCCO ethanol\n\nc1ccccc1\tbenzene ring\n")).toEqual([
      { smiles: "CCO", name: "ethanol" }, { smiles: "c1ccccc1", name: "benzene ring" },
    ]);
  });

  it("draws a molfile with its formula and molar mass", async () => {
    const { entries, total } = await drawChem(aspirin, "mol");
    expect(total).toBe(1);
    expect(entries[0].svgs[0]).toMatch(/^<svg/);
    expect(entries[0].formula).toBe("C9H8O4");
    expect(entries[0].weight).toBeCloseTo(180.16, 1);
  });

  it("draws an SDF in pages, and lays out a molfile written without coordinates", async () => {
    const page = await drawChem(sdf, "sdf", { start: 1, limit: 1 });
    expect(page.total).toBe(2);
    expect(page.entries.map((e) => e.fields[0][1])).toEqual(["ethanol"]);
    // every coordinate column set to zero
    const flat = aspirin.replace(/^(\s+-?\d+\.\d+){3}/gm, "    0.0000    0.0000    0.0000");
    const [e] = (await drawChem(flat, "mol")).entries;
    expect(e.error).toBeUndefined();
    expect(e.svgs[0]).toMatch(/<line|<path/);
  });

  it("draws reactions from RXN and reaction SMILES, and reports a bad SMILES", async () => {
    const rxn = Reaction.fromSmiles("CCO.CC(=O)O>>CCOC(C)=O").toRxn();
    const [r] = (await drawChem(rxn, "rxn")).entries;
    expect(r.svgs).toHaveLength(3);
    expect(r.reactants).toBe(2);
    const { entries } = await drawChem("CCO.CC(=O)O>>CCOC(C)=O ester\nC1CC( broken", "smiles");
    expect(entries[0].reactants).toBe(2);
    expect(entries[0].title).toBe("ester");
    expect(entries[1].error).toBeTruthy();
  });
});
