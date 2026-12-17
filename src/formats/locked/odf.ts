// Password-encrypted OpenDocument files (.odt, .ods, .odp...). Two schemes: each file of the
// package encrypted on its own (AES-256-CBC, PBKDF2; ODF 1.2 and 1.3), or the whole package
// in one "encrypted-package" (AES-256-GCM, Argon2id; LibreOffice 24.8 and later). An edited
// document is locked again the way it came.
import { deflateSync, inflateSync, unzipSync, zipSync, type Zippable } from "fflate";
import { argon2id, createSHA1, createSHA256 } from "hash-wasm";
import { aesKey, cbcDecrypt } from "./aes";
import { LockError, type Unlocked } from "./types";

const MANIFEST = "META-INF/manifest.xml";
const b64 = (b: Uint8Array): string => btoa(String.fromCharCode(...b));
const unb64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const buf = (b: Uint8Array): ArrayBuffer => b.slice().buffer as ArrayBuffer;
const random = (n: number): Uint8Array => crypto.getRandomValues(new Uint8Array(n));
const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);
const sha = async (name: "sha1" | "sha256", data: Uint8Array): Promise<Uint8Array> => {
  const h = name === "sha1" ? await createSHA1() : await createSHA256();
  return h.init().update(data).digest("binary");
};
const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

interface Params {
  path: string;
  algorithm: string;
  iv: Uint8Array;
  startKey: string;
  kdf: string;
  salt: Uint8Array;
  iterations: number;
  argon: { iterations: number; memory: number; lanes: number };
  checksumType: string;
  checksum: Uint8Array | null;
}

const attr = (s: string, name: string): string | undefined => new RegExp(`${name.replace(":", "\\:")}\\s*=\\s*"([^"]*)"`).exec(s)?.[1];

function encryptedEntries(manifest: string): Params[] {
  const out: Params[] = [];
  for (const m of manifest.matchAll(/<manifest:file-entry\b([^>]*?)>([\s\S]*?)<\/manifest:file-entry>/g)) {
    const body = m[2]!;
    const enc = /<manifest:encryption-data\b([^>]*)>/.exec(body);
    if (!enc) continue;
    const alg = /<manifest:algorithm\b([^>]*)>/.exec(body)?.[1] ?? "";
    const start = /<manifest:start-key-generation\b([^>]*)>/.exec(body)?.[1] ?? "";
    const kd = /<manifest:key-derivation\b([^>]*)>/.exec(body)?.[1] ?? "";
    const sum = attr(enc[1]!, "manifest:checksum");
    out.push({
      path: attr(m[1]!, "manifest:full-path") ?? "",
      algorithm: attr(alg, "manifest:algorithm-name") ?? "",
      iv: unb64(attr(alg, "manifest:initialisation-vector") ?? ""),
      startKey: attr(start, "manifest:start-key-generation-name") ?? "SHA1",
      kdf: attr(kd, "manifest:key-derivation-name") ?? "",
      salt: unb64(attr(kd, "manifest:salt") ?? ""),
      iterations: Number(attr(kd, "manifest:iteration-count") ?? 0),
      argon: { iterations: Number(attr(kd, "loext:argon2-iterations") ?? 0), memory: Number(attr(kd, "loext:argon2-memory") ?? 0), lanes: Number(attr(kd, "loext:argon2-lanes") ?? 0) },
      checksumType: attr(enc[1]!, "manifest:checksum-type") ?? "",
      checksum: sum ? unb64(sum) : null,
    });
  }
  return out;
}

export function isEncryptedOdf(files: Record<string, Uint8Array>): boolean {
  const m = files[MANIFEST];
  return !!m && new TextDecoder().decode(m).includes("encryption-data");
}

const GCM = "http://www.w3.org/2009/xmlenc11#aes256-gcm";
const CBC = "http://www.w3.org/2001/04/xmlenc#aes256-cbc";

