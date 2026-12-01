import { passthroughBinary } from "./_util";

// Legacy .doc. The model holds the original bytes; richdoc reads, edits and re-exports
// them via its getBytes(), so serializeBinary only returns the original.
export const docImpl = passthroughBinary("doc");
