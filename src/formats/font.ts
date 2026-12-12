import type { FormatDescriptor } from "../core/types";

// Font files (.ttf/.otf/.woff/.woff2): binary, opened read-only in the font viewer, which
// renders a specimen, metadata and a glyph grid via opentype.js (WOFF2 decompressed first).
export const fontFormat: FormatDescriptor = {
  manifest: {
    kind: "format",
    id: "font",
    extensions: [".ttf", ".otf", ".woff", ".woff2"],
    mimeTypes: ["font/ttf", "font/otf", "font/woff", "font/woff2", "application/font-sfnt"],
    binary: true,
    nativeEditor: "fontviewer",
    defaultEditor: "fontviewer",
    soleEditor: true,
  },
  detect: () => 0, // binary; detected by extension
  load: () => import("./font.impl").then((m) => m.fontImpl),
};
