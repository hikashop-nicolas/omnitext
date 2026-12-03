import type { FormatDescriptor } from "../core/types";

// vCard (.vcf): contact cards, edited by the contacts and calendar editor; the raw text stays
// available in the text editor.
export const vcfFormat: FormatDescriptor = {
  manifest: {
    kind: "format",
    id: "vcf",
    extensions: [".vcf", ".vcard"],
    mimeTypes: ["text/vcard"],
    nativeEditor: "pimviewer",
    defaultEditor: "pimviewer",
    blankInDefaultEditor: true,
  },
  detect: ({ sample }) => (/BEGIN:VCARD/i.test(sample) ? 0.9 : 0),
  load: () => import("./pim.impl").then((m) => m.vcfImpl),
};
