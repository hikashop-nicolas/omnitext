// Compound files (MS-CFB), the container of encrypted Office documents: read every stream by
// its path ("Storage/Stream"), and write a set of streams back as a version 3 file.

const SIG = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const FREE = 0xffffffff;
const END = 0xfffffffe;
const FATSECT = 0xfffffffd;
const DIFSECT = 0xfffffffc;
const NONE = 0xffffffff;

export function isCfb(b: Uint8Array): boolean {
  return b.length >= 512 && SIG.every((x, i) => b[i] === x);
}

/** Every stream of the file, by its path from the root ("EncryptionInfo", "\u0006DataSpaces/Version"). */
export function readCfb(bytes: Uint8Array): Map<string, Uint8Array> {
  if (!isCfb(bytes)) throw new Error("cfb: not a compound file");
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const shift = v.getUint16(30, true);
  const size = 1 << shift;
  const miniShift = v.getUint16(32, true);
  const nFat = v.getUint32(44, true);
  const firstDir = v.getUint32(48, true);
  const cutoff = v.getUint32(56, true);
  const firstMiniFat = v.getUint32(60, true);
  let difatSec = v.getUint32(68, true);
  const sector = (n: number) => bytes.subarray((n + 1) * size, (n + 2) * size);
  const u32 = (b: Uint8Array, i: number) => (b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16) | (b[i + 3]! << 24)) >>> 0;

  const fatSectors: number[] = [];
  for (let i = 0; i < 109 && fatSectors.length < nFat; i++) fatSectors.push(v.getUint32(76 + i * 4, true));
  for (let guard = 0; difatSec !== END && difatSec !== FREE && fatSectors.length < nFat && guard < 1e5; guard++) {
    const s = sector(difatSec);
    for (let i = 0; i < size / 4 - 1 && fatSectors.length < nFat; i++) fatSectors.push(u32(s, i * 4));
    difatSec = u32(s, size - 4);
  }
  const fat: number[] = [];
  for (const f of fatSectors) {
    const s = sector(f);
    for (let i = 0; i < size; i += 4) fat.push(u32(s, i));
  }
  const chain = (start: number, table: number[]): number[] => {
    const out: number[] = [];
    for (let n = start; n !== END && n < table.length && out.length <= table.length; n = table[n]!) out.push(n);
    return out;
  };
  const readChain = (start: number): Uint8Array => {
    const secs = chain(start, fat);
    const out = new Uint8Array(secs.length * size);
    secs.forEach((n, i) => out.set(sector(n), i * size));
    return out;
  };

  const dir = readChain(firstDir);
  interface Entry { name: string; type: number; left: number; right: number; child: number; start: number; size: number }
  const entries: Entry[] = [];
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const len = dir[o + 64]! | (dir[o + 65]! << 8);
    let name = "";
    for (let i = 0; i + 2 < len; i += 2) name += String.fromCharCode(dir[o + i]! | (dir[o + i + 1]! << 8));
    entries.push({ name, type: dir[o + 66]!, left: u32(dir, o + 68), right: u32(dir, o + 72), child: u32(dir, o + 76), start: u32(dir, o + 116), size: u32(dir, o + 120) });
  }
  const root = entries[0];
  if (!root || root.type !== 5) throw new Error("cfb: no root entry");
  const miniStream = readChain(root.start);
  const miniFat: number[] = [];
  if (firstMiniFat !== END && firstMiniFat !== FREE) {
    const m = readChain(firstMiniFat);
    for (let i = 0; i < m.length; i += 4) miniFat.push(u32(m, i));
  }
  const miniSize = 1 << miniShift;
  const read = (e: Entry): Uint8Array => {
    if (e.size < cutoff) {
      const secs = chain(e.start, miniFat);
      const out = new Uint8Array(secs.length * miniSize);
      secs.forEach((n, i) => out.set(miniStream.subarray(n * miniSize, (n + 1) * miniSize), i * miniSize));
      return out.slice(0, e.size);
    }
    return readChain(e.start).slice(0, e.size);
  };

  const files = new Map<string, Uint8Array>();
  const seen = new Set<number>();
  const walk = (i: number, prefix: string): void => {
    if (i === NONE || i >= entries.length || seen.has(i)) return;
    seen.add(i);
    const e = entries[i]!;
    walk(e.left, prefix);
    walk(e.right, prefix);
    if (e.type === 2) files.set(prefix + e.name, read(e));
    else if (e.type === 1) walk(e.child, `${prefix}${e.name}/`);
  };
  walk(root.child, "");
  return files;
}

interface Node { name: string; type: 1 | 2 | 5; data?: Uint8Array; kids: Node[]; id: number; start: number; left: number; right: number; child: number }

/** The order CFB keeps siblings in: shorter names first, then by upper case. */
const cmp = (a: string, b: string): number => a.length - b.length || (a.toUpperCase() < b.toUpperCase() ? -1 : a.toUpperCase() > b.toUpperCase() ? 1 : 0);

