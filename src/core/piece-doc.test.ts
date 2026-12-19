import { describe, expect, it } from "vitest";
import { indexLines } from "./line-index";
import { detectLineBreak, encodeLines, PieceDoc } from "./piece-doc";

const go = () => Promise.resolve(true);

async function docOf(text: string, encoding: "utf-8" | "utf-16le" | "utf-16be" = "utf-8") {
  const bom = encoding === "utf-16le" ? [0xff, 0xfe] : encoding === "utf-16be" ? [0xfe, 0xff] : [];
  const blob = new Blob([new Uint8Array(bom) as BlobPart, encodeLines(text, encoding) as BlobPart]);
  const index = (await indexLines(blob, go))!;
  return new PieceDoc(blob, index, await detectLineBreak(blob, index));
}

async function bytesOf(doc: PieceDoc): Promise<Uint8Array> {
  return new Uint8Array(await (await doc.toBlob()).arrayBuffer());
}

describe("PieceDoc", () => {
  it("writes the untouched file back byte for byte, BOM included", async () => {
    for (const enc of ["utf-8", "utf-16le", "utf-16be"] as const) {
      const doc = await docOf("one\r\ntwo\r\nthree\r\n", enc);
      const raw = new Uint8Array(await doc.blob.arrayBuffer());
      expect(await bytesOf(doc)).toEqual(raw);
      expect(doc.lineBreak).toBe("\r\n");
      expect(doc.edited).toBe(false);
    }
  });

  it("keeps the file's line breaks and encoding in what it writes", async () => {
    const doc = await docOf("a\r\nb\r\nc", "utf-16le");
    doc.replace(1, 2, ["B", "β"]);
    const out = new TextDecoder("utf-16le").decode((await bytesOf(doc)).slice(2));
    expect(out).toBe("a\r\nB\r\nβ\r\nc");
  });

  it("matches a plain copy through random edits, undo and redo", async () => {
    let seed = 7;
    const rand = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) % n);
    for (const ending of ["\n", ""]) {
      const original = Array.from({ length: 3000 }, (_, i) => `line ${i} ${"x".repeat(i % 7)}`).join("\n") + ending;
      const doc = await docOf(original);
      let model = original.split("\n");
      const history: string[][] = [];
      for (let step = 0; step < 300; step++) {
        const from = rand(model.length);
        const to = Math.min(model.length, from + rand(40));
        const lines = Array.from({ length: rand(5) + (to === from ? 1 : 0) }, (_, k) => `edit ${step}.${k}`);
        if (to === from && !lines.length) continue;
        history.push(model);
        doc.replace(from, to, lines);
        model = [...model.slice(0, from), ...lines, ...model.slice(to)];
        if (!model.length) model = [""];
        if (step % 50 === 49) {
          expect(doc.undo()).toBe(true);
          model = history.pop()!;
          expect(doc.redo()).toBe(true);
          doc.undo();
        }
      }
      expect(doc.lines).toBe(model.length);
      expect(await doc.readExact(0, doc.lines)).toEqual(model);
      expect(await doc.read(10, 25)).toEqual(model.slice(10, 35));
      expect(new TextDecoder().decode(await bytesOf(doc))).toBe(model.join("\n"));
    }
  });

  it("reads exact lines at the file's end, with or without a final line break", async () => {
    const withBreak = await docOf("a\nb\n");
    expect(await withBreak.readExact(1, 3)).toEqual(["b", ""]);
    const without = await docOf("a\nb");
    expect(await without.readExact(0, 2)).toEqual(["a", "b"]);
  });

  it("finds a line in changed and unchanged pieces", async () => {
    const doc = await docOf(Array.from({ length: 5000 }, (_, i) => `row ${i}`).join("\n"));
    doc.replace(100, 101, ["the NEEDLE here"]);
    expect(await doc.find("needle", 0, doc.lines, go)).toBe(100);
    expect(await doc.find("row 4321", 0, doc.lines, go)).toBe(4321);
    doc.replace(0, 50, ["x"]);
    expect(await doc.find("row 4321", 0, doc.lines, go)).toBe(4321 - 49);
    expect(await doc.find("needle", 52, doc.lines, go)).toBe(-1);
  });

  it("puts recovered edits back over the same file, and refuses another one", async () => {
    const text = Array.from({ length: 100 }, (_, i) => `row ${i}`).join("\n");
    const doc = await docOf(text);
    doc.replace(5, 6, ["changed"]);
    const edits = JSON.parse(JSON.stringify(doc.exportEdits()));
    const again = await docOf(text);
    expect(again.restoreEdits(edits)).toBe(true);
    expect(await again.readExact(4, 7)).toEqual(["row 4", "changed", "row 6"]);
    expect(again.edited).toBe(true);
    const other = await docOf(text + "\nmore");
    expect(other.restoreEdits(edits)).toBe(false);
    expect(other.edited).toBe(false);
    const sameSize = await docOf(text.replace("row 9", "row X"));
    expect(sameSize.restoreEdits({ ...edits, lines: 99 })).toBe(false);
  });
});

describe("revertTo", () => {
  it("goes back to an earlier version, undoably", async () => {
    const blob = new Blob(["a\nb\nc\n"]);
    const doc = new PieceDoc(blob, (await indexLines(blob, go))!, "\n");
    const start = doc.version;
    doc.replace(1, 2, ["B"]);
    doc.replace(1, 2, ["b"]); // the same text again, but another version
    expect(doc.version).not.toBe(start);
    doc.revertTo(start);
    expect(doc.version).toBe(start);
    expect(await doc.read(0, 3)).toEqual(["a", "b", "c"]);
    expect(doc.undo()).toBe(true);
    expect(doc.version).not.toBe(start);
  });
});