/** The password's key for one entry's settings. */
async function deriveKey(p: Params, password: string): Promise<Uint8Array> {
  const sk = p.startKey.toLowerCase();
  const start = sk.endsWith("sha256") ? await sha("sha256", utf8(password)) : sk.endsWith("sha1") ? await sha("sha1", utf8(password)) : null;
  if (!start) throw new LockError("unsupported");
  if (p.kdf === "PBKDF2") {
    if (!p.iterations || p.iterations > 10_000_000) throw new LockError("unsupported");
    const base = await crypto.subtle.importKey("raw", buf(start), "PBKDF2", false, ["deriveBits"]);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-1", salt: buf(p.salt), iterations: p.iterations }, base, 256));
  }
  if (p.kdf.endsWith("argon2id")) {
    const { iterations, memory, lanes } = p.argon;
    if (!iterations || !memory || !lanes || memory > 1 << 21 || iterations > 64 || lanes > 64) throw new LockError("unsupported");
    return argon2id({ password: start, salt: p.salt, iterations, memorySize: memory, parallelism: lanes, hashLength: 32, outputType: "binary" });
  }
  throw new LockError("unsupported");
}

async function decryptEntry(p: Params, key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  if (p.algorithm === GCM) {
    try {
      // XML Encryption 1.1 puts the IV in front of the ciphertext as well.
      const k = await crypto.subtle.importKey("raw", buf(key), "AES-GCM", false, ["decrypt"]);
      return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf(data.subarray(0, 12)) }, k, buf(data.subarray(12))));
    } catch {
      throw new LockError("wrong"); // the tag does not match
    }
  }
  if (p.algorithm !== CBC) throw new LockError("unsupported"); // Blowfish, from OpenOffice.org 2
  const raw = await cbcDecrypt(await aesKey(key), p.iv, data.subarray(0, data.length - (data.length % 16)));
  const pad = raw[raw.length - 1] ?? 0;
  const plain = pad >= 1 && pad <= 16 ? raw.subarray(0, raw.length - pad) : raw;
  if (p.checksum) {
    const kind = p.checksumType.toLowerCase().includes("sha256") ? "sha256" : "sha1";
    const ok = same(await sha(kind, plain.subarray(0, 1024)), p.checksum) || same(await sha(kind, raw.subarray(0, 1024)), p.checksum);
    if (!ok) throw new LockError("wrong");
  }
  return plain;
}

const inflated = (b: Uint8Array): Uint8Array => {
  try {
    return inflateSync(b);
  } catch {
    throw new LockError("wrong");
  }
};

/** The package as a zip with its mimetype first and stored, as ODF wants. */
function pack(files: Record<string, Uint8Array>, stored: Set<string>): Uint8Array {
  const z: Zippable = {};
  if (files.mimetype) z.mimetype = [files.mimetype, { level: 0 }];
  for (const [name, data] of Object.entries(files)) if (name !== "mimetype") z[name] = [data, { level: stored.has(name) ? 0 : 6 }];
  return zipSync(z);
}

export async function unlockOdf(files: Record<string, Uint8Array>, password: string): Promise<Unlocked> {
  const manifest = new TextDecoder().decode(files[MANIFEST]);
  const entries = encryptedEntries(manifest);
  if (!entries.length) throw new LockError("unsupported");
  const whole = entries.length === 1 && entries[0]!.path === "encrypted-package";
  if (whole) {
    const p = entries[0]!;
    const key = await deriveKey(p, password);
    const out = await decryptEntry(p, key, files["encrypted-package"] ?? new Uint8Array());
    const zipped = out[0] === 0x50 && out[1] === 0x4b;
    const inner = zipped ? out : inflated(out);
    return { bytes: inner, relock: (plain) => relockWhole(files, manifest, key, plain, zipped) };
  }
  const plain: Record<string, Uint8Array> = { ...files };
  const keys = new Map<string, Uint8Array>();
  for (const p of entries) {
    const data = files[p.path];
    if (!data) continue;
    const id = `${p.kdf}|${b64(p.salt)}|${p.iterations}|${p.startKey}`;
    const key = keys.get(id) ?? (await deriveKey(p, password));
    keys.set(id, key);
    plain[p.path] = inflated(await decryptEntry(p, key, data));
  }
  plain[MANIFEST] = utf8(manifest.replace(/\s*<manifest:encryption-data\b[\s\S]*?<\/manifest:encryption-data>/g, ""));
  const settings = entries[0]!;
  return { bytes: pack(plain, new Set()), relock: (b) => relockEach(b, password, settings) };
}

