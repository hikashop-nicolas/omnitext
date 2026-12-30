import type { EditorDescriptor } from "../core/types";
import { getLocale } from "../i18n";

// The PDF editor on PdfCraft's engine (compiled to wasm, behind a Web Worker, through craftbridge).
// The PDF editor.
export const pdfCraftEditor: EditorDescriptor = {
  manifest: { kind: "editor", id: "pdfcraft", consumesViews: ["pdf"], soleView: true, quietStatus: true },
  load: async () => {
    const m = await import("./pdfcraft.impl");
    await m.setFontLocale(getLocale());
    return m.pdfCraftEditor;
  },
};
