import type { EditorDescriptor } from "../core/types";
import { getLocale } from "../i18n";

// Geospatial map surface for KML / GeoJSON / GPX, built on GeoJS. Features draw on an
// optional OSM basemap; GeoJSON feature properties are editable in place (byte-lossless
// via jsonc-parser). KML/GPX map editing lands in a later phase; their raw XML stays
// editable through the CodeMirror text view.
export const geoEditor: EditorDescriptor = {
  manifest: { kind: "editor", id: "geoeditor", consumesViews: ["geo"] },
  load: async () => {
    const m = await import("./geoeditor.impl");
    await m.setLocale(getLocale());
    return m.geoEditor;
  },
};
