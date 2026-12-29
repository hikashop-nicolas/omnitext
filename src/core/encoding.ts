import type { TextEncoding } from "./types";

export interface DecodedText {
  text: string;
  encoding: TextEncoding;
  /** True if save cannot reproduce the original encoding byte-for-byte. */
  lossyOnSave: boolean;
}

/** UTF-16 BOM present: text despite the NUL bytes a binary sniffer would trip on. */
export function hasUtf16Bom(buffer: ArrayBuffer): boolean {
  const b = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 2));
  return b.length >= 2 && ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff));
}

const SNIFF_BYTES = 8192;
/** How much of a sample must alternate with NUL before it reads as BOM-less UTF-16. */
const UTF16_SHARE = 0.9;
/** A NUL run this long is buffer padding, not content: it says nothing about the file. */
const PADDING_RUN = 8;
/** More NULs than this are structure rather than strays. */
const STRAY_NUL_SHARE = 0.05;

/**
 * BOM-less UTF-16, which a Windows export often is: every other byte of mostly-ASCII text is
 * NUL, on the odd side for little-endian and the even side for big-endian. Without this it
 * reads as binary and a .csv full of NULs opened as hex (issue #49).
 */
export function looksUtf16(buffer: ArrayBuffer): "utf-16le" | "utf-16be" | null {
  const bytes = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, SNIFF_BYTES));
  const pairs = Math.floor(bytes.length / 2);
  // A few characters only: every one has to be ASCII text.
  const short = bytes.length < 16;
  if (short && (pairs < 2 || bytes.length % 2)) return null;
  const share = short ? 1 : UTF16_SHARE;
  let le = 0;
  let be = 0;
  for (let i = 0; i < pairs; i++) {
    const lo = bytes[i * 2]!;
    const hi = bytes[i * 2 + 1]!;
    if (hi === 0 && (short ? isAsciiText(lo) : lo !== 0)) le++;
    if (lo === 0 && (short ? isAsciiText(hi) : hi !== 0)) be++;
  }
  if (le / pairs >= share) return "utf-16le";
  if (be / pairs >= share) return "utf-16be";
  return short ? null : utf16Script(bytes);
}

const isAsciiText = (b: number): boolean => (b >= 32 && b < 127) || b === 9 || b === 10 || b === 13;

/** UTF-16 in another alphabet, where only the spaces, digits and line breaks have a NUL: one byte
 *  order must read as clean text throughout, and the bytes must not read as text on their own. */
function utf16Script(bytes: Uint8Array): "utf-16le" | "utf-16be" | null {
  // Every other byte of Devanagari is a tab, which text on its own never has so many of.
  const tabs = bytes.reduce((n, b) => n + Number(b === 9), 0);
  if (!bytes.includes(0) || (mostlyText(bytes) && tabs < bytes.length / 4)) return null;
  const even = bytes.subarray(0, bytes.length - (bytes.length % 2));
  for (const label of ["utf-16le", "utf-16be"] as const) {
    // A pair cut by the end of the sample leaves half a character there.
    const text = new TextDecoder(label).decode(even).replace(/\ufffd$/, "");
    let common = 0;
    for (const ch of text) if (ch.length === 1 && isAsciiText(ch.charCodeAt(0))) common++;
    if (common >= 2 && /^[\p{L}\p{M}\p{N}\p{P}\p{S}\p{Zs}\p{Cf}\t\r\n]+$/u.test(text) && !text.includes("\ufffd")) return label;
  }
  return null;
}

/**
 * Text vs binary sniff for a file whose type is unknown, over the first 8 KB.
 *
 * A NUL byte still means binary, with one exception: a long run of them is a zero-filled
 * buffer rather than content. Kernel ring-buffer dumps (pstore/ramoops, issue #43) and
 * other log exports are plain text sitting in such a buffer, and reading them as hex
 * helps nobody. Scattered NULs (compressed data, BOM-less UTF-16) still route to hex,
 * where the text would only decode into garbage.
 */
export function looksBinary(buffer: ArrayBuffer): boolean {
  const bytes = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, SNIFF_BYTES));
  if (bytes.length === 0) return false;
  let content = 0;
  let control = 0;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    if (b === 0) {
      let run = 1;
      while (i + run < bytes.length && bytes[i + run] === 0) run++;
      // A run that reaches the end of the sample is padding whatever its length: the file
      // may well continue with more of it.
      if (run < PADDING_RUN && i + run < bytes.length) return true;
      i += run - 1;
      continue;
    }
    content++;
    // Allow tab (9), LF (10), CR (13), ESC (27); other low control codes are not text.
    if ((b < 9 || (b > 13 && b < 32)) && b !== 27) control++;
  }
  if (content === 0) return true; // nothing but padding: no text to show
  return control / content > 0.1;
}

