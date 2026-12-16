import { describe, expect, it } from "vitest";
import { scriptFaces } from "./pptxcraft-scripts";

describe("the faces a slide's text needs", () => {
  it.each([
    ["Summer Ωδή Лето", []],
    ["السوق الليلي", ["arabic"]],
    ["بازار شبانه، پ چ گ", ["arabic"]],
    ["שוק לילה", ["hebrew"]],
    ["ตลาดกลางคืน", ["thai"]],
    ["여름밤 야시장", ["hangul"]],
    ["﻿<a:t>Plain</a:t>", []],
  ])("%s", (text, faces) => {
    expect(scriptFaces(text, true)).toEqual(faces);
  });

  it("gives hanzi the Chinese face, or the Japanese one in a Japanese deck", () => {
    expect(scriptFaces("街頭藝術現場音樂", true)).toEqual(["hans"]);
    expect(scriptFaces("夏祭", false)).toEqual(["japanese"]);
    expect(scriptFaces("夏のナイトマーケット", false)).toEqual(["japanese"]);
  });

  it("asks for every script of a mixed deck", () => {
    expect(scriptFaces("夏 שלום مرحبا", true)).toEqual(["hans", "arabic", "hebrew"]);
  });
});
