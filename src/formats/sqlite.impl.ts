import { opaqueImpl } from "./_util";

// A SQLite database is opaque bytes to the format layer; the viewer opens it via sql.js.
export const sqliteImpl = opaqueImpl();
