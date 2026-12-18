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
