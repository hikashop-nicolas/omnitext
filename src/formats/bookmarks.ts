import type { FormatDescriptor } from "../core/types";
import { isBookmarkFile } from "./bookmarks-doc";

// Bookmarks a browser exported: HTML by extension, told apart by the doctype they all start with.
export const bookmarksFormat: FormatDescriptor = {
  manifest: {
    kind: "format",
    id: "bookmarks",
    extensions: [],
    mimeTypes: ["text/html"],
    nativeEditor: "bookmarks",
    viewAdapters: ["preview"],
  },
  detect: ({ sample }) => (isBookmarkFile(sample) ? 0.99 : 0),
  load: () => import("./html.impl").then((m) => m.htmlImpl),
};
