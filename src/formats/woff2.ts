// WOFF2 back to a plain TrueType/OpenType font, for opentype.js: the tables are Brotli-compressed
// and glyf/loca (and maybe hmtx) are transformed. Follows the W3C WOFF2 specification.

const KNOWN_TAGS = [
  "cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf", "loca", "prep",
  "CFF ", "VORG", "EBDT", "EBLC", "gasp", "hdmx", "kern", "LTSH", "PCLT", "VDMX", "vhea", "vmtx", "BASE",
  "GDEF", "GPOS", "GSUB", "EBSC", "JSTF", "MATH", "CBDT", "CBLC", "COLR", "CPAL", "SVG ", "sbix", "acnt",
  "avar", "bdat", "bloc", "bsln", "cvar", "fdsc", "feat", "fmtx", "fvar", "gvar", "hsty", "just", "lcar",
  "mort", "morx", "opbd", "prop", "trak", "Zapf", "Silf", "Glat", "Gloc", "Feat", "Sill",
];
const MAX_OUTPUT = 64 * 1024 * 1024;

export const isWoff2 = (b: Uint8Array) => b.length >= 4 && b[0] === 0x77 && b[1] === 0x4f && b[2] === 0x46 && b[3] === 0x32;

class Reader {
  pos = 0;
  readonly b: Uint8Array;
  private v: DataView;
  constructor(b: Uint8Array) {
    this.b = b;
    this.v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  }
  u8() { return this.v.getUint8(this.pos++); }
  u16() { const x = this.v.getUint16(this.pos); this.pos += 2; return x; }
  i16() { const x = this.v.getInt16(this.pos); this.pos += 2; return x; }
  u32() { const x = this.v.getUint32(this.pos); this.pos += 4; return x; }
  bytes(n: number) {
    if (this.pos + n > this.b.length) throw new RangeError("truncated WOFF2 data");
    const x = this.b.subarray(this.pos, this.pos + n);
    this.pos += n;
    return x;
  }
  base128() {
    let x = 0;
    for (let i = 0; i < 5; i++) {
      const c = this.u8();
      if (i === 0 && c === 0x80) throw new Error("bad UIntBase128");
      if (x & 0xfe000000) throw new Error("UIntBase128 overflow");
      x = (x << 7) | (c & 0x7f);
      if (!(c & 0x80)) return x >>> 0;
    }
    throw new Error("UIntBase128 too long");
  }
  u255() {
    const c = this.u8();
    if (c === 253) return this.u16();
    if (c === 255) return this.u8() + 253;
    if (c === 254) return this.u8() + 506;
    return c;
  }
}

class Writer {
  private buf = new Uint8Array(1024);
  private v = new DataView(this.buf.buffer);
  pos = 0;
  private room(n: number) {
    if (this.pos + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.pos + n) size *= 2;
    if (size > MAX_OUTPUT * 2) throw new Error("font too large");
    const next = new Uint8Array(size);
    next.set(this.buf);
    this.buf = next;
    this.v = new DataView(next.buffer);
  }
  u8(x: number) { this.room(1); this.v.setUint8(this.pos++, x); }
  u16(x: number) { this.room(2); this.v.setUint16(this.pos, x & 0xffff); this.pos += 2; }
  u32(x: number) { this.room(4); this.v.setUint32(this.pos, x >>> 0); this.pos += 4; }
  bytes(b: Uint8Array) { this.room(b.length); this.buf.set(b, this.pos); this.pos += b.length; }
  pad4() { while (this.pos % 4) this.u8(0); }
  done() { return this.buf.slice(0, this.pos); }
}

interface Entry { tag: string; flags: number; origLength: number; length: number; data?: Uint8Array }

