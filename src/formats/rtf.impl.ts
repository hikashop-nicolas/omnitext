import { passthroughBinary } from "./_util";

// Read-only: rtf.js renders it, and a no-op save returns the original bytes.
export const rtfImpl = passthroughBinary("rtf");
