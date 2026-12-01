import type { FormatModule, ParseResult } from "../core/types";

// Convert a 1-based line/column (as parser errors report) to a text offset, so
// diagnostics can point at a position. Approximate: treats any newline as 1 char.
export function lineColToOffset(text: string, line: number, col: number): number {
  const lines = text.split(/\r\n|\r|\n/);
  let off = 0;
  for (let i = 0; i < line - 1 && i < lines.length; i++) {
    off += (lines[i]?.length ?? 0) + 1;
  }
  return off + Math.max(0, col - 1);
}

/** A text format whose model is the text itself, with optional highlighting. */
export function textImpl(language?: () => unknown): FormatModule {
  const mod: FormatModule = {
    parse: (text): ParseResult => ({ ok: true, model: text, diagnostics: [] }),
    serialize: (model) => String(model),
  };
  if (language) mod.language = language;
  return mod;
}

/** Opaque to the format layer: the text or the bytes as they are, for a viewer to decode. */
export function opaqueImpl(): FormatModule {
  return {
    ...textImpl(),
    parseBinary: (bytes): ParseResult => ({ ok: true, model: bytes, diagnostics: [] }),
    serializeBinary: (model) => model as Uint8Array,
  };
}

/** A binary format whose editor owns the bytes: the model holds the original, saved back unchanged. */
export function passthroughBinary(name?: string): FormatModule {
  const what = name ? `${name} is a binary format` : "binary format";
  return {
    parse() {
      throw new Error(`${what}; use parseBinary`);
    },
    serialize() {
      throw new Error(`${what}; use serializeBinary`);
    },
    parseBinary(bytes): ParseResult {
      return { ok: true, model: { bytes }, diagnostics: [] };
    },
    serializeBinary(model) {
      return (model as { bytes: Uint8Array }).bytes;
    },
  };
}
