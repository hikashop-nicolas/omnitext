import { gzipSync, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { openArchiveStream } from "./archive-stream";
import { writeTar } from "./tar";

const enc = (s: string) => new TextEncoder().encode(s);

describe("openArchiveStream: zip", () => {
  it("lists entries from the central directory without decompressing bodies", async () => {
    const zip = zipSync({
      "readme.txt": enc("hello"),
      "src/main.js": enc("console.log(1)\n".repeat(50)), // large enough to deflate
      "empty.dat": new Uint8Array(0),
    });
    const handle = await openArchiveStream(new Blob([zip as BlobPart]));
    expect(handle).not.toBeNull();
    const names = handle!.entries.map((e) => e.name).sort();
    expect(names).toEqual(["empty.dat", "readme.txt", "src/main.js"]);
    // Sizes are the UNCOMPRESSED sizes, read from the header (no body was inflated to list).
    const bySize = Object.fromEntries(handle!.entries.map((e) => [e.name, e.size]));
    expect(bySize["readme.txt"]).toBe(5);
    expect(bySize["src/main.js"]).toBe("console.log(1)\n".length * 50);
  });

  it("reads a single stored entry byte-for-byte", async () => {
    const body = enc("stored, not compressed");
    const zip = zipSync({ "a.bin": [body, { level: 0 }] }); // level 0 = stored
    const handle = await openArchiveStream(new Blob([zip as BlobPart]));
    expect([...(await handle!.read("a.bin"))]).toEqual([...body]);
  });

  it("reads and inflates a single deflated entry, matching a full unzip", async () => {
    const files: Record<string, Uint8Array> = {
      "a.txt": enc("A".repeat(1000)),
      "b/c.txt": enc("line\n".repeat(500)),
      "d.txt": enc("mixed content 123 éè"),
    };
    const zip = zipSync(files);
    const blob = new Blob([zip as BlobPart]);
    const handle = await openArchiveStream(blob);
    const reference = unzipSync(zip);
    for (const name of Object.keys(files)) {
      expect([...(await handle!.read(name))]).toEqual([...reference[name]!]);
    }
  });

  it("marks directory entries and returns empty bytes for them", async () => {
    const zip = zipSync({ "dir/": new Uint8Array(0), "dir/f.txt": enc("x") });
    const handle = await openArchiveStream(new Blob([zip as BlobPart]));
    const dir = handle!.entries.find((e) => e.name === "dir/");
    expect(dir?.dir).toBe(true);
    expect((await handle!.read("dir/")).length).toBe(0);
  });

  it("returns null for a non-archive blob so the caller can fall back", async () => {
    expect(await openArchiveStream(new Blob([enc("not an archive")]))).toBeNull();
    expect(await openArchiveStream(new Blob([new Uint8Array(2)]))).toBeNull(); // too short
  });
});

describe("openArchiveStream: tar", () => {
  const files = [
    { name: "a.txt", data: enc("first file") },
    { name: "nested/deep/b.log", data: enc("x".repeat(2000)) },
    { name: "c.bin", data: new Uint8Array([0, 1, 2, 3, 255]) },
  ];

  it("lists and reads a plain tar via byte-range slices", async () => {
    const tar = writeTar(files);
    const handle = await openArchiveStream(new Blob([tar as BlobPart]), "x.tar");
    expect(handle).not.toBeNull();
    expect(handle!.entries.map((e) => e.name).sort()).toEqual(["a.txt", "c.bin", "nested/deep/b.log"]);
    for (const f of files) {
      expect([...(await handle!.read(f.name))]).toEqual([...f.data]);
    }
  });

  it("lists and reads a gzip-compressed tar (.tar.gz)", async () => {
    const tgz = gzipSync(writeTar(files));
    const handle = await openArchiveStream(new Blob([tgz as BlobPart]), "bundle.tar.gz");
    expect(handle).not.toBeNull();
    expect(handle!.entries.length).toBe(3);
    for (const f of files) {
      expect([...(await handle!.read(f.name))]).toEqual([...f.data]);
    }
  });

  it("does not treat a bare single-file .gz as a tarball", async () => {
    const gz = gzipSync(enc("just one file, not a tar"));
    expect(await openArchiveStream(new Blob([gz as BlobPart]), "notes.txt.gz")).toBeNull();
  });
});

// A stored zip built by hand, so each entry's raw name bytes, flags and extra field are exact.
interface RawEntry { name: Uint8Array; data: Uint8Array; utf8?: boolean; extra?: Uint8Array }
function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) {
    c ^= x;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}
