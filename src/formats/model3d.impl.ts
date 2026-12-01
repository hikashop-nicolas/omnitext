import { opaqueImpl } from "./_util";

// A 3D model is opaque bytes to the format layer; the model viewer parses it (three.js).
export const model3dImpl = opaqueImpl();
