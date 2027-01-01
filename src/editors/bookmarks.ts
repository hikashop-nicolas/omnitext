import type { EditorDescriptor } from "../core/types";

// The bookmarks of an exported browser file, folder by folder.
export const bookmarksEditor: EditorDescriptor = {
  manifest: { kind: "editor", id: "bookmarks", consumesViews: ["bookmarks"], hidesEncoding: true },
  load: () => import("./bookmarks.impl").then((m) => m.bookmarksEditor),
};
