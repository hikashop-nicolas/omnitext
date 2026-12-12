import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import opentype from "opentype.js";
import { isWoff2, woff2ToSfnt } from "./woff2";

const FONTS = path.resolve(__dirname, "../../node_modules/katex/dist/fonts");
const read = (name: string) => new Uint8Array(fs.readFileSync(path.join(FONTS, name)));
const parse = (b: Uint8Array | ArrayBuffer) =>
  opentype.parse(b instanceof ArrayBuffer ? b : (b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer));

describe("woff2ToSfnt", () => {
  it("rebuilds the font a .woff2 compresses, glyph for glyph", async () => {
    for (const name of ["KaTeX_Main-Regular", "KaTeX_Math-Italic", "KaTeX_AMS-Regular"]) {
      const woff2 = read(`${name}.woff2`);
      expect(isWoff2(woff2)).toBe(true);
      const a = parse(await woff2ToSfnt(woff2));
      const b = parse(read(`${name}.ttf`));
      const family = (f: opentype.Font) => (f.names as unknown as { windows?: { fontFamily?: { en?: string } } }).windows?.fontFamily?.en;
      expect(family(a)).toBe(family(b));
      expect(family(a)).toMatch(/^KaTeX_/);
      expect(a.glyphs.length).toBe(b.glyphs.length);
      for (let i = 0; i < b.glyphs.length; i++) {
        const ga = a.glyphs.get(i), gb = b.glyphs.get(i);
        expect([ga.advanceWidth, ga.leftSideBearing, ga.getPath(0, 0, 72).toPathData(2)])
          .toEqual([gb.advanceWidth, gb.leftSideBearing, gb.getPath(0, 0, 72).toPathData(2)]);
      }
    }
  });

  it("refuses what is not a whole WOFF2 font", async () => {
    const woff2 = read("KaTeX_Main-Regular.woff2");
    expect(isWoff2(read("KaTeX_Main-Regular.woff"))).toBe(false);
    await expect(woff2ToSfnt(woff2.subarray(0, 200))).rejects.toThrow();
    const collection = woff2.slice();
    collection.set([0x74, 0x74, 0x63, 0x66], 4);
    await expect(woff2ToSfnt(collection)).rejects.toThrow(/collection/);
  });
});
