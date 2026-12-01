import { passthroughBinary } from "./_util";

// Shared behavior for view-only binary formats (pptx, epub): the model holds the
// original bytes and a no-op save returns them unchanged.
export const bytesImpl = passthroughBinary();
