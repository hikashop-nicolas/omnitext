import { opaqueImpl } from "./_util";

// A Parquet file is opaque bytes to the format layer; the viewer reads it (hyparquet).
export const parquetImpl = opaqueImpl();
