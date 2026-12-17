// Password-encrypted Office files (.docx, .xlsx, .pptx), after MS-OFFCRYPTO: the package is
// inside a compound file. Reads Standard (Office 2007, LibreOffice) and Agile encryption,
// and always writes Agile with AES-256 and SHA-512, as Office does today.
import { createSHA1, createSHA256, createSHA384, createSHA512, type IHasher } from "hash-wasm";
import { aesKey, cbcDecrypt, cbcEncrypt, ecbDecrypt } from "./aes";
import { LockError, type Unlocked } from "./types";
import { writeCfb } from "./cfb";

const utf16 = (s: string): Uint8Array => {
  const out = new Uint8Array(s.length * 2);
  for (let i = 0; i < s.length; i++) { out[i * 2] = s.charCodeAt(i) & 255; out[i * 2 + 1] = s.charCodeAt(i) >> 8; }
  return out;
};
const le32 = (n: number): Uint8Array => new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]);
const cat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((t, p) => t + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
const b64 = (b: Uint8Array): string => btoa(String.fromCharCode(...b));
const unb64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
const random = (n: number): Uint8Array => crypto.getRandomValues(new Uint8Array(n));
/** Cut to length, or filled with 0x36 up to it. */
const fit = (b: Uint8Array, n: number): Uint8Array => {
  const out = new Uint8Array(n).fill(0x36);
  out.set(b.subarray(0, n));
  return out;
};

const HASHES: Record<string, () => Promise<IHasher>> = { SHA1: createSHA1, "SHA-1": createSHA1, SHA256: createSHA256, SHA384: createSHA384, SHA512: createSHA512 };
async function hasher(name: string): Promise<(...parts: Uint8Array[]) => Uint8Array> {
  const make = HASHES[name.toUpperCase()];
  if (!make) throw new LockError("unsupported");
  const h = await make();
  return (...parts) => {
    h.init();
    for (const p of parts) h.update(p);
    return h.digest("binary");
  };
}

/** The password hashed spinCount times, as both schemes begin. */
function spin(H: (...p: Uint8Array[]) => Uint8Array, salt: Uint8Array, password: string, count: number): Uint8Array {
  let h = H(salt, utf16(password));
  for (let i = 0; i < count; i++) h = H(le32(i), h);
  return h;
}

export function isEncryptedOoxml(files: Map<string, Uint8Array>): boolean {
  return files.has("EncryptionInfo") && files.has("EncryptedPackage");
}

export async function unlockOoxml(files: Map<string, Uint8Array>, password: string): Promise<Unlocked> {
  const info = files.get("EncryptionInfo")!;
  const pkg = files.get("EncryptedPackage")!;
  const major = info[0]! | (info[1]! << 8);
  const minor = info[2]! | (info[3]! << 8);
  let plain: Uint8Array;
  if (major === 4 && minor === 4) plain = await agileDecrypt(new TextDecoder().decode(info.subarray(8)), pkg, password);
  else if ((major === 3 || major === 4) && minor === 2) plain = await standardDecrypt(info, pkg, password);
  else throw new LockError("unsupported");
  return { bytes: plain, relock: (b) => encryptOoxml(b, password) };
}

async function standardDecrypt(info: Uint8Array, pkg: Uint8Array, password: string): Promise<Uint8Array> {
  const v = new DataView(info.buffer, info.byteOffset, info.byteLength);
  const headerSize = v.getUint32(8, true);
  const alg = v.getUint32(12 + 8, true);
  const keyBits = v.getUint32(12 + 16, true);
  if (alg !== 0x660e && alg !== 0x660f && alg !== 0x6610) throw new LockError("unsupported"); // RC4 and others
  let o = 12 + headerSize;
  const saltSize = v.getUint32(o, true);
  const salt = info.subarray(o + 4, o + 4 + saltSize);
  o += 4 + saltSize;
  const encVerifier = info.subarray(o, o + 16);
  const encHash = info.subarray(o + 20, o + 52);
  const H = await hasher("SHA1");
  const final = H(spin(H, salt, password, 50000), le32(0));
  const x = (fill: number) => {
    const b = new Uint8Array(64).fill(fill);
    for (let i = 0; i < final.length; i++) b[i] = b[i]! ^ final[i]!;
    return H(b);
  };
  const key = await aesKey(cat(x(0x36), x(0x5c)).subarray(0, keyBits / 8));
  const verifier = await ecbDecrypt(key, encVerifier);
  const hash = await ecbDecrypt(key, encHash);
  if (!same(H(verifier), hash.subarray(0, 20))) throw new LockError("wrong");
  const size = Number(new DataView(pkg.buffer, pkg.byteOffset).getBigUint64(0, true));
  const body = pkg.subarray(8, 8 + Math.floor((pkg.length - 8) / 16) * 16);
  return (await ecbDecrypt(key, body)).slice(0, size);
}

const BLOCK = {
  verifierInput: new Uint8Array([0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79]),
  verifierValue: new Uint8Array([0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e]),
  key: new Uint8Array([0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6]),
  hmacKey: new Uint8Array([0x5f, 0xb2, 0xad, 0x01, 0x0c, 0xb9, 0xe1, 0xf6]),
  hmacValue: new Uint8Array([0xa0, 0x67, 0x7f, 0x02, 0xb2, 0x2c, 0x84, 0x33]),
};

const attrs = (xml: string, tag: string): Record<string, string> => {
  const m = new RegExp(`<(?:[\\w-]+:)?${tag}\\b([^>]*)>`).exec(xml);
  if (!m) throw new LockError("unsupported");
  const out: Record<string, string> = {};
  for (const a of m[1]!.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) out[a[1]!] = a[2]!;
  return out;
};

async function agileDecrypt(xml: string, pkg: Uint8Array, password: string): Promise<Uint8Array> {
  const kd = attrs(xml, "keyData");
  const ek = attrs(xml, "encryptedKey");
  if (kd.cipherAlgorithm !== "AES" || ek.cipherAlgorithm !== "AES" || kd.cipherChaining !== "ChainingModeCBC" || ek.cipherChaining !== "ChainingModeCBC") throw new LockError("unsupported");
  const H = await hasher(ek.hashAlgorithm ?? "");
  const salt = unb64(ek.saltValue ?? "");
  const keyBytes = Number(ek.keyBits) / 8;
  const iv = fit(salt, Number(ek.blockSize));
  const base = spin(H, salt, password, Number(ek.spinCount));
  const keyFor = (block: Uint8Array) => aesKey(fit(H(base, block), keyBytes));
  const input = await cbcDecrypt(await keyFor(BLOCK.verifierInput), iv, unb64(ek.encryptedVerifierHashInput ?? ""));
  const value = await cbcDecrypt(await keyFor(BLOCK.verifierValue), iv, unb64(ek.encryptedVerifierHashValue ?? ""));
  const want = H(input.subarray(0, salt.length));
  if (!same(want, value.subarray(0, want.length))) throw new LockError("wrong");
  const secret = (await cbcDecrypt(await keyFor(BLOCK.key), iv, unb64(ek.encryptedKeyValue ?? ""))).subarray(0, keyBytes);
  const dataH = await hasher(kd.hashAlgorithm ?? "");
  const dataSalt = unb64(kd.saltValue ?? "");
  const key = await aesKey(secret);
  const size = Number(new DataView(pkg.buffer, pkg.byteOffset).getBigUint64(0, true));
  const out = new Uint8Array(Math.ceil(size / 16) * 16);
  for (let seg = 0, o = 8; o < pkg.length && seg * 4096 < size; seg++, o += 4096) {
    const chunk = pkg.subarray(o, Math.min(o + 4096, pkg.length));
    const whole = chunk.subarray(0, chunk.length - (chunk.length % 16));
    out.set(await cbcDecrypt(key, fit(dataH(dataSalt, le32(seg)), Number(kd.blockSize)), whole), seg * 4096);
  }
  return out.slice(0, size);
}

/** An Agile encrypted file with this password: fresh salts and keys every time. */
export async function encryptOoxml(plain: Uint8Array, password: string): Promise<Uint8Array> {
  const H = await hasher("SHA512");
  const secret = random(32);
  const dataSalt = random(16);
  const key = await aesKey(secret);
  const body = new Uint8Array(8 + Math.ceil(plain.length / 16) * 16);
  new DataView(body.buffer).setBigUint64(0, BigInt(plain.length), true);
  for (let seg = 0; seg * 4096 < plain.length; seg++) {
    const part = plain.subarray(seg * 4096, (seg + 1) * 4096);
    const padded = new Uint8Array(Math.ceil(part.length / 16) * 16);
    padded.set(part);
    body.set(await cbcEncrypt(key, fit(H(dataSalt, le32(seg)), 16), padded), 8 + seg * 4096);
  }
  const hmacKey = random(64);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", await crypto.subtle.importKey("raw", hmacKey.slice().buffer as ArrayBuffer, { name: "HMAC", hash: "SHA-512" }, false, ["sign"]), body.slice().buffer as ArrayBuffer));
  const encHmacKey = await cbcEncrypt(key, fit(H(dataSalt, BLOCK.hmacKey), 16), hmacKey);
  const encHmacValue = await cbcEncrypt(key, fit(H(dataSalt, BLOCK.hmacValue), 16), mac);

  const salt = random(16);
  const spins = 100000;
  const base = spin(H, salt, password, spins);
  const keyFor = (block: Uint8Array) => aesKey(fit(H(base, block), 32));
  const verifier = random(16);
  const encInput = await cbcEncrypt(await keyFor(BLOCK.verifierInput), salt, verifier);
  const encValue = await cbcEncrypt(await keyFor(BLOCK.verifierValue), salt, H(verifier));
  const encKey = await cbcEncrypt(await keyFor(BLOCK.key), salt, secret);
  const common = `saltSize="16" blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512"`;
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<encryption xmlns="http://schemas.microsoft.com/office/2006/encryption" xmlns:p="http://schemas.microsoft.com/office/2006/keyEncryptor/password" xmlns:c="http://schemas.microsoft.com/office/2006/keyEncryptor/certificate"><keyData ${common} saltValue="${b64(dataSalt)}"/><dataIntegrity encryptedHmacKey="${b64(encHmacKey)}" encryptedHmacValue="${b64(encHmacValue)}"/><keyEncryptors><keyEncryptor uri="http://schemas.microsoft.com/office/2006/keyEncryptor/password"><p:encryptedKey spinCount="${spins}" ${common} saltValue="${b64(salt)}" encryptedVerifierHashInput="${b64(encInput)}" encryptedVerifierHashValue="${b64(encValue)}" encryptedKeyValue="${b64(encKey)}"/></keyEncryptor></keyEncryptors></encryption>`;
  const info = cat(new Uint8Array([4, 0, 4, 0, 0x40, 0, 0, 0]), new TextEncoder().encode(xml));
  return writeCfb(new Map([["EncryptionInfo", info], ["EncryptedPackage", body], ...dataSpaces()]));
}

/** A length-prefixed UTF-16 string padded to four bytes (UNICODE-LP-P4). */
const lp4 = (s: string): Uint8Array => {
  const u = utf16(s);
  return cat(le32(u.length), u, new Uint8Array((4 - (u.length % 4)) % 4));
};
/** Reader, updater and writer versions, each 1.0. */
const version = (): Uint8Array => cat(le32(1), le32(1), le32(1));

/** The \x06DataSpaces storage that says the package is behind the encryption transform. */
function dataSpaces(): [string, Uint8Array][] {
  const D = "\u0006DataSpaces";
  const ref = cat(le32(1), le32(0), lp4("EncryptedPackage"), lp4("StrongEncryptionDataSpace"));
  const id = lp4("{FF9A3F03-56EF-4613-BDD5-5A41C1D07246}");
  return [
    [`${D}/Version`, cat(lp4("Microsoft.Container.DataSpaces"), version())],
    [`${D}/DataSpaceMap`, cat(le32(8), le32(1), le32(ref.length + 4), ref)],
    [`${D}/DataSpaceInfo/StrongEncryptionDataSpace`, cat(le32(8), le32(1), lp4("StrongEncryptionTransform"))],
    [`${D}/TransformInfo/StrongEncryptionTransform/\u0006Primary`, cat(le32(8 + id.length), le32(1), id, lp4("Microsoft.Container.EncryptionTransform"), version(), le32(0), le32(0), le32(0), le32(4))],
  ];
}
