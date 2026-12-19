import { invertedEffects } from "@codemirror/commands";
import { StateEffect, StateField, type EditorState, type Extension, type Text } from "@codemirror/state";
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
  // What changed since the document was last found equal to the saved text: `since` is the doc
  // at that moment, and [from, to) covers every edit after it, in the current document.
  interface Edited { since: Text | null; range: [from: number, to: number] | null }
  let restartAt: Text | null = null;
  let verified: { saved: string; doc: Text } | null = null;
  const edited = StateField.define<Edited>({
    create: (state) => {
      verified = { saved: source, doc: state.doc }; // a new editor shows the text it was given
      return { since: state.doc, range: null };
    },
    update(prev, tr) {
      if (!tr.docChanged) return prev;
      const fresh = restartAt !== null && tr.startState.doc === restartAt;
      const kept = fresh ? null : prev.range;
      let from = kept ? tr.changes.mapPos(kept[0], -1) : Infinity;
      let to = kept ? tr.changes.mapPos(kept[1], 1) : -Infinity;
      tr.changes.iterChangedRanges((_fa, _ta, fb, tb) => {
        from = Math.min(from, fb);
        to = Math.max(to, tb);
      });
      return { since: fresh ? restartAt : prev.since, range: from <= to ? [from, to] : kept };
    },
  });
  const extension: Extension = style === "mixed" ? mixed.init(() => initial) : edited;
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
    if (style !== "mixed") {
      const e = state.field(edited, false);
      // Equal lengths, and nothing outside [from, to) changed since an equal state: compare that part only.
      if (e && verified && verified.saved === saved && e.since === verified.doc) {
        if (!e.range) return true;
        const [from, to] = e.range;
        const at = (pos: number) => pos + (style === "crlf" ? doc.lineAt(pos).number - 1 : 0);
        const equal = saved.startsWith(doc.sliceString(from, to, sep), at(from));
        if (equal) remember(saved, doc);
        return equal;
      }
    }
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
    const equal = offset === saved.length;
    if (equal) remember(saved, doc);
    return equal;
  }
  /** The document equals the saved text: later checks compare only what is edited after this. */
  function remember(saved: string, doc: Text): void {
    verified = { saved, doc };
    restartAt = doc;
  }
  return { extension, read, matches };
}
