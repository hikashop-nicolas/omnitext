import type { EditorDescriptor } from "../core/types";

export const milkdownEditor: EditorDescriptor = {
  manifest: { kind: "editor", id: "milkdown", consumesViews: ["markdown"], scrubber: true },
  load: () => import("./milkdown.impl").then((m) => m.milkdownEditor),
};
