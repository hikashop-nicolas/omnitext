import { textImpl } from "./_util";

// GPX is XML text: identity parse/serialize. The geoeditor is the only surface
// (soleEditor); it holds the source string and splices it losslessly on edit.
export const gpxImpl = textImpl();
