import type { FormatDescriptor } from "../core/types";

export const odtFormat: FormatDescriptor = {
  manifest: {
    kind: "format",
    id: "odt",
    // .ott is a template package; .fodt is the flat (one XML file) form, saved back flat.
    extensions: [".odt", ".ott", ".fodt"],
    mimeTypes: ["application/vnd.oasis.opendocument.text", "application/vnd.oasis.opendocument.text-template", "application/vnd.oasis.opendocument.text-flat-xml"],
    binary: true,
    viewAdapters: ["odt"],
    defaultEditor: "odt",
  },
  detect: () => 0, // binary; detected by extension
  load: () => import("./odt.impl").then((m) => m.odtImpl),
};
