// Lines of a text file read from the file itself, never held whole: an index of where every
// STEP-th line starts, then reads of just the lines asked for. Memory stays small at any size.

export const STEP = 1024;
const SCAN = 4 * 1024 * 1024;

export type LineEncoding = "utf-8" | "utf-16le" | "utf-16be";

export interface LineIndex {
  readonly encoding: LineEncoding;
  /** Bytes of byte order mark before the first line. */
  readonly bom: number;
  /** starts[k]: byte offset where line k * STEP begins. */
  readonly starts: number[];
  /** Lines found so far (all of them once done). */
  lines: number;
  /** Bytes scanned so far. */
  scanned: number;
  done: boolean;
}

/** The encoding from the byte order mark; UTF-8 without one. */
export function lineEncoding(head: Uint8Array): { encoding: LineEncoding; bom: number } {
  if (head[0] === 0xff && head[1] === 0xfe) return { encoding: "utf-16le", bom: 2 };
  if (head[0] === 0xfe && head[1] === 0xff) return { encoding: "utf-16be", bom: 2 };
  if (head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf) return { encoding: "utf-8", bom: 3 };
  return { encoding: "utf-8", bom: 0 };
}

const readBytes = async (blob: Blob, from: number, to: number): Promise<Uint8Array> => new Uint8Array(await blob.slice(from, to).arrayBuffer());

/** Byte offsets of the line breaks in `bytes`, which starts at file offset `at`. */
function* breaks(bytes: Uint8Array, at: number, idx: Pick<LineIndex, "encoding" | "bom">): Generator<number> {
  for (let i = bytes.indexOf(0x0a); i !== -1; i = bytes.indexOf(0x0a, i + 1)) {
    const abs = at + i;
    if (idx.encoding === "utf-8") yield abs + 1;
    // UTF-16: the 0x0A byte of a whole code unit, its other byte 0.
    else if (idx.encoding === "utf-16le") {
      if ((abs - idx.bom) % 2 === 0 && bytes[i + 1] === 0) yield abs + 2;
    } else if ((abs - idx.bom) % 2 === 1 && bytes[i - 1] === 0) yield abs + 1;
  }
}

/**
 * Scans the file for line breaks, a slice at a time. `progress` runs after each slice with the
 * index so far (usable already); returning false stops the scan and gives null.
 */
export async function indexLines(blob: Blob, progress: (index: LineIndex) => Promise<boolean>): Promise<LineIndex | null> {
  const { encoding, bom } = lineEncoding(await readBytes(blob, 0, 3));
  const index: LineIndex = { encoding, bom, starts: [bom], lines: 1, scanned: bom, done: false };
  for (let at = bom; at < blob.size; at += SCAN) {
    // Slices keep UTF-16 code units whole: SCAN is even, and so is the offset after a BOM.
    const bytes = await readBytes(blob, at, Math.min(at + SCAN, blob.size));
    for (const start of breaks(bytes, at, index)) {
      if (index.lines % STEP === 0) index.starts.push(start);
      index.lines++;
    }
    index.scanned = at + bytes.length;
    if (!(await progress(index))) return null;
  }
  index.done = true;
  await progress(index);
  return index;
}

/** Byte offset where `line` begins (it must be within the index). */
export async function lineOffset(blob: Blob, index: LineIndex, line: number): Promise<number> {
  const k = Math.min(Math.floor(line / STEP), index.starts.length - 1);
  let at = index.starts[k]!;
  let skip = line - k * STEP;
  while (skip > 0 && at < blob.size) {
    const end = Math.min(at + 256 * 1024, blob.size);
    const bytes = await readBytes(blob, at, end);
    let next = end;
    for (const start of breaks(bytes, at, index)) {
      next = start;
      if (--skip === 0) break;
    }
    at = next;
  }
  return at;
}

const decoderFor = (index: LineIndex): TextDecoder => new TextDecoder(index.encoding, { ignoreBOM: true });

/**
 * Lines [from, from + count) as text, CR dropped. A line longer than `maxChars` is cut there,
 * and no more than `maxBytes` are read for one call, so a file of one huge line stays cheap.
 */
export async function readLines(blob: Blob, index: LineIndex, from: number, count: number, maxChars = 4000, maxBytes = 16 * 1024 * 1024): Promise<string[]> {
  const out: string[] = [];
  if (from >= index.lines || count <= 0) return out;
  let at = await lineOffset(blob, index, from);
  const decoder = decoderFor(index);
  let carry = "";
  let read = 0;
  let size = 64 * 1024;
  const push = (line: string): void => {
    const l = line.endsWith("\r") ? line.slice(0, -1) : line;
    out.push(l.length > maxChars ? l.slice(0, maxChars) : l);
  };
  while (out.length < count && at < blob.size && read < maxBytes) {
    const end = Math.min(at + size, blob.size);
    const part = carry + decoder.decode(await readBytes(blob, at, end), { stream: end < blob.size });
    read += end - at;
    at = end;
    const split = part.split("\n");
    carry = split.pop() ?? "";
    for (const l of split) {
      if (out.length < count) push(l);
    }
    // Keep a runaway line bounded while it is read.
    if (carry.length > maxChars * 2) carry = carry.slice(0, maxChars * 2);
    size = Math.min(size * 2, 4 * 1024 * 1024);
  }
  if (out.length < count && (at >= blob.size || read >= maxBytes)) push(carry + (at >= blob.size ? decoder.decode() : ""));
  return out;
}

/**
 * The first line at or after `from` (and before `until`) containing `needle`, case ignored;
 * -1 if none. Reads the file a slice at a time; `keepGoing` false abandons the search (-1).
 */
export async function findLine(blob: Blob, index: LineIndex, needle: string, from: number, until: number, keepGoing: () => Promise<boolean>): Promise<number> {
  if (!needle || from >= until) return -1;
  const want = needle.toLowerCase();
  const decoder = decoderFor(index);
  let at = await lineOffset(blob, index, from);
  let line = from;
  let carry = "";
  const countBreaks = (s: string, end: number): number => {
    let n = 0;
    for (let i = s.indexOf("\n"); i !== -1 && i < end; i = s.indexOf("\n", i + 1)) n++;
    return n;
  };
  while (at < blob.size && line < until) {
    const end = Math.min(at + SCAN, blob.size);
    const text = carry + decoder.decode(await readBytes(blob, at, end), { stream: end < blob.size });
    at = end;
    const hit = text.toLowerCase().indexOf(want);
    if (hit !== -1) {
      const found = line + countBreaks(text, hit);
      return found < until ? found : -1;
    }
    // A match across two slices: keep the tail that could start one.
    const keep = Math.min(text.length, want.length - 1);
    line += countBreaks(text, text.length - keep);
    carry = text.slice(text.length - keep);
    if (!(await keepGoing())) return -1;
  }
  return -1;
}
