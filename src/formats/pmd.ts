import type { FormatDescriptor } from "../core/types";
import { isPmdText } from "../core/sniff";

// Portable Markdown (.pmd, spec 0.1 draft): one UTF-8 text file of sections, laid out into fixed
// pages by the reference engine (experimental viewer). The text editor edits it losslessly.
// Only content that starts with `%PMD-` is claimed: the binary PageMaker .pmd goes to the hex view.
export const pmdFormat: FormatDescriptor = {
  manifest: {
    kind: "format",
    id: "pmd",
    extensions: [".pmd"],
    mimeTypes: ["text/x-pmd"],
    nativeEditor: "pmdviewer",
    defaultEditor: "pmdviewer",
  },
  detect: ({ sample }) => (isPmdText(sample) ? 0.97 : 0),
  load: () => import("./pmd.impl").then((m) => m.pmdImpl),
};
