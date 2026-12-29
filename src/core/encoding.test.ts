import { describe, it, expect } from "vitest";
import { decodeBytes, detectLineEnding, encodeText, exceedsTextDecodeLimit, hasUtf16Bom, looksBinary, looksUtf16, TEXT_DECODE_MAX_BYTES } from "./encoding";

const buf = (bytes: number[] | Uint8Array): ArrayBuffer => new Uint8Array(bytes).buffer;
const textBytes = (s: string) => [...new TextEncoder().encode(s)];

const eol = (s: string) => detectLineEnding(new TextEncoder().encode(s));

function bytesOf(...nums: number[]): ArrayBuffer {
  return new Uint8Array(nums).buffer;
}

describe("encoding", () => {
  it("decodes UTF-8 without BOM", () => {
    const d = decodeBytes(new TextEncoder().encode("hello").buffer as ArrayBuffer);
    expect(d.text).toBe("hello");
    expect(d.encoding).toEqual({ label: "utf-8", bom: false });
  });

  it("strips a UTF-8 BOM and records it", () => {
    const d = decodeBytes(bytesOf(0xef, 0xbb, 0xbf, 0x68, 0x69));
    expect(d.text).toBe("hi");
    expect(d.encoding).toEqual({ label: "utf-8", bom: true });
  });

  it("preserves CRLF line endings in the canonical text", () => {
    const d = decodeBytes(new TextEncoder().encode("a\r\nb").buffer as ArrayBuffer);
    expect(d.text).toBe("a\r\nb");
  });

  it("re-adds the BOM on encode so a BOM file round-trips byte-for-byte", () => {
    const original = bytesOf(0xef, 0xbb, 0xbf, 0x61, 0x62, 0x63);
    const d = decodeBytes(original);
    const out = encodeText(d.text, d.encoding);
    expect([...out]).toEqual([0xef, 0xbb, 0xbf, 0x61, 0x62, 0x63]);
  });

  it("does not add a BOM when the original had none", () => {
    const d = decodeBytes(new TextEncoder().encode("abc").buffer as ArrayBuffer);
    expect([...encodeText(d.text, d.encoding)]).toEqual([0x61, 0x62, 0x63]);
  });

  it("preserves UTF-16 on save", () => {
    const d = decodeBytes(bytesOf(0xff, 0xfe, 0x61, 0x00));
    expect(d.text).toBe("a");
    expect(d.encoding.label).toBe("utf-16le");
    expect(d.lossyOnSave).toBe(false);
  });

  it("falls back to windows-1252 for invalid UTF-8 instead of corrupting", () => {
    const d = decodeBytes(bytesOf(0x63, 0x61, 0x66, 0xe9)); // "café" in Latin-1
    expect(d.text).toBe("caf\u00e9");
    expect(d.encoding.label).toBe("windows-1252");
    expect(d.lossyOnSave).toBe(false);
  });

  it("decodes with a forced encoding from the picker", () => {
    const d = decodeBytes(bytesOf(0x82, 0xa0), "shift_jis"); // hiragana A
    expect(d.text).toBe("\u3042");
    expect(d.encoding.label).toBe("shift_jis");
    expect(d.lossyOnSave).toBe(false);
    const u = decodeBytes(new TextEncoder().encode("plain").buffer as ArrayBuffer, "utf-8");
    expect(u.lossyOnSave).toBe(false);
  });

  it("classifies line endings for the status-bar indicator", () => {
    expect(eol("a\nb\nc")).toBe("lf");
    expect(eol("a\r\nb\r\nc")).toBe("crlf");
    expect(eol("a\rb\rc")).toBe("cr");
    expect(eol("a\r\nb\nc")).toBe("mixed"); // CRLF and a lone LF
    expect(eol("no breaks here")).toBe("none");
    expect(eol("")).toBe("none");
    expect(eol("trailing\r\n")).toBe("crlf"); // a CR at the very end has no following LF to peek
  });

  it("flags files over the limit so the open path avoids decoding them on the main thread", () => {
    expect(exceedsTextDecodeLimit(0)).toBe(false);
    expect(exceedsTextDecodeLimit(1024)).toBe(false);
    expect(exceedsTextDecodeLimit(TEXT_DECODE_MAX_BYTES)).toBe(false); // exactly at the limit is fine
    expect(exceedsTextDecodeLimit(TEXT_DECODE_MAX_BYTES + 1)).toBe(true);
    expect(exceedsTextDecodeLimit(400 * 1024 * 1024)).toBe(false); // a 400 MiB log opens as text
    // Each byte decodes to at most one character, which must fit V8's longest string.
    expect(TEXT_DECODE_MAX_BYTES).toBeLessThan(2 ** 29 - 24);
  });

  it("detects UTF-16 BOMs so the binary sniffer does not eat them", () => {
    expect(hasUtf16Bom(bytesOf(0xff, 0xfe, 0x61, 0x00))).toBe(true); // LE
    expect(hasUtf16Bom(bytesOf(0xfe, 0xff, 0x00, 0x61))).toBe(true); // BE
    expect(hasUtf16Bom(bytesOf(0xef, 0xbb, 0xbf, 0x68))).toBe(false); // UTF-8 BOM
    expect(hasUtf16Bom(bytesOf(0x00, 0x01, 0x02))).toBe(false); // binary
    expect(hasUtf16Bom(bytesOf(0xff))).toBe(false); // too short
    expect(hasUtf16Bom(bytesOf())).toBe(false); // empty
  });

  describe("looksBinary", () => {
    const log = "[    0.000000] Booting Linux on physical CPU 0x0\n".repeat(20);

    it("keeps plain text as text", () => {
      expect(looksBinary(buf(textBytes("hello\tworld\r\n")))).toBe(false);
      expect(looksBinary(buf([]))).toBe(false); // empty file: nothing to hex-dump
    });

    it("reads a kernel log padded with NULs as text (issue #43: pstore)", () => {
      const padded = [...textBytes(log), ...new Array<number>(4000).fill(0)];
      expect(looksBinary(buf(padded))).toBe(false);
      // Padding first (a ring buffer that wrapped) reads the same way.
      expect(looksBinary(buf([...new Array<number>(4000).fill(0), ...textBytes(log)]))).toBe(false);
      // A short run of NULs between records, the file continuing after it, is still binary:
      // only padding (8 or more, or a run reaching the end) is excused.
      expect(looksBinary(buf(textBytes("first\n").concat(0, ...textBytes("second\n"))))).toBe(true);
      expect(looksBinary(buf(textBytes(log).concat(new Array<number>(8).fill(0), ...textBytes(log))))).toBe(false);
    });

    it("still calls real binaries binary", () => {
      // PNG signature + IHDR, then compressed pixel data (high entropy, control bytes).
      const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
        ...Array.from({ length: 512 }, (_, i) => (i * 37 + (i % 5)) % 256)];
      expect(looksBinary(buf(png))).toBe(true);
      expect(looksBinary(buf(new Array<number>(512).fill(0)))).toBe(true); // nothing but padding
      // Compressed bytes: control codes all over the sample.
      const noise = Array.from({ length: 512 }, (_, i) => (i * 7) % 32);
      expect(looksBinary(buf(noise))).toBe(true);
    });

    it("calls BOM-less UTF-16 binary rather than showing garbled text", () => {
      const utf16 = textBytes("The quick brown fox jumps over the lazy dog. ".repeat(4)).flatMap((b) => [b, 0]);
      expect(looksBinary(buf(utf16))).toBe(true);
      expect(looksBinary(buf(utf16.map((_, i) => (i % 2 ? utf16[i - 1]! : 0))))).toBe(true); // big-endian
    });
  });
});

