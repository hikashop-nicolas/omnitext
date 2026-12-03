import type { EditorDescriptor } from "../core/types";

// Editor for contacts (.vcf) and calendars (.ics): a list and a form. Only the lines that change are
// rewritten. The raw file stays editable through the text editor.
export const pimViewer: EditorDescriptor = {
  manifest: { kind: "editor", id: "pimviewer", consumesViews: ["pim"] },
  load: () => import("./pimviewer.impl").then((m) => m.pimViewer),
};
