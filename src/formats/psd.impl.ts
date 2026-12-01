import { opaqueImpl } from "./_util";

// PSD is opaque bytes to the format layer; the PSD viewer parses/composites them.
export const psdImpl = opaqueImpl();