// A .csv exported from Windows can be UTF-16 with no BOM: every other byte is NUL, which the
// binary sniff read as "not text", so the file opened in the hex view (issue #49).
describe("BOM-less UTF-16", () => {
  const wide = (text: string, be = false): ArrayBuffer => {
    const out = new Uint8Array(text.length * 2);
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      out[i * 2 + (be ? 1 : 0)] = code & 0xff;
      out[i * 2 + (be ? 0 : 1)] = code >> 8;
    }
    return out.buffer;
  };
  const csv = "name;total\r\nwidget;1 190,00\r\nbolt;70,00\r\n";

  it("is recognised in both byte orders", () => {
    expect(looksUtf16(wide(csv))).toBe("utf-16le");
    expect(looksUtf16(wide(csv, true))).toBe("utf-16be");
  });

  it("decodes as the text it is", () => {
    expect(decodeBytes(wide(csv)).text).toBe(csv);
    expect(decodeBytes(wide(csv, true)).text).toBe(csv);
    expect(decodeBytes(wide(csv)).encoding.label).toBe("utf-16le");
  });

  it("does not claim ordinary text, or real binary", () => {
    expect(looksUtf16(new TextEncoder().encode(csv).buffer)).toBeNull();
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(looksUtf16(png.buffer)).toBeNull();
  });

  it.each([
    ["Russian", "Привет, как дела? Это простой текст.\r\n"],
    ["Chinese", "你好,这是一个简单的文本文件。\r\n"],
    ["Japanese", "これは日本語のテキストです。\r\n"],
    ["Arabic", "مرحبا، هذا نص بسيط.\r\n"],
    ["Hindi", "नमस्ते, यह एक सरल पाठ है।\r\n"],
    ["Korean", "안녕하세요, 간단한 글입니다.\r\n"],
    ["emoji", "вечер 🎻 утро\r\n"],
  ])("is recognised in %s (issue #118)", (_name, line) => {
    // Short, and longer than the sample at an odd length of line, so characters are cut there.
    for (const text of [line.repeat(3), line.repeat(700)]) {
      for (const be of [false, true]) {
        expect(looksUtf16(wide(text, be))).toBe(be ? "utf-16be" : "utf-16le");
        expect(decodeBytes(wide(text, be)).text).toBe(text);
      }
    }
  });

  it("is recognised in a file of a few characters", () => {
    expect(looksUtf16(wide("hola"))).toBe("utf-16le");
    expect(looksUtf16(wide("hi\n", true))).toBe("utf-16be");
    expect(looksUtf16(new Uint8Array([1, 0, 2, 0, 3, 0]).buffer)).toBeNull(); // small numbers
    expect(looksUtf16(new Uint8Array([65, 0]).buffer)).toBeNull();
  });

  it("does not claim text in another encoding with NULs in it, or 16-bit data", () => {
    const bytes = (b: number[]) => new Uint8Array(b).buffer;
    const ascii = [...new TextEncoder().encode("a line of a log\n")];
    const gbk = [0xc4, 0xe3, 0xba, 0xc3, 0xa3, 0xac, 0xce, 0xc4, 0xbc, 0xfe]; // 你好,文件
    const sjis = [0x82, 0xb1, 0x82, 0xea, 0x83, 0x65, 0x93, 0xfa, 0x96, 0x7b];
    const cp1251 = [0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2, 0x2c, 0x20, 0xe4, 0xe0];
    for (const text of [ascii, gbk, sjis, cp1251]) {
      for (const gap of [[0], [0, 13, 10], [0, 0, 0]]) {
        expect(looksUtf16(bytes(Array.from({ length: 40 }, () => [...text, ...gap]).flat()))).toBeNull();
        expect(looksUtf16(bytes([...Array.from({ length: 9 }, () => text).flat(), ...gap, ...text]))).toBeNull();
      }
    }
    const pcm = Int16Array.from({ length: 2000 }, (_, i) => Math.round(9000 * Math.sin(i / 9)));
    expect(looksUtf16(pcm.buffer)).toBeNull();
    const ramp = Uint16Array.from({ length: 2000 }, (_, i) => i);
    expect(looksUtf16(ramp.buffer)).toBeNull();
  });
});

