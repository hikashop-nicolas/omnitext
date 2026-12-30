import type { EditorDescriptor } from "../core/types";
import { getLocale } from "../i18n";

// Music scores (MusicXML, mxl, MuseScore, Guitar Pro 7, MIDI) in the scoredit viewer and editor.
// Edited scores save like any document; MuseScore 2, ABC and Guitar Pro 3 to 6 files are view-only.
export const scoreEditor: EditorDescriptor = {
  manifest: { kind: "editor", id: "score", consumesViews: ["score"], quietStatus: true, hidesEncoding: true },
  load: async () => {
    const m = await import("./score.impl");
    await m.setLocale(getLocale());
    return m.scoreEditor;
  },
};
