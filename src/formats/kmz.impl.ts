import { opaqueImpl } from "./_util";

// KMZ is opaque bytes to the format layer; the geoeditor unzips/re-zips it (it owns the
// inner-KML editing + archive round-trip). These pass-throughs just satisfy the contract.
export const kmzImpl = opaqueImpl();