/** A version 3 compound file holding these streams; storages come from the paths. */
export function writeCfb(files: Map<string, Uint8Array>): Uint8Array {
  const root: Node = { name: "Root Entry", type: 5, kids: [], id: 0, start: END, left: NONE, right: NONE, child: NONE };
  for (const [path, data] of files) {
    const parts = path.split("/");
    let at = root;
    parts.forEach((p, i) => {
      const last = i === parts.length - 1;
      let n = at.kids.find((k) => k.name === p);
      if (!n) {
        n = { name: p, type: last ? 2 : 1, kids: [], id: 0, start: END, left: NONE, right: NONE, child: NONE, ...(last ? { data } : {}) };
        at.kids.push(n);
      }
      at = n;
    });
  }
  const all: Node[] = [];
  const number = (n: Node): void => {
    n.id = all.length;
    all.push(n);
    n.kids.sort((a, b) => cmp(a.name, b.name));
    n.kids.forEach(number);
  };
  number(root);
  // Siblings as a balanced binary tree, all black.
  const tree = (kids: Node[]): number => {
    if (!kids.length) return NONE;
    const mid = kids.length >> 1;
    const n = kids[mid]!;
    n.left = tree(kids.slice(0, mid));
    n.right = tree(kids.slice(mid + 1));
    return n.id;
  };
  for (const n of all) n.child = tree(n.kids);

  const S = 512;
  const sectorsOf = (len: number) => Math.ceil(len / S);
  const small = all.filter((n) => n.type === 2 && n.data!.length < 4096);
  const big = all.filter((n) => n.type === 2 && n.data!.length >= 4096);
  let miniLen = 0;
  const miniFat: number[] = [];
  for (const n of small) {
    const k = Math.ceil(n.data!.length / 64);
    if (!k) continue;
    n.start = miniLen / 64;
    for (let i = 0; i < k; i++) miniFat.push(i === k - 1 ? END : n.start + i + 1);
    miniLen += k * 64;
  }
  const dirSecs = sectorsOf(all.length * 128);
  const miniFatSecs = sectorsOf(miniFat.length * 4);
  const miniSecs = sectorsOf(miniLen);
  const bigSecs = big.reduce((t, n) => t + sectorsOf(n.data!.length), 0);
  const content = dirSecs + miniFatSecs + miniSecs + bigSecs;
  let nFat = 1;
  let nDifat = 0;
  for (;;) {
    nDifat = nFat > 109 ? Math.ceil((nFat - 109) / 127) : 0;
    if (nFat * 128 >= content + nFat + nDifat) break;
    nFat++;
  }
  const total = nFat + nDifat + content;
  const fat = new Array<number>(nFat * 128).fill(FREE);
  let next = 0;
  const fatAt: number[] = [];
  for (let i = 0; i < nFat; i++) { fatAt.push(next); fat[next++] = FATSECT; }
  const difatAt: number[] = [];
  for (let i = 0; i < nDifat; i++) { difatAt.push(next); fat[next++] = DIFSECT; }
  const run = (count: number): number => {
    if (!count) return END;
    const start = next;
    for (let i = 0; i < count; i++) fat[next + i] = i === count - 1 ? END : next + i + 1;
    next += count;
    return start;
  };
  const dirStart = run(dirSecs);
  const miniFatStart = run(miniFatSecs);
  root.start = run(miniSecs);
  for (const n of big) n.start = run(sectorsOf(n.data!.length));

  const out = new Uint8Array((total + 1) * S);
  const v = new DataView(out.buffer);
  out.set(SIG, 0);
  v.setUint16(24, 0x3e, true);
  v.setUint16(26, 3, true);
  v.setUint16(28, 0xfffe, true);
  v.setUint16(30, 9, true);
  v.setUint16(32, 6, true);
  v.setUint32(44, nFat, true);
  v.setUint32(48, dirStart, true);
  v.setUint32(56, 4096, true);
  v.setUint32(60, miniFatSecs ? miniFatStart : END, true);
  v.setUint32(64, miniFatSecs, true);
  v.setUint32(68, nDifat ? difatAt[0]! : END, true);
  v.setUint32(72, nDifat, true);
  for (let i = 0; i < 109; i++) v.setUint32(76 + i * 4, i < nFat ? fatAt[i]! : FREE, true);
  const off = (sec: number) => (sec + 1) * S;
  difatAt.forEach((sec, d) => {
    for (let i = 0; i < 127; i++) {
      const k = 109 + d * 127 + i;
      v.setUint32(off(sec) + i * 4, k < nFat ? fatAt[k]! : FREE, true);
    }
    v.setUint32(off(sec) + 508, d + 1 < nDifat ? difatAt[d + 1]! : END, true);
  });
  fatAt.forEach((sec, i) => {
    for (let k = 0; k < 128; k++) v.setUint32(off(sec) + k * 4, fat[i * 128 + k]!, true);
  });
  all.forEach((n, i) => {
    const o = off(dirStart) + i * 128;
    for (let c = 0; c < n.name.length && c < 31; c++) v.setUint16(o + c * 2, n.name.charCodeAt(c), true);
    v.setUint16(o + 64, (Math.min(n.name.length, 31) + 1) * 2, true);
    out[o + 66] = n.type;
    out[o + 67] = 1;
    v.setUint32(o + 68, n.left, true);
    v.setUint32(o + 72, n.right, true);
    v.setUint32(o + 76, n.child, true);
    const len = n.type === 5 ? miniLen : n.type === 2 ? n.data!.length : 0;
    v.setUint32(o + 116, n.type === 1 || !len ? (n.type === 1 ? 0 : END) : n.start, true);
    v.setUint32(o + 120, len, true);
  });
  for (let i = all.length; i < dirSecs * 4; i++) {
    const o = off(dirStart) + i * 128;
    v.setUint32(o + 68, NONE, true);
    v.setUint32(o + 72, NONE, true);
    v.setUint32(o + 76, NONE, true);
  }
  for (let i = 0; i < miniFatSecs * 128; i++) v.setUint32(off(miniFatStart) + i * 4, i < miniFat.length ? miniFat[i]! : FREE, true);
  for (const n of small) if (n.data!.length) out.set(n.data!, off(root.start) + n.start * 64);
  for (const n of big) out.set(n.data!, off(n.start));
  return out;
}
