// Word 97-2003 documents with a password (MS-OFFCRYPTO RC4 and RC4 CryptoAPI): the streams are
// decrypted in place for the editor, and encrypted again with RC4 CryptoAPI on save.
import { createMD5, createSHA1, type IHasher } from "hash-wasm";
import { readCfb, writeCfb } from "./cfb";
import { LockError, type Unlocked } from "./types";

const BLOCK = 512;
const FIB_BASE = 68; // the FibBase stays readable

const le32 = (b: Uint8Array, o: number): number => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;
const put32 = (b: Uint8Array, o: number, v: number): void => {
  for (let i = 0; i < 4; i++) b[o + i] = (v >>> (8 * i)) & 255;
};
const u32 = (v: number): Uint8Array => {
  const b = new Uint8Array(4);
  put32(b, 0, v);
  return b;
};
const cat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};
const utf16 = (s: string): Uint8Array => {
  const out = new Uint8Array(s.length * 2);
  for (let i = 0; i < s.length; i++) {
    out[i * 2] = s.charCodeAt(i) & 255;
    out[i * 2 + 1] = s.charCodeAt(i) >> 8;
  }
  return out;
};
const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
const digest = (h: IHasher, data: Uint8Array): Uint8Array => h.init().update(data).digest("binary");

/** An RC4 keystream XORed into data in place. */
function rc4(key: Uint8Array, data: Uint8Array, from = 0, to = data.length): void {
  const s = new Uint8Array(256);
  for (let i = 0; i < 256; i++) s[i] = i;
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i]! + key[i % key.length]!) & 255;
    [s[i], s[j]] = [s[j]!, s[i]!];
  }
  for (let n = from, i = 0, j = 0; n < to; n++) {
    i = (i + 1) & 255;
    j = (j + s[i]!) & 255;
    [s[i], s[j]] = [s[j]!, s[i]!];
    data[n] = data[n]! ^ s[(s[i]! + s[j]!) & 255]!;
  }
}

type BlockKey = (block: number) => Uint8Array;

/** Encrypts or decrypts a stream (RC4 is symmetric), leaving its first `keep` bytes as they are. */
function crypt(data: Uint8Array, key: BlockKey, keep: number): Uint8Array {
  const out = data.slice();
  for (let b = 0; b * BLOCK < out.length; b++) rc4(key(b), out, b * BLOCK, Math.min(out.length, (b + 1) * BLOCK));
  out.set(data.subarray(0, Math.min(keep, data.length)));
  return out;
}

/** Checks the password against the EncryptionHeader at the start of the table stream. */
async function keyFor(header: Uint8Array, password: string): Promise<BlockKey> {
  const pw = utf16(password.slice(0, 255));
  const major = header[0]! | (header[1]! << 8), minor = header[2]! | (header[3]! << 8);
  if (major === 1 && minor === 1) {
    const md5 = await createMD5();
    const salt = header.subarray(4, 20), verifier = header.slice(20, 36), hash = header.slice(36, 52);
    const h0 = digest(md5, pw).subarray(0, 5);
    const h1 = digest(md5, cat(...Array.from({ length: 16 }, () => cat(h0, salt)))).slice(0, 5);
    const key: BlockKey = (b) => digest(md5, cat(h1, u32(b)));
    rc4(key(0), verifier);
    rc4Continue(key(0), verifier.length, hash);
    if (!same(digest(md5, verifier), hash)) throw new LockError("wrong");
    return key;
  }
  if (minor === 2 && major >= 2 && major <= 4) {
    const sha1 = await createSHA1();
    const hdrSize = le32(header, 8);
    const keyBits = le32(header, 12 + 16) || 40;
    let o = 12 + hdrSize;
    const saltSize = le32(header, o);
    const salt = header.subarray(o + 4, o + 4 + saltSize);
    o += 4 + saltSize;
    const verifier = header.slice(o, o + 16), hash = header.slice(o + 20, o + 40);
    const h0 = digest(sha1, cat(salt, pw));
    const bytes = keyBits === 40 ? 5 : keyBits / 8;
    const key: BlockKey = (b) => {
      const k = digest(sha1, cat(h0, u32(b))).subarray(0, bytes);
      if (bytes !== 5) return k.slice();
      const padded = new Uint8Array(16); // a 40-bit key is used as 128 bits, zero-filled
      padded.set(k);
      return padded;
    };
    rc4(key(0), verifier);
    rc4Continue(key(0), verifier.length, hash);
    if (!same(digest(sha1, verifier), hash)) throw new LockError("wrong");
    return key;
  }
  throw new LockError("unsupported");
}

