import type { FormatDescriptor } from "../core/types";

// Legacy PowerPoint 97-2003 binaries (.ppt, .pps, .pot), opened by pptxcraft and saved back as .ppt (DeckCraft reads and writes them).
// Detected by extension or by the OLE stream "PowerPoint Document" (see sniffOle).
export const pptFormat: FormatDescriptor = {
  manifest: {
    kind: "format",
    id: "ppt",
    extensions: [".ppt", ".pps", ".pot"],
    mimeTypes: ["application/vnd.ms-powerpoint"],
    binary: true,
    nativeEditor: "pptxcraft",
    viewAdapters: ["pptx"],
  },
  detect: () => 0,
  load: () => import("./bytes.impl").then((m) => m.bytesImpl),
};
