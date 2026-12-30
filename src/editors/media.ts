import type { EditorDescriptor } from "../core/types";
import { getLocale } from "../i18n";

export const mediaEditor: EditorDescriptor = {
  manifest: { kind: "editor", id: "media", consumesViews: ["media"], readOnly: true, unprintable: true },
  load: async () => {
    const m = await import("./media.impl");
    await m.setLocale(getLocale());
    return m.mediaEditor;
  },
};
