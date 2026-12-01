import { opaqueImpl } from "./_util";

// A HEIC/HEIF image is opaque bytes to the format layer; the viewer decodes it (libheif).
export const heicImpl = opaqueImpl();