/** The font in a .woff2 file as the TrueType or CFF font it compresses. */
export async function woff2ToSfnt(input: Uint8Array): Promise<ArrayBuffer> {
  const r = new Reader(input);
  if (!isWoff2(input)) throw new Error("not a WOFF2 font");
  r.pos = 4;
  const flavor = r.u32();
  if (flavor === 0x74746366) throw new Error("WOFF2 font collections are not supported");
  r.u32(); // length
  const numTables = r.u16();
  r.u16();
  r.u32(); // totalSfntSize
  const compressedSize = r.u32();
  r.pos = 48;

  const tables: Entry[] = [];
  let total = 0;
  for (let i = 0; i < numTables; i++) {
    const flags = r.u8();
    const known = flags & 0x3f;
    const tag = known === 63 ? String.fromCharCode(...r.bytes(4)) : KNOWN_TAGS[known];
    if (!tag) throw new Error("bad WOFF2 table tag");
    const version = flags >> 6;
    const origLength = r.base128();
    // glyf and loca are transformed unless version 3; the others only when not 0
    const transformed = tag === "glyf" || tag === "loca" ? version !== 3 : version !== 0;
    const length = transformed ? r.base128() : origLength;
    total += length;
    if (total > MAX_OUTPUT) throw new Error("font too large");
    tables.push({ tag, flags: transformed ? 1 : 0, origLength, length });
  }

  const { default: decompress } = await import("brotli/decompress");
  const data: Uint8Array = decompress(r.bytes(compressedSize), total);
  if (data.length < total) throw new Error("truncated WOFF2 data");
  let at = 0;
  for (const t of tables) {
    t.data = data.subarray(at, at + t.length);
    at += t.length;
  }

  const byTag = new Map(tables.map((t) => [t.tag, t]));
  const glyf = byTag.get("glyf"), loca = byTag.get("loca"), head = byTag.get("head");
  let xMins: Int16Array | null = null;
  if (glyf?.flags && loca && head) {
    const out = rebuildGlyf(glyf.data!);
    glyf.data = out.glyf;
    loca.data = out.loca;
    xMins = out.xMins;
    // loca is written in its long format
    const h = head.data!.slice();
    new DataView(h.buffer).setInt16(50, 1);
    head.data = h;
  }
  const hmtx = byTag.get("hmtx");
  if (hmtx?.flags) hmtx.data = rebuildHmtx(hmtx.data!, byTag, xMins);

  return assemble(flavor, tables);
}

// The glyph data of the transformed glyf table, with its loca and each glyph's xMin
function rebuildGlyf(src: Uint8Array): { glyf: Uint8Array; loca: Uint8Array; xMins: Int16Array } {
  const h = new Reader(src);
  h.u16();
  const options = h.u16();
  const numGlyphs = h.u16();
  h.u16(); // indexFormat
  const sizes = Array.from({ length: 7 }, () => h.u32());
  const streams = sizes.map((n) => new Reader(h.bytes(n)));
  const [nContourS, nPointsS, flagS, glyphS, compositeS, bboxS, instrS] = streams;
  void options;
  const bitmap = bboxS.bytes(((numGlyphs + 31) >> 5) << 2);
  const hasBox = (i: number) => (bitmap[i >> 3] & (0x80 >> (i & 7))) !== 0;

  const out = new Writer();
  const offsets = new Uint32Array(numGlyphs + 1);
  const xMins = new Int16Array(numGlyphs);
  for (let i = 0; i < numGlyphs; i++) {
    offsets[i] = out.pos;
    const contours = nContourS.i16();
    if (contours === 0) continue;
    if (contours > 0) {
      const ends: number[] = [];
      let points = 0;
      for (let c = 0; c < contours; c++) {
        points += nPointsS.u255();
        ends.push(points - 1);
      }
      const xs = new Int32Array(points), ys = new Int32Array(points), on = new Uint8Array(points);
      let x = 0, y = 0;
      for (let p = 0; p < points; p++) {
        const flag = flagS.u8();
        on[p] = flag & 0x80 ? 0 : 1;
        const [dx, dy] = triplet(flag & 0x7f, glyphS);
        x += dx;
        y += dy;
        xs[p] = x;
        ys[p] = y;
      }
      const instrLen = glyphS.u255();
      const instr = instrS.bytes(instrLen);
      let box: number[];
      if (hasBox(i)) box = [bboxS.i16(), bboxS.i16(), bboxS.i16(), bboxS.i16()];
      else {
        box = [Infinity, Infinity, -Infinity, -Infinity];
        for (let p = 0; p < points; p++) {
          box[0] = Math.min(box[0], xs[p]); box[1] = Math.min(box[1], ys[p]);
          box[2] = Math.max(box[2], xs[p]); box[3] = Math.max(box[3], ys[p]);
        }
      }
      xMins[i] = box[0];
      out.u16(contours);
      for (const v of box) out.u16(v);
      for (const e of ends) out.u16(e);
      out.u16(instrLen);
      out.bytes(instr);
      // every coordinate as a 16-bit delta: bigger than the original, read the same
      for (let p = 0; p < points; p++) out.u8(on[p]);
      for (let p = 0; p < points; p++) out.u16(xs[p] - (p ? xs[p - 1] : 0));
      for (let p = 0; p < points; p++) out.u16(ys[p] - (p ? ys[p - 1] : 0));
    } else {
      // composite: its component records as they are, then its instructions if it has some
      const start = compositeS.pos;
      let flags: number, instructions = false;
      do {
        flags = compositeS.u16();
        compositeS.u16(); // glyph index
        compositeS.pos += flags & 0x0001 ? 4 : 2;
        if (flags & 0x0008) compositeS.pos += 2;
        else if (flags & 0x0040) compositeS.pos += 4;
        else if (flags & 0x0080) compositeS.pos += 8;
        if (flags & 0x0100) instructions = true;
      } while (flags & 0x0020);
      const records = compositeS.b.subarray(start, compositeS.pos);
      if (!hasBox(i)) throw new Error("composite glyph without a bounding box");
      const box = [bboxS.i16(), bboxS.i16(), bboxS.i16(), bboxS.i16()];
      xMins[i] = box[0];
      out.u16(-1);
      for (const v of box) out.u16(v);
      out.bytes(records);
      if (instructions) {
        const n = glyphS.u255();
        out.u16(n);
        out.bytes(instrS.bytes(n));
      }
    }
    out.pad4();
  }
  offsets[numGlyphs] = out.pos;
  const loca = new Writer();
  for (const o of offsets) loca.u32(o);
  return { glyf: out.done(), loca: loca.done(), xMins };
}

