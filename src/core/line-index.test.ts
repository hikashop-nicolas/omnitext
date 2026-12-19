import { describe, expect, it } from "vitest";
import { findLine, indexLines, lineOffset, readLines, STEP } from "./line-index";

const go = () => Promise.resolve(true);
const blobOf = (s: string | Uint8Array) => new Blob([s as BlobPart]);
const numbered = (n: number, eol = "\n") => Array.from({ length: n }, (_, i) => `line ${i}`).join(eol);

describe("line index", () => {
  it("counts lines and finds every STEP-th start", async () => {
    const text = numbered(3 * STEP + 5);
    const blob = blobOf(text);
    const index = (await indexLines(blob, go))!;
    expect(index.done).toBe(true);
    expect(index.lines).toBe(3 * STEP + 5);
    expect(index.starts).toHaveLength(4);
    expect(await lineOffset(blob, index, STEP)).toBe(text.indexOf(`line ${STEP}\n`));
    expect(await lineOffset(blob, index, STEP + 7)).toBe(text.indexOf(`line ${STEP + 7}\n`));
  });

  it("reads any range of lines, CR dropped", async () => {
    const blob = blobOf(numbered(5000, "\r\n"));
    const index = (await indexLines(blob, go))!;
    expect(await readLines(blob, index, 0, 2)).toEqual(["line 0", "line 1"]);
    expect(await readLines(blob, index, 2047, 3)).toEqual(["line 2047", "line 2048", "line 2049"]);
    expect(await readLines(blob, index, 4998, 10)).toEqual(["line 4998", "line 4999"]);
    expect(await readLines(blob, index, 6000, 3)).toEqual([]);
  });

  it("keeps an empty last line after a final line break, as editors show it", async () => {
    const blob = blobOf("a\nb\n");
    const index = (await indexLines(blob, go))!;
    expect(index.lines).toBe(3);
    expect(await readLines(blob, index, 0, 5)).toEqual(["a", "b", ""]);
  });

  it("reads UTF-16 with its byte order mark, and UTF-8 past its own", async () => {
    const le = new Uint8Array([0xff, 0xfe, ...[..."é\nz\n0a"].flatMap((c) => [c.charCodeAt(0) & 0xff, c.charCodeAt(0) >> 8])]);
    const idx = (await indexLines(blobOf(le), go))!;
    expect(await readLines(blobOf(le), idx, 0, 9)).toEqual(["é", "z", "0a"]);
    const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("x\ny")]);
    const u8 = (await indexLines(blobOf(bom), go))!;
    expect(await readLines(blobOf(bom), u8, 0, 9)).toEqual(["x", "y"]);
  });

  it("cuts a huge line and reads no more than asked", async () => {
    const blob = blobOf("x".repeat(3_000_000) + "\nshort");
    const index = (await indexLines(blob, go))!;
    const [first] = await readLines(blob, index, 0, 1, 100);
    expect(first).toHaveLength(100);
    expect(await readLines(blob, index, 1, 1)).toEqual(["short"]);
  });

  it("stops scanning when asked to", async () => {
    expect(await indexLines(blobOf("a\n".repeat(10)), () => Promise.resolve(false))).toBeNull();
  });
});

describe("findLine", () => {
  it("finds the line of a match, case ignored, from a line onwards", async () => {
    const blob = blobOf(numbered(5000) + "\nthe END");
    const index = (await indexLines(blob, go))!;
    expect(await findLine(blob, index, "LINE 2500", 0, index.lines, go)).toBe(2500);
    expect(await findLine(blob, index, "line 1", 2, index.lines, go)).toBe(10);
    expect(await findLine(blob, index, "end", 0, index.lines, go)).toBe(5000);
    expect(await findLine(blob, index, "line 3", 4000, 4500, go)).toBe(-1);
    expect(await findLine(blob, index, "nowhere", 0, index.lines, go)).toBe(-1);
  });

  it("finds a match that straddles two slices", async () => {
    const pad = "a".repeat(4 * 1024 * 1024 - 3);
    const blob = blobOf(`${pad}\nneedle here`);
    const index = (await indexLines(blob, go))!;
    expect(await findLine(blob, index, "needle", 0, index.lines, go)).toBe(1);
  });
});
