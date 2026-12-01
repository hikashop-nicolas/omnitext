import { textImpl } from "./_util";

// GeoJSON is JSON text: identity parse/serialize. The geoeditor is the only surface
// (soleEditor); it holds the source string and edits it losslessly with jsonc-parser.
export const geojsonImpl = textImpl();
