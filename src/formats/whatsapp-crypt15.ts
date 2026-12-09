// Unlocks WhatsApp .crypt15 end-to-end encrypted backups with the user's 64-digit key, in memory,
// with WebCrypto and DecompressionStream. Written from these MIT-licensed sources:
// - Off-Zap docs/FORMAT_NOTES.md (FriendlyWizard23/Off-Zap): the container and the key types;
// - imbue-ai/datalib, datalib/backend/whatsapp-backup: the header walk and the key derivation;
// - incognitojam/timeline, src/platforms/whatsapp/crypt15.ts: marking a WAL database as rollback.
//
// Layout: [varint N][0x01 flag, optional][BackupPrefix, N bytes][AES-256-GCM ciphertext][tag 16]
// [MD5 16, absent in multi-file backups]. One-shot decrypt: the whole file sits in memory.

export type Crypt15ErrorCode = "badKey" | "header" | "serverKey" | "wrongKey" | "payload" | "memory";

export class Crypt15Error extends Error {
  readonly code: Crypt15ErrorCode;
  constructor(code: Crypt15ErrorCode, message?: string) {
    super(message ?? code);
    this.code = code;
    this.name = "Crypt15Error";
  }
}

/** BackupPrefix key types (field 6, or field 1 from older writers). */
export const KEY_TYPE = { password: 2, hexKey: 3, passkey: 4 } as const;

export interface Crypt15Header {
  iv: Uint8Array;
  /** Where the ciphertext starts. */
  bodyOffset: number;
  keyType: number | null;
}

export type Crypt15Payload = { kind: "sqlite" | "zip"; bytes: Uint8Array };

export type Crypt15Stage = "derive" | "decrypt" | "inflate";

function varint(buf: Uint8Array, pos: number): [value: number, size: number] {
  let value = 0;
  for (let i = 0; i < 5 && pos + i < buf.length; i++) {
    const b = buf[pos + i]!;
    value += (b & 0x7f) * 2 ** (7 * i);
    if (!(b & 0x80)) return [value, i + 1];
  }
  throw new Crypt15Error("header", "bad varint");
}

/** Walks one protobuf message; calls back for each field. Throws unless it ends exactly. */
function walk(msg: Uint8Array, on: (field: number, wire: number, value: number, bytes: Uint8Array | null) => void): void {
  let pos = 0;
  while (pos < msg.length) {
    const [tag, n] = varint(msg, pos);
    pos += n;
    const field = Math.floor(tag / 8);
    const wire = tag & 7;
    if (field === 0) throw new Crypt15Error("header", "field 0");
    if (wire === 0) {
      const [v, m] = varint(msg, pos);
      pos += m;
      on(field, wire, v, null);
    } else if (wire === 2) {
      const [len, m] = varint(msg, pos);
      pos += m;
      if (pos + len > msg.length) throw new Crypt15Error("header", "field overruns");
      on(field, wire, len, msg.subarray(pos, pos + len));
      pos += len;
    } else if (wire === 1 || wire === 5) {
      pos += wire === 1 ? 8 : 4;
      if (pos > msg.length) throw new Crypt15Error("header", "field overruns");
    } else throw new Crypt15Error("header", `wire type ${wire}`);
  }
}

function readPrefix(msg: Uint8Array, bodyOffset: number): Crypt15Header {
  let iv: Uint8Array | null = null;
  let newType: number | null = null;
  let oldType: number | null = null;
  walk(msg, (field, wire, value, bytes) => {
    if (field === 3 && bytes) {
      walk(bytes, (f, _w, _v, b) => {
        if (f === 1 && b?.length === 16) iv = b.slice();
      });
    } else if (field === 6 && wire === 0) newType = value;
    else if (field === 1 && wire === 0) oldType = value;
  });
  if (!iv) throw new Crypt15Error("header", "no IV");
  return { iv, bodyOffset, keyType: newType ?? oldType };
}

/**
 * The ways the prefix can be read, most likely first. Off-Zap reads its size as a varint;
 * datalib and timeline as one byte, then an optional 0x01 flag. Both agree below 128 bytes.
 */
