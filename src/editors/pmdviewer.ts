import type { EditorDescriptor } from "../core/types";

// Experimental, read-only Portable Markdown viewer (the reference engine as wasm, loaded on first use).
// Editing stays in the text editor, which keeps the file byte for byte.
export const pmdViewer: EditorDescriptor = {
  manifest: { kind: "editor", id: "pmdviewer", consumesViews: ["pmd"], readOnly: true },
  load: () => import("./pmdviewer.impl").then((m) => m.pmdViewer),
};
