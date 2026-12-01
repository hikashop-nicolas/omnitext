import { opaqueImpl } from "./_util";

// A .torrent is opaque bytes to the format layer; the torrent viewer decodes the bencode.
export const torrentImpl = opaqueImpl();
