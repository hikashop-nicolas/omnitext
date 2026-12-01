import { opaqueImpl } from "./_util";

// Shapefile is opaque bytes to the format layer; the geoeditor (geoedit) parses it with
// shpjs and renders it read-only. These pass-throughs just satisfy the contract.
export const shpImpl = opaqueImpl();
