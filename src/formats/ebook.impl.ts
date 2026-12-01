import { opaqueImpl } from "./_util";

// An ebook is opaque bytes to the format layer; the foliate-js viewer parses it.
export const ebookImpl = opaqueImpl();
