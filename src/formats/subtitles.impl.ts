import { textImpl } from "./_util";

// SRT / VTT / ASS / SSA are line-based text formats: identity parse/serialize. The subedit
// editor holds the source text and edits it byte-faithfully; the CodeMirror text view is
// the universal fallback. Shared by every subtitle format descriptor.
export const subtitlesImpl = textImpl();
