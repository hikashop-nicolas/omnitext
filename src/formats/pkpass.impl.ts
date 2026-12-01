import { opaqueImpl } from "./_util";

// A pass is opaque bytes to the format layer; the wallet viewer unzips and draws it.
export const pkpassImpl = opaqueImpl();
