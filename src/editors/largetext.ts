import type { EditorDescriptor } from "../core/types";

// Text too large for one string, shown read-only. Loads on demand.
export const largeTextEditor: EditorDescriptor = {
  manifest: { kind: "editor", id: "largetext", consumesViews: ["largetext"], scrubber: true, unprintable: true },
  load: () => import("./largetext.impl").then((m) => m.largeTextEditor),
};
