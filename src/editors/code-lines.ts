import { invertedEffects } from "@codemirror/commands";
import { StateEffect, StateField, type EditorState, type Extension } from "@codemirror/state";
import { textLineEnding } from "../core/encoding";

// CodeMirror and Y.Text use one position per line break. Keep disk separators
// outside the editor so cursor, diagnostics and collaboration offsets stay valid.
const restore = StateEffect.define<string>();
const mixed = StateField.define<string>({
  create: () => "",
  update(previous, tr) {
    for (const effect of tr.effects) if (effect.is(restore)) return effect.value;
    if (!tr.docChanged) return previous;
    let start = 0, result = "";
    tr.changes.iterChanges((from, to, _a, _b, insert) => {
      const first = tr.startState.doc.lineAt(from).number - 1;
      const end = tr.startState.doc.lineAt(to).number - 1;
      const count = insert.lines - 1;
      if (first === end && !count) return;
      // Preserve existing separators in replacements. New lines inherit a neighbour.
      result += previous.slice(start, first) + previous.slice(first, Math.min(first + count, end));
      if (count > end - first) result += (previous[first] ?? previous[first - 1] ?? "n").repeat(count - (end - first));
      start = end;
    });
    return result + previous.slice(start);
  },
  provide: field => invertedEffects.of(tr => {
    const old = tr.startState.field(field);
    return tr.docChanged && tr.state.field(field) !== old ? [restore.of(old)] : [];
  }),
});

export function codeLines(source: string) {
  const style = textLineEnding(source);
  const sep = style === "crlf" ? "\r\n" : style === "cr" ? "\r" : "\n";
  const initial = style === "mixed" ? source.replace(/[^\r\n]+|\r\n?|\n/g, b =>
    b === "\r\n" ? "w" : b === "\r" ? "r" : b === "\n" ? "n" : "") : "";
  const extension: Extension = style === "mixed" ? mixed.init(() => initial) : [];
  function read(state: EditorState): string {
    if (style !== "mixed") return state.doc.sliceString(0, state.doc.length, sep);
    const breaks = state.field(mixed);
    let i = 0;
    return state.doc.toString().replace(/\n/g, () => {
      const code = breaks[i++];
      return code === "w" ? "\r\n" : code === "r" ? "\r" : "\n";
    });
  }
  // Most edits change the byte-independent character count. When it matches
  // (replacement, undo), compare chunks in order and stop at the first mismatch.
  let lastBreaks = "", extra = 0;
  function matches(state: EditorState, saved: string): boolean {
    const doc = state.doc;
    const breaks = style === "mixed" ? state.field(mixed) : "";
    if (breaks !== lastBreaks) {
      lastBreaks = breaks;
      extra = 0;
      for (let i = 0; i < breaks.length; i++) if (breaks[i] === "w") extra++;
    }
    if (doc.length + (style === "crlf" ? doc.lines - 1 : extra) !== saved.length) return false;
    const cursor = doc.iter();
    let offset = 0, line = 0;
    while (!cursor.next().done) {
      let part = cursor.value;
      if (cursor.lineBreak) {
        const code = breaks[line++];
        part = code === "w" ? "\r\n" : code === "r" ? "\r" : sep;
      }
      if (!saved.startsWith(part, offset)) return false;
      offset += part.length;
    }
    return offset === saved.length;
  }
  return { extension, read, matches };
}
