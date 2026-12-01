import { opaqueImpl } from "./_util";

// A TIFF is opaque bytes to the format layer; the TIFF viewer decodes it (UTIF.js).
export const tiffImpl = opaqueImpl();
