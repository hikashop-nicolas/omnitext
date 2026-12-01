import type { EditorDescriptor } from "../core/types";

// Read-only book reader for EPUB, MOBI/AZW3 and FB2 (foliate-js).
export const ebookViewer: EditorDescriptor = {
  manifest: { kind: "editor", id: "ebookviewer", consumesViews: ["ebook", "epub"], readOnly: true },
  load: () => import("./ebookviewer.impl").then((m) => m.ebookViewer),
};
