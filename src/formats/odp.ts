import type { FormatDescriptor } from "../core/types";

// OpenDocument presentations (LibreOffice Impress): packaged .odp, templates .otp and flat .fodp, edited by pptxcraft
// on DeckCraft's engine and saved back in the same format. Detected by extension or by the zip's mimetype (see sniffZip).
export const odpFormat: FormatDescriptor = {
  manifest: {
    kind: "format",
    id: "odp",
    extensions: [".odp", ".otp", ".fodp"],
    mimeTypes: [
      "application/vnd.oasis.opendocument.presentation",
      "application/vnd.oasis.opendocument.presentation-template",
      "application/vnd.oasis.opendocument.presentation-flat-xml",
    ],
    binary: true,
    nativeEditor: "pptxcraft",
    viewAdapters: ["pptx"],
  },
  detect: () => 0,
  load: () => import("./bytes.impl").then((m) => m.bytesImpl),
};