// One point's x and y deltas from its flag and the bytes that follow in the glyph stream
function triplet(flag: number, s: Reader): [number, number] {
  const sign = (f: number, v: number) => (f & 1 ? v : -v);
  if (flag < 10) return [0, sign(flag, ((flag & 14) << 7) + s.u8())];
  if (flag < 20) return [sign(flag, (((flag - 10) & 14) << 7) + s.u8()), 0];
  if (flag < 84) {
    const b0 = flag - 20, b1 = s.u8();
    return [sign(flag, 1 + (b0 & 0x30) + (b1 >> 4)), sign(flag >> 1, 1 + ((b0 & 0x0c) << 2) + (b1 & 0x0f))];
  }
  if (flag < 120) {
    const b0 = flag - 84, x = s.u8(), y = s.u8();
    return [sign(flag, 1 + (Math.floor(b0 / 12) << 8) + x), sign(flag >> 1, 1 + (((b0 % 12) >> 2) << 8) + y)];
  }
  if (flag < 124) {
    const a = s.u8(), b = s.u8(), c = s.u8();
    return [sign(flag, (a << 4) + (b >> 4)), sign(flag >> 1, ((b & 0x0f) << 8) + c)];
  }
  const a = s.u8(), b = s.u8(), c = s.u8(), d = s.u8();
  return [sign(flag, (a << 8) + b), sign(flag >> 1, (c << 8) + d)];
}

// hmtx with the left side bearings the transform left out, taken from each glyph's xMin
function rebuildHmtx(src: Uint8Array, byTag: Map<string, Entry>, xMins: Int16Array | null): Uint8Array {
  const hhea = byTag.get("hhea")?.data, maxp = byTag.get("maxp")?.data;
  if (!hhea || !maxp || !xMins) throw new Error("hmtx transform without glyf");
  const numH = new DataView(hhea.buffer, hhea.byteOffset).getUint16(34);
  const numGlyphs = new DataView(maxp.buffer, maxp.byteOffset).getUint16(4);
  const r = new Reader(src);
  const flags = r.u8();
  const adv = Array.from({ length: numH }, () => r.u16());
  const lsb = Array.from({ length: numH }, (_, i) => (flags & 1 ? xMins[i] : r.i16()));
  const rest = Array.from({ length: numGlyphs - numH }, (_, i) => (flags & 2 ? xMins[numH + i] : r.i16()));
  const w = new Writer();
  for (let i = 0; i < numH; i++) { w.u16(adv[i]); w.u16(lsb[i]); }
  for (const v of rest) w.u16(v);
  return w.done();
}

// The sfnt: its table directory, sorted by tag, then each table on a 4-byte boundary
function assemble(flavor: number, tables: Entry[]): ArrayBuffer {
  const sorted = [...tables].sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
  const n = sorted.length;
  const pow = 2 ** Math.floor(Math.log2(n));
  const w = new Writer();
  w.u32(flavor);
  w.u16(n);
  w.u16(pow * 16);
  w.u16(Math.log2(pow));
  w.u16(n * 16 - pow * 16);
  let offset = 12 + n * 16;
  for (const t of sorted) {
    const d = t.data!;
    for (let i = 0; i < 4; i++) w.u8(t.tag.charCodeAt(i));
    w.u32(checksum(d));
    w.u32(offset);
    w.u32(d.length);
    offset += (d.length + 3) & ~3;
  }
  for (const t of sorted) {
    w.bytes(t.data!);
    w.pad4();
  }
  const out = w.done();
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}

function checksum(d: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) {
    sum = (sum + (((d[i] << 24) | ((d[i + 1] ?? 0) << 16) | ((d[i + 2] ?? 0) << 8) | (d[i + 3] ?? 0)) >>> 0)) >>> 0;
  }
  return sum;
}
