import type { EditorDescriptor } from "../core/types";

// Drawings of molfiles, SDF records, reactions and SMILES (OpenChemLib). Read-only.
export const chemViewer: EditorDescriptor = {
  manifest: { kind: "editor", id: "chemviewer", consumesViews: ["chem"], readOnly: true },
  load: () => import("./chemviewer.impl").then((m) => m.chemViewer),
};
