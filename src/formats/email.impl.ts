import { opaqueImpl } from "./_util";

// .eml and .msg are opaque bytes to the format layer; the email viewer parses them
// (postal-mime for .eml, msgreader for .msg).
export const emailImpl = opaqueImpl();
