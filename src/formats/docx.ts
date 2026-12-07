import type { FormatDescriptor } from "../core/types";

export const docxFormat: FormatDescriptor = {
  manifest: {
    kind: "format",
    id: "docx",
    // Templates and macro-enabled documents are the same package; macros are carried as they are.
    extensions: [".docx", ".docm", ".dotx", ".dotm"],
    mimeTypes: [
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.ms-word.document.macroenabled.12",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.template",
      "application/vnd.ms-word.template.macroenabled.12",
    ],
    binary: true,
    viewAdapters: ["docx"],
    defaultEditor: "docx",
  },
  detect: () => 0, // binary; detected by extension
  load: () => import("./docx.impl").then((m) => m.docxImpl),
};
