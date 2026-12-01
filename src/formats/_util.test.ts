import { describe, expect, it } from "vitest";
import { opaqueImpl, passthroughBinary, textImpl } from "./_util";

describe("format impl helpers", () => {
  it("textImpl keeps the text as the model and adds a language only when given", () => {
    expect(textImpl().serialize(textImpl().parse("a\r\nb").model)).toBe("a\r\nb");
    expect(textImpl().language).toBeUndefined();
    expect(textImpl(() => "lang").language?.()).toBe("lang");
  });

  it("opaqueImpl passes bytes through untouched", () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const m = opaqueImpl();
    expect(m.serializeBinary!(m.parseBinary!(bytes).model)).toBe(bytes);
  });

  it("passthroughBinary wraps the bytes and refuses text", () => {
    const bytes = new Uint8Array([4, 5]);
    const m = passthroughBinary("pdf");
    expect(m.parseBinary!(bytes).model).toEqual({ bytes });
    expect(m.serializeBinary!({ bytes })).toBe(bytes);
    expect(() => m.parse("x")).toThrow("pdf is a binary format; use parseBinary");
    expect(() => passthroughBinary().serialize(null)).toThrow("binary format; use serializeBinary");
  });
});
