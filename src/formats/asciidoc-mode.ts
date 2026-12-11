import type { StreamParser, StringStream } from "@codemirror/language";

// Line-oriented AsciiDoc highlighting: titles, attributes, block delimiters and macros, list
// markers and inline bold/italic/monospace. Listing, literal and passthrough blocks stay plain.

interface State {
  verbatim: string | null; // delimiter that closes the current listing/literal/pass block
  comment: boolean; // inside a //// comment block
}

const VERBATIM = /^(-{4,}|\.{4,}|\+{4,})\s*$/;
const DELIMITER = /^(={4,}|\*{4,}|_{4,}|-{2}|[|,:!]={3,})\s*$/;
const ADMONITION = /^(NOTE|TIP|IMPORTANT|WARNING|CAUTION):\s/;

function inline(stream: StringStream): string | null {
  if (stream.match(/^https?:\/\/[^\s[\]]+/) || stream.match(/^(?:link|mailto|xref|image|kbd|btn|menu|footnote|pass|stem|latexmath|asciimath):[^\s[]*(?=\[)/)) return "link";
  if (stream.match(/^<<[^>]*>>/)) return "link";
  if (stream.match(/^\{[\w-]+\}/)) return "variableName";
  if (stream.match(/^\[\[[^\]\n]*\]\]/)) return "meta"; // inline anchor
  if (stream.match(/^<\d+>(?=\s*$)/)) return "atom"; // callout at the end of a code line
  if (stream.match(/^\+\+[^+]+\+\+/) || stream.match(/^\+[^+\s](?:[^+]*[^+\s])?\+(?!\w)/)) return "string";
  if (stream.match(/^`[^`]+`/)) return "string";
  if (stream.match(/^\*\*[^*]+\*\*/) || stream.match(/^\*[^*\s](?:[^*]*[^*\s])?\*(?!\w)/)) return "strong";
  if (stream.match(/^__[^_]+__/) || stream.match(/^_[^_\s](?:[^_]*[^_\s])?_(?!\w)/)) return "emphasis";
  if (stream.match(/^#[^#\s](?:[^#]*[^#\s])?#(?!\w)/)) return "emphasis"; // highlight
  if (stream.match(/^\^[^^\s]+\^/) || stream.match(/^~[^~\s]+~/)) return "atom"; // super/subscript
  if (stream.match(/^\[[^\]\n]*\]/)) return "meta";
  if (stream.match(/^[a-z]?\|/)) return "processingInstruction"; // table cell
  if (stream.eatSpace()) return null;
  stream.next();
  stream.eatWhile(/[^\s`*_{[<+#^~|]/);
  return null;
}

export const asciidocMode: StreamParser<State> = {
  name: "asciidoc",
  startState: () => ({ verbatim: null, comment: false }),
  copyState: (s) => ({ ...s }),
  token(stream, state) {
    const sol = stream.sol();
    if (state.comment) {
      if (sol && stream.match(/^\/{4,}\s*$/)) state.comment = false;
      else stream.skipToEnd();
      return "comment";
    }
    if (state.verbatim) {
      if (sol && stream.match(/^\S+\s*$/, false) && stream.string.trim() === state.verbatim) {
        state.verbatim = null;
        stream.skipToEnd();
        return "processingInstruction";
      }
      stream.skipToEnd();
      return "monospace";
    }
    if (sol) {
      if (stream.match(/^\/{4,}\s*$/)) { state.comment = true; return "comment"; }
      if (stream.match(/^\/\/(?!\/).*/)) return "comment";
      const v = stream.string.match(VERBATIM);
      if (v) { state.verbatim = v[1]; stream.skipToEnd(); return "processingInstruction"; }
      if (stream.match(DELIMITER)) return "processingInstruction";
      if (stream.match(/^={1,6}\s.*$/) || stream.match(/^#{1,6}\s.*$/)) return "heading";
      if (stream.match(/^:!?[\w-]+!?:/)) return "attributeName";
      if (stream.match(/^\[\[[^\]]*\]\]\s*$/) || stream.match(/^\[[^\]]*\]\s*$/)) return "meta";
      if (stream.match(/^(?:'{3,}|<{3})\s*$/) || stream.match(/^\+\s*$/)) return "processingInstruction"; // breaks, list continuation
      if (stream.match(/^(?:ifn?def|ifeval|endif)::[^[]*\[.*\]\s*$/)) return "keyword"; // preprocessor conditional
      if (stream.match(/^<\d+>(?=\s)/)) return "atom"; // callout list
      if (stream.match(/^\.(?=[^.\s])/)) { stream.skipToEnd(); return "heading"; } // block title
      if (stream.match(/^[\w-]+::\S*\[.*\]\s*$/)) return "link"; // block macro
      if (stream.match(ADMONITION)) return "keyword";
      if (stream.match(/^\s*(\*{1,5}|-|\.{1,5}|\d+\.|[a-z]\.)\s/)) return "atom";
      if (stream.match(/^\s*\S.*?(:{2,4}|;;)(\s|$)/)) return "atom"; // description list term
    }
    return inline(stream);
  },
};
