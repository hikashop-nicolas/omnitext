// Chemical structures drawn by OpenChemLib (BSD-3): molfiles keep their own coordinates,
// SMILES and coordinate-less molfiles get a computed 2D layout. Everything stays a string, so
// it runs without a DOM.
import type { Molecule } from "openchemlib";

export type ChemKind = "mol" | "sdf" | "rxn" | "smiles";

export interface ChemEntry {
  title: string;
  /** One drawing per molecule; a reaction has its reactants and products. */
  svgs: string[];
  /** For a reaction: how many of svgs are reactants. */
  reactants?: number;
  formula?: string;
  /** Molar mass in g/mol. */
  weight?: number;
  fields: [string, string][];
  error?: string;
}

type OCL = typeof import("openchemlib");
let ocl: Promise<OCL> | null = null;
const load = () => (ocl ??= import("openchemlib"));

/** The kind of a chemical file, from its name or else its content. */
export function chemKind(text: string, filename = ""): ChemKind {
  const ext = /\.([a-z]+)$/i.exec(filename)?.[1]?.toLowerCase();
  if (ext === "rxn") return "rxn";
  if (ext === "sdf" || ext === "sd") return "sdf";
  if (ext === "smi" || ext === "smiles") return "smiles";
  if (ext === "mol") return "mol";
  if (/^\$RXN/.test(text)) return "rxn";
  if (/^\$\$\$\$\s*$/m.test(text)) return "sdf";
  if (/V[23]000/.test(text)) return "mol";
  return "smiles";
}

/** The records of an SDF: each molfile with its data fields, in file order. */
export function sdfRecords(text: string): { molfile: string; fields: [string, string][] }[] {
  const out: { molfile: string; fields: [string, string][] }[] = [];
  for (const rec of text.replace(/\r\n?/g, "\n").split(/^\$\$\$\$[^\n]*\n?/m)) {
    const end = /^M {2}END[^\n]*$/m.exec(rec);
    if (!end) continue;
    const molfile = rec.slice(0, end.index + end[0].length);
    const fields: [string, string][] = [];
    const re = /^>[^\n]*<([^>\n]+)>[^\n]*\n([\s\S]*?)(?=\n\s*\n|\n>|$)/gm;
    for (const m of rec.slice(end.index + end[0].length).matchAll(re)) fields.push([m[1].trim(), m[2].trim()]);
    out.push({ molfile, fields });
  }
  return out;
}

/** The lines of a SMILES file: the SMILES, then an optional name after a space or tab. */
export function smilesLines(text: string): { smiles: string; name: string }[] {
  return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"))
    .map((l) => { const [smiles, ...rest] = l.split(/\s+/); return { smiles, name: rest.join(" ") }; });
}

let svgId = 0;
function draw(mol: Molecule, width: number, height: number, bond: number): string {
  // all atoms at the origin: a molfile written without a layout
  if (mol.getAllAtoms() > 1 && [...Array(mol.getAllAtoms()).keys()].every((a) => mol.getAtomX(a) === 0 && mol.getAtomY(a) === 0)) {
    mol.inventCoordinates();
  }
  return mol.toSVG(width, height, `ot-chem-${++svgId}`, { autoCrop: true, suppressChiralText: true, suppressESR: true, suppressCIPParity: true, maxAVBL: bond, inflateToMaxAVBL: true });
}

function facts(mol: Molecule): Pick<ChemEntry, "formula" | "weight"> {
  try {
    const f = mol.getMolecularFormula();
    return { formula: f.formula, weight: f.relativeWeight };
  } catch {
    return {};
  }
}

function failed(title: string, e: unknown): ChemEntry {
  return { title, svgs: [], fields: [], error: (e as Error)?.message ?? String(e) };
}

export interface DrawOptions {
  /** Average bond length in pixels; the drawing grows to it, within width and height. */
  bond?: number;
  /** Entries to draw, from start; the rest are counted only. */
  start?: number;
  limit?: number;
  width?: number;
  height?: number;
}

/** Draws a chemical file's molecules or reaction; total is the number of entries in the file. */
export async function drawChem(text: string, kind: ChemKind, opts: DrawOptions = {}): Promise<{ entries: ChemEntry[]; total: number }> {
  const OCL = await load();
  const start = opts.start ?? 0, limit = opts.limit ?? Infinity;
  const w = opts.width ?? 320, h = opts.height ?? 240, b = opts.bond ?? 24;
  const reaction = (title: string, rx: InstanceType<OCL["Reaction"]>): ChemEntry => {
    // one drawing per molecule: a reactant written A.B holds two fragments
    const parts = (n: number, at: (i: number) => Molecule) => [...Array(n).keys()].flatMap((i) => at(i).getFragments());
    const left = parts(rx.getReactants(), (i) => rx.getReactant(i)), right = parts(rx.getProducts(), (i) => rx.getProduct(i));
    return { title, svgs: [...left, ...right].map((m) => draw(m, w, h, b)), reactants: left.length, fields: [] };
  };
  if (kind === "rxn") {
    try {
      return { entries: [reaction(text.split(/\r?\n/)[1]?.trim() ?? "", OCL.Reaction.fromRxn(text))], total: 1 };
    } catch (e) {
      return { entries: [failed("", e)], total: 1 };
    }
  }
  if (kind === "smiles") {
    const lines = smilesLines(text);
    const entries = lines.slice(start, start + limit).map(({ smiles, name }) => {
      try {
        // reactants>agents>products
        if (/>/.test(smiles.replace(/\[[^\]]*\]/g, ""))) return { ...reaction(name, OCL.Reaction.fromSmiles(smiles)), fields: [["SMILES", smiles]] as [string, string][] };
        const mol = OCL.Molecule.fromSmiles(smiles);
        return { title: name, svgs: [draw(mol, w, h, b)], ...facts(mol), fields: [["SMILES", smiles]] as [string, string][] };
      } catch (e) {
        return failed(name || smiles, e);
      }
    });
    return { entries, total: lines.length };
  }
  const records = kind === "sdf" ? sdfRecords(text) : [{ molfile: text, fields: [] as [string, string][] }];
  const entries = records.slice(start, start + limit).map(({ molfile, fields }) => {
    const title = molfile.replace(/\r\n?/g, "\n").split("\n")[0].trim();
    try {
      const mol = OCL.Molecule.fromMolfile(molfile);
      return { title, svgs: [draw(mol, w, h, b)], ...facts(mol), fields };
    } catch (e) {
      return { ...failed(title, e), fields };
    }
  });
  return { entries, total: records.length };
}
