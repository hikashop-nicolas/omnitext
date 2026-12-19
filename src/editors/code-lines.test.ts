import { EditorState, type Transaction } from "@codemirror/state";
import { history, undo, redo } from "@codemirror/commands";
import { expect, it } from "vitest";
import { codeLines } from "./code-lines";
import { decodeBytes, encodeText, textLineEnding } from "../core/encoding";

it.each(["\n", "\r", "\r\n", "\r\nb\rc\n"])("round-trips separators %j through a text edit", eol => {
  const source = "a" + eol + "z" + eol;
  const lines = codeLines(source);
  const state = EditorState.create({ doc: source, extensions: lines.extension });
  const changed = state.update({ changes: { from: 0, to: 1, insert: "X" } }).state;
  expect(lines.read(changed)).toBe("X" + source.slice(1));
  for (const label of ["utf-16le", "utf-16be", "utf-8"]) {
    const bytes = encodeText(lines.read(changed), { label, bom: true });
    expect(textLineEnding(decodeBytes(bytes.buffer).text)).toBe(textLineEnding(source));
  }
});

it("tracks mixed separators across insert, delete, undo and redo", () => {
  const source = "a\r\nb\nc\rd";
  const lines = codeLines(source);
  let state = EditorState.create({ doc: source, extensions: [lines.extension, history()] });
  const dispatch = (tr: Transaction) => { state = tr.state; };
  dispatch(state.update({ changes: [{ from: 1, to: 2 }, { from: 5, insert: "\nX" }] }));
  expect(lines.read(state)).toBe("ab\nc\rX\rd");
  expect(undo({ state, dispatch })).toBe(true);
  expect(lines.read(state)).toBe(source);
  expect(redo({ state, dispatch })).toBe(true);
  expect(lines.read(state)).toBe("ab\nc\rX\rd");
});

it.each(["", "a\n\nb", "a\r\nb\r\n", "a\rb", "a\nb\r\nc\r", "x\r\n".repeat(500)])(
  "matches the saved representation across an edit and undo (case %#)", source => {
    const lines = codeLines(source);
    const state = EditorState.create({ doc: source, extensions: lines.extension });
    expect(lines.matches(state, source)).toBe(true);
    const edit = state.update({ changes: { from: 0, to: source ? 1 : 0, insert: "X" } });
    expect(lines.matches(edit.state, source)).toBe(false);
    expect(lines.matches(edit.state, lines.read(edit.state))).toBe(true);
    const undone = edit.state.update({ changes: edit.changes.invert(state.doc) }).state;
    expect(lines.matches(undone, source)).toBe(true);
  },
);

it.each(["\n", "\r\n", "\r"])("compares same-length edits correctly through edits, undo and a save (%j)", (eol) => {
  const source = ["alpha", "beta", "gamma", "delta"].join(eol) + eol;
  const lines = codeLines(source);
  let state = EditorState.create({ doc: source, extensions: [lines.extension, history()] });
  const dispatch = (tr: Transaction) => { state = tr.state; };
  const replace = (from: number, insert: string) => dispatch(state.update({ changes: { from, to: from + insert.length, insert } }));
  replace(1, "L"); // aLpha: same length, different
  expect(lines.matches(state, source)).toBe(false);
  replace(1, "l"); // back to the saved text by typing
  expect(lines.matches(state, source)).toBe(true);
  replace(state.doc.length - 3, "TA"); // deTAa
  replace(2, "P"); // alPha, a second region
  expect(lines.matches(state, source)).toBe(false);
  expect(undo({ state, dispatch })).toBe(true);
  expect(lines.matches(state, source)).toBe(false); // the end is still changed
  expect(undo({ state, dispatch })).toBe(true);
  expect(lines.matches(state, source)).toBe(true);
  // A save: the edited text becomes the saved one, then a same-length edit and its reversal.
  replace(0, "A");
  const saved = lines.read(state);
  expect(lines.matches(state, saved)).toBe(true);
  replace(0, "a");
  expect(lines.matches(state, saved)).toBe(false);
  expect(lines.matches(state, source)).toBe(true);
  replace(0, "A");
  expect(lines.matches(state, saved)).toBe(true);
  // Line breaks changed at equal length: "a\nb" against "ab\n".
  const joined = codeLines("ab" + eol + "cd" + eol);
  let j = EditorState.create({ doc: "ab" + eol + "cd" + eol, extensions: joined.extension });
  j = j.update({ changes: [{ from: 1, to: 2, insert: "\nb" }, { from: 2, to: 3 }] }).state; // "a\nbcd\n"
  expect(joined.matches(j, "ab" + eol + "cd" + eol)).toBe(false);
});

it.each(["\n", "\r\n", "\r", "mixed"])("agrees with a full comparison over random edits (%j)", (eol) => {
  let seed = 7;
  const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const source = eol === "mixed" ? "ab\r\ncd\nef\rgh\n" : ["ab", "cd", "ef", "gh"].join(eol) + eol;
  const lines = codeLines(source);
  let state = EditorState.create({ doc: source, extensions: [lines.extension, history()] });
  const dispatch = (tr: Transaction) => { state = tr.state; };
  let saved = source;
  for (let step = 0; step < 400; step++) {
    const len = state.doc.length;
    const kind = rand(6);
    if (kind === 0 && undo({ state, dispatch })) {
      // undone
    } else if (kind === 1) {
      saved = lines.read(state); // a save
    } else {
      const from = rand(len + 1);
      const to = kind === 2 ? Math.min(len, from + 1 + rand(2)) : kind === 3 ? from : Math.min(len, from + 1);
      const insert = kind === 3 ? "\n" : kind === 2 ? "" : "abcz"[rand(4)]!.repeat(to - from);
      dispatch(state.update({ changes: { from, to, insert } }));
    }
    expect(lines.matches(state, saved), `step ${step}`).toBe(lines.read(state) === saved);
  }
});
