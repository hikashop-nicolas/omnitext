import { opaqueImpl, textImpl } from "./_util";

// The score viewer parses the score itself: MusicXML is identity text, mxl opaque bytes.
export const musicxmlImpl = textImpl();

export const mxlImpl = opaqueImpl();
