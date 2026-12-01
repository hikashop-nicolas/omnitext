import { textImpl } from "./_util";

// Health cards and boarding pass strings are plain text: the model is the text itself, so the
// raw text editor round-trips them byte-for-byte while the wallet viewer draws the card.
export const walletTextImpl = textImpl();
