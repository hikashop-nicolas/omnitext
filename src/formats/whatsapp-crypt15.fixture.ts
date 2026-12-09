// Test helper: builds synthetic .crypt15 files with our own encrypt path. No real backup data.
import { createHash } from "node:crypto";
import initSqlJs from "sql.js";
import { deriveBackupKey } from "./whatsapp-crypt15";

/** A tiny SQLite database with one invented table. */
export async function tinySqlite(): Promise<Uint8Array> {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.run("CREATE TABLE message (_id INTEGER PRIMARY KEY, text_data TEXT); INSERT INTO message (text_data) VALUES ('hello'), ('synthetic');");
  const bytes = db.export();
  db.close();
  return bytes;
}

export async function zlib(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function randomHexKey(): string {
  return [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const hexBytes = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g)!, (h) => parseInt(h, 16));

function varint(n: number): number[] {
  const out: number[] = [];
  do {
    out.push((n & 0x7f) | (n >= 0x80 ? 0x80 : 0));
    n = Math.floor(n / 128);
  } while (n > 0);
  return out;
}

const field = (no: number, body: Uint8Array | number[]): number[] => [(no << 3) | 2, ...varint(body.length), ...body];

export interface FixtureOptions {
  keyType?: number;
  /** Append the MD5 trailer (default true). */
  trailer?: boolean;
  /** Write the 0x01 feature flag (default true). */
  flag?: boolean;
  /** Pad backup_metadata so the prefix is at least 128 bytes (a two-byte varint size). */
  bigHeader?: boolean;
}

export async function buildCrypt15(hexKey: string, payload: Uint8Array, o: FixtureOptions = {}): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(16));
  const version = new TextEncoder().encode(o.bigHeader ? `2.0.0.0${"-".repeat(120)}` : "2.0.0.0");
  const proto = [...field(3, field(1, iv)), ...field(4, field(1, version)), (6 << 3) | 0, o.keyType ?? 3];
  const prefix = [...varint(proto.length), ...(o.flag === false ? [] : [0x01]), ...proto];
  const key = await deriveBackupKey(hexBytes(hexKey), ["encrypt"]);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, tagLength: 128 }, key, payload as BufferSource));
  const body = new Uint8Array([...prefix, ...sealed]);
  if (o.trailer === false) return body;
  const md5 = createHash("md5").update(body).digest();
  return new Uint8Array([...body, ...md5]);
}