function buildZip(entries: RawEntry[]): Uint8Array {
  const parts: number[] = [];
  const cd: number[] = [];
  const le = (arr: number[], v: number, n: number) => { for (let i = 0; i < n; i++) arr.push((v >>> (8 * i)) & 0xff); };
  for (const e of entries) {
    const off = parts.length;
    const flags = e.utf8 ? 0x0800 : 0;
    const extra = e.extra ?? new Uint8Array(0);
    const crc = crc32(e.data);
    le(parts, 0x04034b50, 4); le(parts, 20, 2); le(parts, flags, 2); le(parts, 0, 2); le(parts, 0, 4);
    le(parts, crc, 4); le(parts, e.data.length, 4); le(parts, e.data.length, 4);
    le(parts, e.name.length, 2); le(parts, 0, 2);
    parts.push(...e.name, ...e.data);
    le(cd, 0x02014b50, 4); le(cd, 20, 2); le(cd, 20, 2); le(cd, flags, 2); le(cd, 0, 2); le(cd, 0, 4);
    le(cd, crc, 4); le(cd, e.data.length, 4); le(cd, e.data.length, 4);
    le(cd, e.name.length, 2); le(cd, extra.length, 2); le(cd, 0, 2); le(cd, 0, 2); le(cd, 0, 2); le(cd, 0, 4);
    le(cd, off, 4);
    cd.push(...e.name, ...extra);
  }
  const cdOff = parts.length;
  parts.push(...cd);
  le(parts, 0x06054b50, 4); le(parts, 0, 2); le(parts, 0, 2); le(parts, entries.length, 2); le(parts, entries.length, 2);
  le(parts, cd.length, 4); le(parts, cdOff, 4); le(parts, 0, 2);
  return new Uint8Array(parts);
}
const bytes = (...b: number[]) => new Uint8Array(b);
const ascii = (s: string) => new TextEncoder().encode(s);
const cat = (...a: Uint8Array[]) => new Uint8Array(a.flatMap((x) => [...x]));
const open = (z: Uint8Array, nameEncoding?: string) => openArchiveStream(new Blob([z as BlobPart]), "a.zip", { nameEncoding });