async function relockWhole(outer: Record<string, Uint8Array>, manifest: string, key: Uint8Array, plain: Uint8Array, zipped: boolean): Promise<Uint8Array> {
  const iv = random(12);
  const k = await crypto.subtle.importKey("raw", buf(key), "AES-GCM", false, ["encrypt"]);
  const data = zipped ? plain : deflateSync(plain);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: buf(iv) }, k, buf(data)));
  const enc = new Uint8Array(12 + sealed.length);
  enc.set(iv);
  enc.set(sealed, 12);
  const m = manifest
    .replace(/(manifest:initialisation-vector\s*=\s*")[^"]*"/, `$1${b64(iv)}"`)
    .replace(/(manifest:full-path="encrypted-package"[^>]*manifest:size\s*=\s*")\d*"/, `$1${plain.length}"`);
  const mimetype = unzipSync(plain, { filter: (f) => f.name === "mimetype" }).mimetype ?? outer.mimetype!;
  return pack({ mimetype, "encrypted-package": enc, [MANIFEST]: utf8(m) }, new Set(["encrypted-package"]));
}

/** Every file but the mimetype and the manifest compressed, then encrypted on its own. */
async function relockEach(plainZip: Uint8Array, password: string, was: Params): Promise<Uint8Array> {
  const files = unzipSync(plainZip);
  let manifest = new TextDecoder().decode(files[MANIFEST] ?? utf8(`<?xml version="1.0" encoding="UTF-8"?>\n<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"></manifest:manifest>`));
  const settings: Params = { ...was, algorithm: CBC, kdf: "PBKDF2", startKey: "http://www.w3.org/2000/09/xmldsig#sha256", salt: random(16), iterations: Math.max(was.iterations, 100000) };
  const key = await aesKey(await deriveKey(settings, password));
  const out: Record<string, Uint8Array> = {};
  const stored = new Set<string>();
  for (const [name, data] of Object.entries(files)) {
    if (name === "mimetype" || name === MANIFEST || name.endsWith("/")) {
      out[name] = data;
      continue;
    }
    const packed = deflateSync(data);
    const iv = random(16);
    out[name] = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-CBC", iv: buf(iv) }, key, buf(packed)));
    stored.add(name);
    const sum = await sha("sha256", packed.subarray(0, 1024));
    const block = `<manifest:encryption-data manifest:checksum-type="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0#sha256-1k" manifest:checksum="${b64(sum)}"><manifest:algorithm manifest:algorithm-name="${CBC}" manifest:initialisation-vector="${b64(iv)}"/><manifest:start-key-generation manifest:start-key-generation-name="http://www.w3.org/2000/09/xmldsig#sha256" manifest:key-size="32"/><manifest:key-derivation manifest:key-derivation-name="PBKDF2" manifest:iteration-count="${settings.iterations}" manifest:salt="${b64(settings.salt)}" manifest:key-size="32"/></manifest:encryption-data>`;
    manifest = withEncryption(manifest, name, data.length, block);
  }
  out[MANIFEST] = utf8(manifest);
  return pack(out, stored);
}

/** The manifest with this file's entry carrying its size and encryption block (added when missing). */
function withEncryption(manifest: string, path: string, size: number, block: string): string {
  const esc = path.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const re = new RegExp(`<manifest:file-entry\\b(?=[^>]*manifest:full-path="${esc.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}")([^>]*?)(/>|>([\\s\\S]*?)</manifest:file-entry>)`);
  const m = re.exec(manifest);
  const attrs = (m?.[1] ?? ` manifest:full-path="${esc}" manifest:media-type=""`).replace(/\s*manifest:size="[^"]*"/, "");
  const entry = `<manifest:file-entry${attrs} manifest:size="${size}">${block}</manifest:file-entry>`;
  return m ? manifest.replace(m[0], entry) : manifest.replace(/<\/manifest:manifest>/, `${entry}</manifest:manifest>`);
}
