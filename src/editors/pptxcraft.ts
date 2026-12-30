import type { EditorDescriptor } from "../core/types";
import { getLocale } from "../i18n";

// The presentation editor on DeckCraft's engine (compiled to wasm, behind a Web Worker, through craftbridge).
// The default PPTX editor in builds that carry the engine; the others keep the read-only viewer.
export const pptxCraftEditor: EditorDescriptor = {
  manifest: { kind: "editor", id: "pptxcraft", consumesViews: ["pptx"], soleView: true, quietStatus: true, scrubber: true },
  load: async () => {
    const m = await import("./pptxcraft.impl");
    await m.setFontLocale(getLocale());
    return m.pptxCraftEditor;
  },
};
