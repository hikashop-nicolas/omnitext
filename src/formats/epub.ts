import type { FormatDescriptor } from "../core/types";

// EPUB books, read-only, in the foliate-js book reader shared with MOBI and FB2.
export const epubFormat: FormatDescriptor = {
  manifest: {
    kind: "format",
    id: "epub",
    extensions: [".epub"],
    mimeTypes: ["application/epub+zip"],
    binary: true,
    nativeEditor: "ebookviewer",
    defaultEditor: "ebookviewer",
    soleEditor: true,
  },
  detect: () => 0, // detected by extension
  load: () => import("./bytes.impl").then((m) => m.bytesImpl),
};
