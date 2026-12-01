import { opaqueImpl } from "./_util";

// Arrow/Avro files are opaque bytes to the format layer; the records viewer decodes them.
export const recordsImpl = opaqueImpl();
