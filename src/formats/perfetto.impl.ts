import { opaqueImpl } from "./_util";

// A Perfetto trace is opaque bytes to the format layer; the viewer reads it.
export const perfettoImpl = opaqueImpl();