describe("edit and re-encode", () => {
  it.each(["utf-16le", "utf-16be", "utf-8"])("keeps %s byte order, BOM and supplementary characters", label => {
    for (const bom of [false, true]) {
      const text = "sample data here\r\n" + "🎻";
      const bytes = encodeText(text, { label, bom });
      const decoded = decodeBytes(bytes.buffer);
      expect(decoded.text).toBe(text);
      expect(decoded.encoding).toEqual({ label, bom });
      expect(encodeText(decoded.text, decoded.encoding)).toEqual(bytes);
      expect(new TextDecoder(label).decode(encodeText(text + "é", decoded.encoding))).toBe(text + "é");
    }
  });

  it.each([
    ["windows-1252", "€é", [128, 233]], ["windows-1251", "Я", [223]],
    ["iso-8859-15", "€", [164]], ["koi8-r", "я", [209]],
    ["shift_jis", "あ", [130, 160]], ["euc-jp", "あ", [164, 162]],
    ["gbk", "中", [214, 208]], ["big5", "中", [164, 164]],
  ] as const)("writes edited %s without replacing unrepresentable characters", (label, text, bytes) => {
    const d = decodeBytes(buf([...bytes]), label);
    expect(d.text).toBe(text);
    expect([...encodeText(text + "!", d.encoding)]).toEqual([...bytes, 33]);
    expect(() => encodeText(text + "🎻", d.encoding)).toThrow();
  });

  it("keeps a second BOM as content and flags malformed input", () => {
    const d = decodeBytes(buf([239,187,191,239,187,191,65]), "utf-8");
    expect(d.text).toBe("\ufeffA");
    expect(d.encoding.bom).toBe(true);
    const broken = decodeBytes(buf([255,254,1]));
    expect(broken.lossyOnSave).toBe(true);
    expect(() => encodeText(broken.text, broken.encoding)).toThrow();
  });
});
