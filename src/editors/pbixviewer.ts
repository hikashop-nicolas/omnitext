import type { EditorDescriptor } from "../core/types";

// Read-only viewer for Power BI reports (.pbix), via pbixview.
export const pbixViewer: EditorDescriptor = {
  manifest: { kind: "editor", id: "pbixviewer", consumesViews: ["pbix"], readOnly: true, quietStatus: true, hidesEncoding: true },
  load: () => import("./pbixviewer.impl").then((m) => m.pbixViewer),
};