export function parseCrypt15Headers(file: Uint8Array): Crypt15Header[] {
  const starts: [size: number, at: number][] = [];
  try {
    const [size, n] = varint(file, 0);
    starts.push([size, n]);
  } catch {
    /* not a varint: the single-byte reading may still work */
  }
  if (file.length) starts.push([file[0]!, 1]);
  const out: Crypt15Header[] = [];
  for (const [size, at] of starts) {
    // The flag byte cannot open a protobuf (field 0), so 0x01 here is always the flag.
    const start = file[at] === 0x01 ? at + 1 : at;
    const end = start + size;
    if (!size || end + 16 > file.length || out.some((h) => h.bodyOffset === end)) continue;
    try {
      out.push(readPrefix(file.subarray(start, end), end));
    } catch {
      /* this reading does not hold */
    }
  }
  if (!out.length) throw new Crypt15Error("header", "not a crypt15 header");
  return out;
}

/** True when the backup's root key lives on WhatsApp's server (password or passkey). */
export const needsServerKey = (h: Crypt15Header): boolean =>
  h.keyType === KEY_TYPE.password || h.keyType === KEY_TYPE.passkey;

/** The 32-byte root key from 64 hex digits; spaces and dashes are ignored. Null when invalid. */
export function parseRootKey(input: string): Uint8Array | null {
  const hex = input.replace(/[\s-]/g, "");
  if (!/^[0-9a-f]{64}$/i.test(hex)) return null;
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** HKDF-SHA256(salt 32 zero bytes, info "backup encryption"), as a non-extractable AES-GCM key. */
export async function deriveBackupKey(root: Uint8Array, usages: KeyUsage[] = ["decrypt"]): Promise<CryptoKey> {
  const ikm = await crypto.subtle.importKey("raw", root as BufferSource, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: new TextEncoder().encode("backup encryption") },
    ikm,
    { name: "AES-GCM", length: 256 },
    false,
    usages,
  );
}

const SQLITE_MAGIC = "SQLite format 3\0";
const isSqlite = (b: Uint8Array): boolean => b.length >= 100 && String.fromCharCode(...b.subarray(0, 16)) === SQLITE_MAGIC;
const isZip = (b: Uint8Array): boolean => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;

function isMemoryError(e: unknown): boolean {
  return e instanceof RangeError || /out of memory|allocation|array buffer/i.test(String((e as Error)?.message ?? e));
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Recognises the decrypted payload: SQLite, zlib-wrapped SQLite or ZIP, or a ZIP. */
export async function unwrapPayload(plain: Uint8Array, onStage?: (s: Crypt15Stage) => void): Promise<Crypt15Payload> {
  let bytes = plain;
  if (!isSqlite(bytes) && !isZip(bytes)) {
    onStage?.("inflate");
    try {
      bytes = await inflate(plain);
    } catch (e) {
      if (isMemoryError(e)) throw new Crypt15Error("memory");
      throw new Crypt15Error("payload", "not zlib");
    }
  }
  if (isZip(bytes)) return { kind: "zip", bytes };
  if (!isSqlite(bytes)) throw new Crypt15Error("payload", "not SQLite");
  // A WAL database cannot be read once loaded alone; the backup is self-contained (timeline's trick).
  if (bytes[18] === 2 && bytes[19] === 2) bytes[18] = bytes[19] = 1;
  return { kind: "sqlite", bytes };
}

/**
 * Decrypts a .crypt15 backup with its 32-byte root key. Tries each header reading, with the MD5
 * trailer stripped and then without; a GCM tag failure on all means a wrong key or format.
 */
export async function decryptCrypt15(file: Uint8Array, root: Uint8Array, onStage?: (s: Crypt15Stage) => void): Promise<Crypt15Payload> {
  const headers = parseCrypt15Headers(file);
  if (headers.some(needsServerKey)) throw new Crypt15Error("serverKey");
  onStage?.("derive");
  const key = await deriveBackupKey(root);
  onStage?.("decrypt");
  for (const h of headers) {
    for (const trailer of [16, 0]) {
      const end = file.length - trailer;
      if (end - h.bodyOffset < 16) continue;
      let plain: ArrayBuffer;
      try {
        plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: h.iv as BufferSource, tagLength: 128 }, key, file.subarray(h.bodyOffset, end) as BufferSource);
      } catch (e) {
        if (isMemoryError(e)) throw new Crypt15Error("memory");
        continue; // OperationError: the tag did not verify
      }
      return unwrapPayload(new Uint8Array(plain), onStage);
    }
  }
  throw new Crypt15Error("wrongKey");
}
