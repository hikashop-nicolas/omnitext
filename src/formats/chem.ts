import type { DetectInput, FormatDescriptor } from "../core/types";

// Chemical structure files: text, opened on their drawing (the chem viewer, OpenChemLib), with
// the source a view away in the text editor.
const chem = (id: string, extensions: string[], mime: string, detect: (sample: string, input: DetectInput) => number, shared = false): FormatDescriptor => ({
  manifest: {
    kind: "format",
    id,
    ...(shared ? { sharedExtension: true } : {}),
    extensions,
    mimeTypes: [mime],
    nativeEditor: "codemirror",
    viewAdapters: ["chem"],
    defaultEditor: "chemviewer",
  },
  detect: (input) => detect(input.sample, input),
  load: () => import("./chem.impl").then((m) => m.chemImpl),
});

// MDL molfile: a header of three lines, then the counts line naming V2000 or V3000
export const molFormat = chem("molfile", [".mol"], "chemical/x-mdl-molfile", (s) => (/^(?:[^\n]*\n){3}[^\n]*V[23]000/.test(s) ? 0.9 : 0));
// SDF: molfiles with data fields, each record ended by $$$$
export const sdfFormat = chem("sdf", [".sdf", ".sd"], "chemical/x-mdl-sdfile", (s) => (/V[23]000[\s\S]*^\$\$\$\$/m.test(s) ? 0.9 : 0));
export const rxnFormat = chem("rxn", [".rxn"], "chemical/x-mdl-rxnfile", (s) => (s.startsWith("$RXN") ? 0.95 : 0));
// SMILES shares .smi with SAMI captions: a first line of SMILES characters and no markup wins it
const SMILES_LINE = /^(?:#[^\n]*\n|\s*\n)*[A-Za-z0-9@+\-[\]()=#$%/\\.:*~>]*[A-Za-z][A-Za-z0-9@+\-[\]()=#$%/\\.:*~>]*(?:[ \t][^\n]*)?(?:\n|$)/;
export const smilesFormat = chem("smiles", [".smi", ".smiles"], "chemical/x-daylight-smiles",
  (s, { filename }) => (/\.smi$/i.test(filename ?? "") && !s.includes("<") && SMILES_LINE.test(s) ? 0.97 : 0), true);