/** At least 90% of the first 8 KB, NULs aside, decodes as readable UTF-8 text. */
export function mostlyText(bytes: Uint8Array): boolean {
  const sample = new TextDecoder("utf-8").decode(bytes.subarray(0, 8192));
  let content = 0;
  let text = 0;
  for (const ch of sample) {
    if (ch === "\0") continue;
    content++;
    const c = ch.codePointAt(0)!;
    // U+FFFD is what invalid bytes decode to: compressed data is full of it.
    if (c === 9 || c === 10 || c === 13 || (c >= 32 && c !== 127 && c !== 0xfffd)) text++;
  }
  return content >= 16 && text / content >= 0.9;
}

/** Readable text with a few stray NULs in it, as crashed logs and recovered files have (issue #118).
 *  The sniff above calls it binary; behind a text extension it opens as text, NULs kept. */
export function textWithStrayNuls(buffer: ArrayBuffer): boolean {
  const bytes = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, SNIFF_BYTES));
  let nuls = 0;
  for (const b of bytes) if (b === 0) nuls++;
  return nuls <= bytes.length * STRAY_NUL_SHARE && mostlyText(bytes);
}

/** Encodings offered by the "reopen with encoding" picker (TextDecoder built-ins). */
export const ENCODINGS = ["utf-8", "utf-16le", "utf-16be", "windows-1252", "iso-8859-15", "shift_jis", "euc-jp", "gbk", "big5", "windows-1251", "koi8-r"] as const;

/** Above this size the text may not fit in one JS string (V8 stops near 512 million
    characters, and decoding past it silently yields nothing), so the open path routes the
    file elsewhere. A 400 MiB log opens and types normally on a desktop. */
export const TEXT_DECODE_MAX_BYTES = 500 * 1024 * 1024;

export function exceedsTextDecodeLimit(byteLength: number): boolean {
  return byteLength > TEXT_DECODE_MAX_BYTES;
}

/** Above this a text file opens read-only, read from the file where it is shown. A phone's web
    view has less memory to give than a desktop tab: a 400 MiB log takes about 540 MB to edit. */
export function editableTextLimit(native: boolean): number {
  return native ? 128 * 1024 * 1024 : TEXT_DECODE_MAX_BYTES;
}

export type LineEnding = "lf" | "crlf" | "cr" | "mixed" | "none";

/** The dominant line ending in the bytes: LF (Unix), CRLF (Windows), CR (classic Mac),
    "mixed" when more than one style is present, or "none" when there are no line breaks.
    Scans a bounded prefix so a huge file does not stall the status bar. */
export function detectLineEnding(bytes: Uint8Array): LineEnding {
  const limit = Math.min(bytes.length, 1 << 20); // 1 MB is plenty to classify a text file
  let crlf = 0;
  let lf = 0;
  let cr = 0;
  for (let i = 0; i < limit; i++) {
    const b = bytes[i]!;
    if (b === 0x0d) {
      if (bytes[i + 1] === 0x0a) {
        crlf++;
        i++; // consume the LF of this CRLF pair
      } else {
        cr++;
      }
    } else if (b === 0x0a) {
      lf++;
    }
  }
  const styles = (crlf > 0 ? 1 : 0) + (lf > 0 ? 1 : 0) + (cr > 0 ? 1 : 0);
  if (styles === 0) return "none";
  if (styles > 1) return "mixed";
  if (crlf > 0) return "crlf";
  if (cr > 0) return "cr";
  return "lf";
}

/** Inspect decoded characters so a UTF-16 CRLF counts as one break. */
export function textLineEnding(text: string): LineEnding {
  const lf = text.indexOf("\n");
  const cr = text.indexOf("\r");
  if (cr < 0) return lf < 0 ? "none" : "lf";
  if (lf < 0) return "cr";
  return /\r(?!\n)|(?:^|[^\r])\n/.test(text) ? "mixed" : "crlf";
}

