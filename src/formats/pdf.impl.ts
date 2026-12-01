import { passthroughBinary } from "./_util";

// The model holds the original bytes; the pdf editor renders, edits and exports them
// via its getBytes(), so serializeBinary only returns the original.
export const pdfImpl = passthroughBinary("pdf");