describe("openArchiveStream: zip entry name encodings", () => {
  // 日本語テスト.txt in Shift_JIS, no UTF-8 flag (what Japanese Windows writes).
  const sjis = cat(bytes(0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea, 0x83, 0x65, 0x83, 0x58, 0x83, 0x67), ascii(".txt"));

  it("guesses Shift_JIS for an unflagged Japanese name, and extracts by that name", async () => {
    const h = await open(buildZip([{ name: sjis, data: ascii("jp") }, { name: ascii("plain.txt"), data: ascii("x") }]));
    expect(h!.entries.map((e) => e.name)).toContain("日本語テスト.txt");
    expect(h!.nameEncoding).toBe("shift_jis");
    expect(new TextDecoder().decode(await h!.read("日本語テスト.txt"))).toBe("jp");
  });

  it("decodes a CP437 name (DOS default) when no CJK code page fits", async () => {
    // "Café Ñu.txt" in CP437: é = 0x82, Ñ = 0xA5.
    const name = cat(ascii("Caf"), bytes(0x82), ascii(" "), bytes(0xa5), ascii("u.txt"));
    const h = await open(buildZip([{ name, data: ascii("c") }]));
    expect(h!.entries[0]!.name).toBe("Café Ñu.txt");
    expect(h!.nameEncoding).toBe("ibm437");
  });

  it("guesses CP866 for Russian DOS names and GBK for Chinese ones", async () => {
    // "Привет.txt" in CP866; "中文测试.txt" in GBK.
    const ru = cat(bytes(0x8f, 0xe0, 0xa8, 0xa2, 0xa5, 0xe2), ascii(".txt"));
    expect((await open(buildZip([{ name: ru, data: ascii("r") }])))!.entries[0]!.name).toBe("Привет.txt");
    const zh = cat(bytes(0xd6, 0xd0, 0xce, 0xc4, 0xb2, 0xe2, 0xca, 0xd4), ascii(".txt"));
    expect((await open(buildZip([{ name: zh, data: ascii("z") }])))!.entries[0]!.name).toBe("中文测试.txt");
  });

  it("reads valid UTF-8 as UTF-8 even without the flag", async () => {
    const h = await open(buildZip([{ name: ascii("résumé/naïve.txt"), data: ascii("u") }]));
    expect(h!.entries[0]!.name).toBe("résumé/naïve.txt");
    expect(h!.nameEncoding).toBe("utf-8"); // still offered for correction
  });

  it("trusts the UTF-8 flag and offers no picker for an all-flagged zip", async () => {
    const h = await open(buildZip([{ name: ascii("日本.txt"), data: ascii("f"), utf8: true }]));
    expect(h!.entries[0]!.name).toBe("日本.txt");
    expect(h!.nameEncoding).toBeUndefined();
  });

  it("uses the Info-ZIP Unicode Path field (0x7075) when its CRC matches the raw name", async () => {
    const uni = ascii("Ünïcode.txt");
    const legacyName = ascii("Unicode.txt");
    const field = (crc: number) => {
      const f = new Uint8Array(4 + 5 + uni.length);
      const v = new DataView(f.buffer);
      v.setUint16(0, 0x7075, true);
      v.setUint16(2, 5 + uni.length, true);
      f[4] = 1;
      v.setUint32(5, crc, true);
      f.set(uni, 9);
      return f;
    };
    const good = await open(buildZip([{ name: legacyName, data: ascii("g"), extra: field(crc32(legacyName)) }]));
    expect(good!.entries[0]!.name).toBe("Ünïcode.txt");
    expect(new TextDecoder().decode(await good!.read("Ünïcode.txt"))).toBe("g");
    // A stale field (the name was renamed by a tool unaware of it) is ignored.
    const stale = await open(buildZip([{ name: legacyName, data: ascii("s"), extra: field(12345) }]));
    expect(stale!.entries[0]!.name).toBe("Unicode.txt");
  });

  it("re-decodes with a code page the user picked", async () => {
    const h = await open(buildZip([{ name: sjis, data: ascii("jp") }]), "ibm437");
    expect(h!.nameEncoding).toBe("ibm437");
    expect(h!.entries[0]!.name).not.toContain("日本");
    expect(new TextDecoder().decode(await h!.read(h!.entries[0]!.name))).toBe("jp");
  });
});

describe("openArchiveStream: stream()", () => {
  const collect = async (s: ReadableStream<Uint8Array> | null | undefined): Promise<string> => new TextDecoder().decode(new Uint8Array(await new Response(s!).arrayBuffer()));
  const big = "a line of a log\n".repeat(20000);

  it("streams stored and deflated zip entries, matching read()", async () => {
    const zip = zipSync({ "log.txt": enc(big), "raw.txt": [enc("stored"), { level: 0 }] });
    const h = (await openArchiveStream(new Blob([zip as BlobPart])))!;
    expect(await collect(h.stream?.("log.txt"))).toBe(big);
    expect(await collect(h.stream?.("raw.txt"))).toBe("stored");
    expect(h.stream?.("missing")).toBeNull();
  });

  it("streams tar entries from the archive on disk", async () => {
    const tar = writeTar([{ name: "a/log.txt", data: enc(big) }]);
    const h = (await openArchiveStream(new Blob([tar as BlobPart])))!;
    expect(await collect(h.stream?.("a/log.txt"))).toBe(big);
  });
});

describe("openArchiveStream: entryBlob()", () => {
  it("gives a stored zip entry or a tar entry as a slice of the archive, and nothing for a deflated one", async () => {
    const zip = zipSync({ "raw.txt": [enc("stored body"), { level: 0 }], "packed.txt": enc("x".repeat(500)) });
    const z = (await openArchiveStream(new Blob([zip as BlobPart])))!;
    expect(await (await z.entryBlob!("raw.txt"))!.text()).toBe("stored body");
    expect(await z.entryBlob!("packed.txt")).toBeNull();
    const tar = writeTar([{ name: "a.log", data: enc("tar body") }]);
    const t = (await openArchiveStream(new Blob([tar as BlobPart])))!;
    expect(await (await t.entryBlob!("a.log"))!.text()).toBe("tar body");
  });
});