export function decodeBytes(buffer: ArrayBuffer, forced?: string): DecodedText {
  const bytes = new Uint8Array(buffer);
  const mark = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? "utf-8"
    : hasUtf16Bom(buffer) ? (bytes[0] === 0xff ? "utf-16le" : "utf-16be") : null;
  let label = mark ?? looksUtf16(buffer) ?? "utf-8";
  if (forced) {
    try { label = new TextDecoder(forced).encoding; } catch { /* use detection */ }
  }
  // Decode the entire input once. Stripping the BOM by hand first would lose
  // a real U+FEFF at the start of the document.
  try {
    const text = new TextDecoder(label, { fatal: true }).decode(bytes);
    return { text, encoding: { label, bom: label === mark }, lossyOnSave: false };
  } catch {
    if (!forced && !mark && label === "utf-8") return decodeBytes(buffer, "windows-1252");
    const text = new TextDecoder(label).decode(bytes);
    return { text, encoding: { label, bom: label === mark, malformed: true }, lossyOnSave: true };
  }
}

/** No replacement characters or silent transcoding on save. */
export class EncodingLoss extends Error {}

// Invert the browser's own mappings only when saving a legacy document. Most
// encodings in the menu need just 128 entries. Cache the last alphabet only.
let alphabet: { label: string; codes: Map<string, number> } | undefined;
function legacyAlphabet(label: string): Map<string, number> {
  if (alphabet?.label === label) return alphabet.codes;
  const decoder = new TextDecoder(label);
  const codes = new Map<string, number>();
  const buf = new Uint8Array(2);
  const one = buf.subarray(0, 1);
  function add(bytes: Uint8Array, value: number) {
    const char = decoder.decode(bytes);
    if (char && char !== "\ufffd" && char.length === (char.codePointAt(0)! > 0xffff ? 2 : 1)
        && !codes.has(char)) codes.set(char, value);
  }
  for (let i = 128; i <= 255; i++) {
    one[0] = i;
    add(one, i);
  }
  if (["shift_jis", "gbk", "big5", "euc-jp"].includes(label)) {
    for (let i = 0x81; i <= 0xfe; i++) {
      if (label === "shift_jis" && i > 0x9f && i < 0xe0) continue;
      buf[0] = i;
      for (let j = 0x40; j <= 0xfe; j++) {
        buf[1] = j;
        add(buf, i * 256 + j);
      }
    }
    if (label === "euc-jp") {
      const triple = new Uint8Array([0x8f, 0, 0]);
      for (let i = 0xa1; i <= 0xfe; i++) {
        triple[1] = i;
        for (let j = 0xa1; j <= 0xfe; j++) {
          triple[2] = j;
          add(triple, 0x8f0000 + i * 256 + j);
        }
      }
    }
  }
  alphabet = { label, codes };
  return codes;
}

export function encodeText(text: string, encoding: TextEncoding): Uint8Array<ArrayBuffer> {
  const { label, bom } = encoding;
  if (encoding.malformed || /[\ud800-\udfff]/u.test(text)) throw new EncodingLoss(label);
  if (label === "utf-8") return new TextEncoder().encode(bom ? "\ufeff" + text : text);
  if (label === "utf-16le" || label === "utf-16be") {
    const bytes = new Uint8Array((text.length + Number(bom)) * 2);
    const view = new DataView(bytes.buffer);
    const le = label === "utf-16le";
    if (bom) view.setUint16(0, 0xfeff, le);
    for (let i = 0, p = bom ? 2 : 0; i < text.length; i++, p += 2) view.setUint16(p, text.charCodeAt(i), le);
    return bytes;
  }
  if (!ENCODINGS.some(enc => enc === label)) throw new EncodingLoss(label);
  const width = label === "euc-jp" ? 3 : ["shift_jis", "gbk", "big5"].includes(label) ? 2 : 1;
  const out = new Uint8Array(text.length * width);
  let p = 0;
  let codes: Map<string, number> | undefined;
  for (const char of text) {
    const ascii = char.charCodeAt(0);
    const code = ascii < 128 ? ascii : (codes ??= legacyAlphabet(label)).get(char);
    if (code === undefined) throw new EncodingLoss(label);
    if (code > 65535) out[p++] = code >>> 16;
    if (code > 255) out[p++] = code >>> 8;
    out[p++] = code;
  }
  return p === out.length ? out : out.slice(0, p);
}

// --- legacy (pre-Unicode) byte strings, e.g. zip entry names written by DOS/Windows tools ---

/** Code pages a legacy zip name may be in; "ibm437" is decoded from our own table. */
export const LEGACY_NAME_ENCODINGS = ["ibm437", "shift_jis", "gbk", "big5", "euc-kr", "ibm866", "windows-1252"] as const;

// CP437 upper half (0x80-0xFF), the DOS code page zip names default to (APPNOTE appendix D).
const CP437_HIGH =
  "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0";

function decodeCp437(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += b < 0x80 ? String.fromCharCode(b) : CP437_HIGH[b - 0x80];
  return s;
}

