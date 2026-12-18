// Bundle with node_modules/.bin/rolldown scripts/bench-text.ts --format iife -o /tmp/bench-text.js
// Run with node /tmp/bench-text.js or load it as a script in a test WebView.
// Timing includes a CodeMirror transaction and the shell's saved-text check.
// No DOM, drawing, lint, storage, network or real user files.
import { EditorState } from "@codemirror/state";
import { codeLines } from "../src/editors/code-lines";
import { decodeBytes, encodeText } from "../src/core/encoding";

const median = (xs: number[]) => xs.sort((a,b) => a-b)[Math.floor(xs.length / 2)]!;
function run(mib: number) {
  const saved = ("x".repeat(79) + "\n").repeat(Math.floor(mib * 1048576 / 80));
  const lines = codeLines(saved);
  const started = performance.now();
  const base = EditorState.create({ doc: saved, extensions: lines.extension });
  const createMs = performance.now() - started;
  function measure(old: boolean) {
    const samples = [];
    let state = base;
    // Batch the fast path to exceed the WebView timer resolution.
    const batch = old ? 1 : 100;
    for (let i = 0; i < 13; i++) {
      const t = performance.now();
      for (let j = 0; j < batch; j++) {
        state = state.update({ changes: { from: 100, insert: "a" } }).state;
        if (old ? state.doc.toString() === saved : lines.matches(state, saved)) throw Error("missing edit");
      }
      if (i >= 2) samples.push((performance.now() - t) / batch);
    }
    return median(samples);
  }
  return { mib, createMs, previousMs: measure(true), currentMs: measure(false) };
}

try {
  const sample = "a\r\nb\rc\n";
  const lines = codeLines(sample);
  const state = EditorState.create({ doc: sample, extensions: lines.extension });
  const edited = lines.read(state.update({ changes: { from: 0, insert: "🎻" } }).state);
  if (edited !== "🎻" + sample) throw Error("line endings");
  for (const label of ["utf-8", "utf-16le", "utf-16be"]) {
    if (decodeBytes(encodeText(edited, { label, bom: true }).buffer).text !== edited) throw Error(label);
  }
  for (const [label, text] of [["windows-1252", "€é"], ["shift_jis", "あ"], ["gbk", "中"]] as const) {
    if (decodeBytes(encodeText(text, { label, bom: false }).buffer, label).text !== text) throw Error(label);
  }
  console.log(JSON.stringify([1, 5, 10].map(run)));
} catch (error) {
  console.error(String(error));
  throw error;
}
