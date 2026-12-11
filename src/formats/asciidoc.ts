import type { FormatDescriptor } from "../core/types";

// AsciiDoc: edited as text in CodeMirror, with a rendered preview (Asciidoctor.js).
export const asciidocFormat: FormatDescriptor = {
  manifest: {
    kind: "format",
    id: "asciidoc",
    extensions: [".adoc", ".asciidoc", ".asc"],
    mimeTypes: ["text/asciidoc", "text/x-asciidoc"],
    nativeEditor: "codemirror",
    viewAdapters: ["preview"],
  },
  detect() {
    return 0;
  },
  load: () => import("./asciidoc.impl").then((m) => m.asciidocImpl),
};