/** Decode bytes in a legacy code page; CP437 works even where TextDecoder lacks it. */
export function decodeLegacy(bytes: Uint8Array, encoding: string): string {
  if (encoding === "ibm437" || encoding === "cp437") return decodeCp437(bytes);
  try {
    return new TextDecoder(encoding).decode(bytes);
  } catch {
    return decodeCp437(bytes);
  }
}

export function isValidUtf8(bytes: Uint8Array): boolean {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

const inR = (v: number, lo: number, hi: number): boolean => v >= lo && v <= hi;
const isAsciiAlnum = (b: number | undefined): boolean =>
  b !== undefined && (inR(b, 0x30, 0x39) || inR(b, 0x41, 0x5a) || inR(b, 0x61, 0x7a));

// Plausibility of one string in a code page, from its byte structure: common letters score
// up, rare or symbol areas score down. Returns null when the bytes cannot be that code page.
function legacyScore(b: Uint8Array, enc: string): number | null {
  let score = 0;
  if (enc === "ibm437" || enc === "ibm866" || enc === "windows-1252") {
    for (let i = 0; i < b.length; i++) {
      const c = b[i]!;
      if (c < 0x80) continue;
      if (enc === "ibm437") score += c <= 0xa5 ? 0.5 : -0.5;
      else if (enc === "windows-1252") score += c >= 0xc0 ? 0.4 : -0.5;
      // Cyrillic letters sit among other letters, not glued to ASCII ones as a CJK trail is.
      else if (inR(c, 0x80, 0xaf) || inR(c, 0xe0, 0xf1)) score += isAsciiAlnum(b[i - 1]) || isAsciiAlnum(b[i + 1]) ? -1 : 1;
      else score -= 1;
    }
    return score;
  }
  try {
    new TextDecoder(enc, { fatal: true }).decode(b);
  } catch {
    return null;
  }
  for (let i = 0; i < b.length; i++) {
    const c = b[i]!;
    if (c < 0x80) continue;
    if (enc === "shift_jis" && inR(c, 0xa1, 0xdf)) {
      score -= 0.2; // half-width katakana: one byte
      continue;
    }
    const t = b[++i] ?? 0;
    const pair = (c << 8) | t;
    let per = 0; // points per byte of this two-byte character
    if (enc === "shift_jis") {
      if (inR(pair, 0x829f, 0x82f1) || inR(pair, 0x8340, 0x8396)) per = 1; // kana
      else if (inR(pair, 0x889f, 0x9872)) per = 1; // JIS level 1 kanji
      else if (inR(c, 0x98, 0x9f) || inR(c, 0xe0, 0xea)) per = 0.5; // level 2 kanji
      else if (c === 0x81) per = 0.25; // punctuation
    } else if (enc === "gbk") {
      if (inR(c, 0xb0, 0xf7) && inR(t, 0xa1, 0xfe)) per = 1; // GB2312 hanzi
      else if (inR(c, 0xa1, 0xa9) && inR(t, 0xa1, 0xfe)) per = 0.25; // GB2312 symbols
      else per = -0.25; // GBK extension: rare characters
    } else if (enc === "big5") {
      if (inR(pair, 0xa440, 0xc67e)) per = 1; // common hanzi
      else if (inR(pair, 0xc940, 0xf9d5)) per = 0.5; // less common hanzi
      else if (inR(c, 0xa1, 0xa3)) per = 0.25;
      else per = -0.25;
    } else if (enc === "euc-kr") {
      if (inR(c, 0xb0, 0xc8) && inR(t, 0xa1, 0xfe)) per = 1; // hangul syllables
      else if (inR(c, 0xca, 0xfd) && inR(t, 0xa1, 0xfe)) per = 0.25; // hanja
      else per = -0.25; // UHC extension
    }
    score += per * 2;
  }
  return score;
}

/**
 * Guess the one code page a set of non-UTF-8 byte strings were written in, judged over all
 * of them together. Ties go to the earlier candidate; CP437 when nothing fits.
 */
export function guessLegacyEncoding(strings: Uint8Array[]): string {
  const order = ["shift_jis", "gbk", "euc-kr", "big5", "ibm866", "windows-1252", "ibm437"];
  let best = "ibm437";
  let bestScore = 0;
  for (const enc of order) {
    let total = 0;
    let ok = true;
    for (const s of strings) {
      const sc = legacyScore(s, enc);
      if (sc === null) {
        ok = false;
        break;
      }
      total += sc;
    }
    if (ok && total > bestScore) {
      best = enc;
      bestScore = total;
    }
  }
  return best;
}