/** RC4 over `data` as if it followed `skip` bytes already enciphered with the same key. */
function rc4Continue(key: Uint8Array, skip: number, data: Uint8Array): void {
  const both = new Uint8Array(skip + data.length);
  both.set(data, skip);
  rc4(key, both);
  data.set(both.subarray(skip));
}

/** Where the table stream is, and the FIB's (fc, lcb) pairs that point into it. */
function tableName(wd: Uint8Array): string {
  return wd[11]! & 0x02 ? "1Table" : "0Table";
}
function fcLcbPairs(wd: Uint8Array): number[] {
  const csw = wd[32]! | (wd[33]! << 8);
  let o = 34 + csw * 2;
  const cslw = wd[o]! | (wd[o + 1]! << 8);
  o += 2 + cslw * 4;
  const count = wd[o]! | (wd[o + 1]! << 8);
  o += 2;
  return Array.from({ length: count }, (_, k) => o + k * 8).filter((at) => at + 8 <= wd.length);
}

export function isEncryptedWord97(wd: Uint8Array | undefined): boolean {
  return !!wd && wd.length > FIB_BASE && wd[0] === 0xec && wd[1] === 0xa5 && !!(wd[11]! & 0x01);
}
/** fObfuscated: the old XOR scheme, which this module does not read. */
export const isObfuscatedWord97 = (wd: Uint8Array): boolean => !!(wd[11]! & 0x80);

export async function unlockWord97(files: Map<string, Uint8Array>, password: string): Promise<Unlocked> {
  const wd = files.get("WordDocument")!;
  const name = tableName(wd);
  const table = files.get(name);
  const lKey = le32(wd, 14);
  if (!table || lKey < 4 || lKey > table.length) throw new LockError("unsupported");
  const key = await keyFor(table.subarray(0, lKey), password);
  const plain = new Map(files);
  const doc = crypt(wd, key, FIB_BASE);
  doc[11] = doc[11]! & ~0x01;
  plain.set("WordDocument", doc);
  plain.set(name, crypt(table, key, lKey)); // the header stays: the FIB's offsets count it
  const data = files.get("Data");
  if (data) plain.set("Data", crypt(data, key, 0));
  return { bytes: writeCfb(plain), relock: (bytes) => lockWord97(bytes, password) };
}

/** Locks a plain .doc with the password: RC4 CryptoAPI, 128-bit key. */
export async function lockWord97(bytes: Uint8Array, password: string): Promise<Uint8Array> {
  const files = readCfb(bytes);
  const wd = files.get("WordDocument")!.slice();
  const name = tableName(wd);
  const table = files.get(name) ?? new Uint8Array(0);
  const sha1 = await createSHA1();
  const salt = crypto.getRandomValues(new Uint8Array(16)), verifier = crypto.getRandomValues(new Uint8Array(16));
  const h0 = digest(sha1, cat(salt, utf16(password.slice(0, 255))));
  const key: BlockKey = (b) => digest(sha1, cat(h0, u32(b))).slice(0, 16);
  const encVerifier = verifier.slice(), encHash = digest(sha1, verifier);
  rc4(key(0), encVerifier);
  rc4Continue(key(0), 16, encHash);
  const csp = utf16("Microsoft Enhanced Cryptographic Provider v1.0\0");
  const hdr = cat(u32(0x04), u32(0), u32(0x6801), u32(0x8004), u32(128), u32(1), u32(0), u32(0), csp);
  const header = cat(new Uint8Array([4, 0, 2, 0]), u32(0x04), u32(hdr.length), hdr, u32(16), salt, encVerifier, u32(20), encHash);
  // The header goes first in the table stream, so everything the FIB points to there moves.
  for (const at of fcLcbPairs(wd)) if (le32(wd, at + 4) > 0) put32(wd, at, le32(wd, at) + header.length);
  wd[11] = wd[11]! | 0x01;
  put32(wd, 14, header.length);
  const out = new Map(files);
  out.set("WordDocument", crypt(wd, key, FIB_BASE));
  out.set(name, crypt(cat(header, table), key, header.length));
  const data = files.get("Data");
  if (data) out.set("Data", crypt(data, key, 0));
  return writeCfb(out);
}
