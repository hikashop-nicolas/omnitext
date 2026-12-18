import { gunzipSync } from "fflate";
import { parseMetafile, pictureToSvg } from "richdoc/metafile";
import { metafileKind } from "../core/sniff";
import type { FormatModule, ParseResult } from "../core/types";

// A WMF/EMF keeps its own bytes (saved back unchanged); the image view gets them replayed as an
// SVG, which stays sharp at any zoom. richdoc's player is pure JS, so this also runs in tests.

/** What the image viewer shows for a picture the browser cannot decode itself. */
export interface ShownPicture {
  bytes: Uint8Array;
  mime: string;
  width: number;
  height: number;
}

interface MetafileModel {
  bytes: Uint8Array;
  shown: ShownPicture | null;
}

/** The long edge a picture is drawn at, at least: fit never enlarges, and vectors scale for free. */
const MIN_EDGE = 1200;
const MAX_EDGE = 4096;

/** The metafile itself: .wmz / .emz are gzip-wrapped. */
function unwrap(bytes: Uint8Array): Uint8Array {
  return bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes;
}

/** A WMF/EMF replayed as a standalone SVG with an intrinsic size, or null when it draws nothing. */
export function metafileToSvg(raw: Uint8Array): ShownPicture | null {
  let bytes: Uint8Array;
  try {
    bytes = unwrap(raw);
  } catch {
    return null;
  }
  const kind = metafileKind(bytes);
  if (!kind) return null;
  let pic: ReturnType<typeof parseMetafile>;
  try {
    pic = parseMetafile(bytes);
  } catch {
    return null;
  }
  if (!pic || !pic.items.length || !(pic.width > 0) || !(pic.height > 0)) return null;
  // Points when the header states a real size (placeable WMF, EMF), logical units otherwise.
  const physical = kind === "emf" || bytes[0] === 0xd7;
  const px = physical ? 96 / 72 : 1;
  const long = Math.max(pic.width, pic.height) * px;
  const scale = (long < MIN_EDGE ? MIN_EDGE / long : long > MAX_EDGE ? MAX_EDGE / long : 1) * px;
  const width = Math.max(1, Math.round(pic.width * scale));
  const height = Math.max(1, Math.round(pic.height * scale));
  // Give the SVG a size of its own (richdoc's stretches over a box) and the white paper it was drawn for.
  const svg = pictureToSvg(pic).replace(
    /^<svg\b([^>]*?)\s*preserveAspectRatio="none"([^>]*)>/,
    `<svg width="${width}" height="${height}"$1$2><rect width="100%" height="100%" fill="#fff"/>`,
  );
  return { bytes: new TextEncoder().encode(svg), mime: "image/svg+xml", width, height };
}

export const metafileImpl: FormatModule = {
  parse() {
    throw new Error("a metafile is binary; use parseBinary");
  },
  serialize() {
    throw new Error("a metafile is binary; use serializeBinary");
  },
  parseBinary(bytes): ParseResult {
    const model: MetafileModel = { bytes, shown: metafileToSvg(bytes) };
    return { ok: true, model, diagnostics: [] };
  },
  serializeBinary: (model) => (model as MetafileModel).bytes,
  toView: (model, view) => (view === "image" ? ((model as MetafileModel).shown ?? undefined) : undefined),
};
