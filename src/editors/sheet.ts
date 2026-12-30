import type { EditorDescriptor } from "../core/types";
import { getLocale } from "../i18n";

export const sheetEditor: EditorDescriptor = {
  manifest: { kind: "editor", id: "sheet", consumesViews: ["sheet"] },
  load: async () => {
    const m = await import("./sheet.impl");
    await m.setLocale(getLocale());
    return m.sheetEditor;
  },
};
