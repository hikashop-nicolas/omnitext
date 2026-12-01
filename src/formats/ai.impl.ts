import { opaqueImpl } from "./_util";

// .ai is opaque bytes to the format layer; the AI viewer renders its PDF stream.
export const aiImpl = opaqueImpl();
