import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Crypt15Error, decryptCrypt15, deriveBackupKey, parseCrypt15Headers, parseRootKey } from "./whatsapp-crypt15";
import { buildCrypt15, randomHexKey, tinySqlite, zlib } from "./whatsapp-crypt15.fixture";

const root = (hex: string) => parseRootKey(hex)!;
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: Crypt15Error) => e.code);

describe("the 64-digit key", () => {
  it("accepts spaces, dashes and either case, and rejects anything else", () => {
    const hex = randomHexKey();
    const grouped = hex.toUpperCase().match(/.{4}/g)!.join(" ").replace(/ (?=\w{4} \w{4}$)/, " - ");
    expect(parseRootKey(grouped)).toEqual(parseRootKey(hex));
    expect(parseRootKey(hex.slice(1))).toBeNull();
    expect(parseRootKey(`${hex.slice(1)}g`)).toBeNull();
    expect(parseRootKey("")).toBeNull();
  });

  it("derives HKDF-SHA256 = HMAC(HMAC(zero32, root), 'backup encryption' || 0x01)", async () => {
    const r = new Uint8Array(32).fill(0x42);
    const prk = createHmac("sha256", Buffer.alloc(32)).update(r).digest();
    const expected = createHmac("sha256", prk).update(Buffer.concat([Buffer.from("backup encryption"), Buffer.from([1])])).digest("hex");
    // Vector from datalib's key.rs test.
    expect(expected).toBe("327eae6160f3a0ff6e37d823b9d79f01f1953c501cf1fd7b7494bfed29228395");
    // Our non-extractable key: encrypt with it and with a raw import of the expected bytes.
    const iv = new Uint8Array(16);
    const ours = await deriveBackupKey(r, ["encrypt"]);
    const ref = await crypto.subtle.importKey("raw", Buffer.from(expected, "hex"), "AES-GCM", false, ["encrypt"]);
    const a = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, ours, new Uint8Array(8));
    const b = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, ref, new Uint8Array(8));
    expect(new Uint8Array(a)).toEqual(new Uint8Array(b));
  });
});

describe("decrypting a synthetic .crypt15", async () => {
  const db = await tinySqlite();
  const zdb = await zlib(db);
  const hex = randomHexKey();

  it("opens with the right key", async () => {
    const out = await decryptCrypt15(await buildCrypt15(hex, zdb), root(hex));
    expect(out.kind).toBe("sqlite");
    expect(out.bytes).toEqual(db);
  });

  it("opens without the MD5 trailer, without the flag, and with a 128+ byte prefix", async () => {
    for (const o of [{ trailer: false }, { flag: false }, { bigHeader: true }, { bigHeader: true, flag: false, trailer: false }]) {
      const out = await decryptCrypt15(await buildCrypt15(hex, zdb, o), root(hex));
      expect(out.bytes, JSON.stringify(o)).toEqual(db);
    }
  });

  it("reads a two-byte varint size", async () => {
    const file = await buildCrypt15(hex, zdb, { bigHeader: true });
    expect(file[0]! & 0x80).toBeTruthy();
    expect(parseCrypt15Headers(file)[0]!.keyType).toBe(3);
  });

  it("opens a raw SQLite payload and marks a WAL database as rollback", async () => {
    const wal = db.slice();
    wal[18] = wal[19] = 2;
    const out = await decryptCrypt15(await buildCrypt15(hex, wal), root(hex));
    expect([out.bytes[18], out.bytes[19]]).toEqual([1, 1]);
    expect(out.bytes.subarray(20)).toEqual(db.subarray(20));
  });

  it("hands a ZIP payload back as a ZIP", async () => {
    const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...new Uint8Array(60)]);
    expect((await decryptCrypt15(await buildCrypt15(hex, await zlib(zip)), root(hex))).kind).toBe("zip");
  });

  it("says wrong key when the tag does not verify", async () => {
    expect(await code(decryptCrypt15(await buildCrypt15(hex, zdb), root(randomHexKey())))).toBe("wrongKey");
  });

  it("refuses password and passkey backups before any decryption", async () => {
    for (const keyType of [2, 4]) {
      expect(await code(decryptCrypt15(await buildCrypt15(hex, zdb, { keyType }), root(hex)))).toBe("serverKey");
    }
  });

  it("rejects a malformed header", async () => {
    expect(await code(decryptCrypt15(new Uint8Array(64).fill(0xff), root(hex)))).toBe("header");
    expect(await code(decryptCrypt15(new Uint8Array([0x10, 0x01, 0x08]), root(hex)))).toBe("header");
    // A well-formed prefix with a key type but no IV.
    expect(await code(decryptCrypt15(new Uint8Array([0x04, 0x01, 0x30, 0x03, 0x08, 0x01, ...new Uint8Array(40)]), root(hex)))).toBe("header");
  });

  it("calls a payload that is neither zlib nor SQLite a payload error", async () => {
    expect(await code(decryptCrypt15(await buildCrypt15(hex, new Uint8Array(200).fill(7)), root(hex)))).toBe("payload");
  });
});
