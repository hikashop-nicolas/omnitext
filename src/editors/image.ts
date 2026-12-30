import type { EditorDescriptor } from "../core/types";
import { getLocale } from "../i18n";

export const imageEditor: EditorDescriptor = {
  manifest: { kind: "editor", id: "image", consumesViews: ["image"], readOnly: true },
  load: async () => {
    const m = await import("./image.impl");
    await m.setLocale(getLocale());
    return m.imageEditor;
  },
};
