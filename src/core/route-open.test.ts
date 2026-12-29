// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { gzipSync, strToU8, zipSync } from "fflate";
import { createEngine } from "../app/modules";
import { decodeBytes, encodeText, TEXT_DECODE_MAX_BYTES } from "./encoding";
import { GENERIC_ARCHIVE, GENERIC_BINARY, GENERIC_IMAGE, GENERIC_LARGE_TEXT, GENERIC_MEDIA } from "./generic-formats";
import { isPlaylistFile, routeOpen, streamFormatFor, type OpenDecision } from "./route-open";

// The routing table against the formats the app really registers, in its order.
const formats = createEngine().formats;
const buf = (b: Uint8Array | string): ArrayBuffer => {
  const u = typeof b === "string" ? strToU8(b) : b;
  return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
};
const route = (b: Uint8Array | string, name: string, mime?: string): OpenDecision => routeOpen(buf(b), name, mime, formats);
const binaryId = (d: OpenDecision): string | null => (d.route.kind === "binary" ? d.route.formatId : null);

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1]);
const PDF = "%PDF-1.7\n%\xe2\xe3\xcf\xd3\n1 0 obj\n<<>>\nendobj\n";
const NULS = new Uint8Array(512).map((_, i) => (i % 3 ? 0 : 7));
// An OLE compound file whose directory holds a root entry and the named streams.
function ole(...streams: string[]): Uint8Array {
  const b = new Uint8Array(1024);
  b.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  ["Root Entry", ...streams].forEach((name, i) => {
    const at = 512 + i * 128;
    for (let c = 0; c < name.length; c++) b[at + c * 2] = name.charCodeAt(c);
    b[at + 64] = (name.length + 1) * 2;
    b[at + 66] = i ? 2 : 5;
  });
  return b;
}

describe("routeOpen", () => {
  it("sends the tar family to the archive viewer by full name, without the gzip name", () => {
    for (const name of ["a.tar", "a.tgz", "A.TAR.GZ"]) {
      expect(route(NULS, name, "application/x-tar")).toEqual({
        scorePdf: null,
        route: { kind: "binary", formatId: "tar", mime: "application/x-tar", keepGzipName: false },
      });
    }
  });

  it("decompresses a single .gz, with the rest of the table as the fallback", () => {
    const d = route(gzipSync(strToU8("{}")), "data.json.gz", "application/gzip");
    expect(d.scorePdf).toBeNull();
    expect(d.route.kind).toBe("gunzip");
    if (d.route.kind !== "gunzip") return;
    expect(d.route.innerName).toBe("data.json");
    expect(d.route.orElse.route.kind).toBe("binary");
  });

  it("decompresses gzip content whatever its name, but not twice what a format reads itself (issue #115)", () => {
    for (const name of ["0a1b2c.body", "blob", "page.txt"]) {
      const d = route(gzipSync(strToU8("<html></html>")), name, "application/octet-stream");
      expect(d.route).toMatchObject({ kind: "gunzip", innerName: name });
    }
    expect(route(new Uint8Array([0x1f, 0x8b, 8, 0, 1]), "blob").route.kind).toBe("binary");
    expect(route(gzipSync(strToU8("x")), "photo.png").route).toMatchObject({ kind: "binary" });
    expect(route(gzipSync(strToU8("x")), "a.tgz").route).toMatchObject({ kind: "binary", formatId: "tar" });
  });

  it("tries a .pdf as a score first, with the OS type, then the PDF format", () => {
    const d = route(PDF, "Score.PDF", "application/pdf");
    expect(d.scorePdf).toEqual({ mime: "application/pdf" });
    expect(binaryId(d)).toBe("pdf");
    expect(d.route.kind === "binary" && d.route.mime).toBe("application/pdf");
  });

  it("does not try a .pdf without a PDF header as a score", () => {
    expect(route(NULS, "broken.pdf").scorePdf).toBeNull();
  });

  it("sniffs a PDF behind a meaningless name and drops the OS type", () => {
    const d = route(PDF, "download.bin", "application/octet-stream");
    expect(d.scorePdf).toEqual({});
    expect(d.route).toEqual({ kind: "binary", formatId: "pdf", mime: undefined, keepGzipName: true });
  });

  it("opens a registered binary format by extension, keeping the gzip name", () => {
    const d = route(PNG, "photo.png", "image/png");
    expect(d.scorePdf).toBeNull();
    expect(d.route).toMatchObject({ kind: "binary", mime: "image/png", keepGzipName: true });
    expect(binaryId(d)).not.toBe(GENERIC_IMAGE);
  });

  it("opens binary bytes behind a text extension by content", () => {
    expect(binaryId(route(PNG, "notes.txt"))).toBe(binaryId(route(PNG, "photo.png")));
  });

  it("opens Word, Excel and Outlook binaries by their OLE streams (issue #76)", () => {
    expect(binaryId(route(ole("\x01CompObj", "WordDocument", "1Table"), "Ta.bara 2019docx"))).toBe("doc");
    expect(binaryId(route(ole("Workbook"), "export.bin"))).toBe("xls");
    expect(binaryId(route(ole("__substg1.0_0037001F"), "mail"))).toBe("msg");
    expect(binaryId(route(ole("Current User", "PowerPoint Document"), "slides"))).toBe("ppt");
  });

  it("lets the OS type pick a binary format the content did not reveal (issue #100)", () => {
    const docx = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    // A password-protected .docx is an OLE file with no Word stream: the Word reader reports why it fails.
    expect(binaryId(route(ole("EncryptionInfo", "EncryptedPackage"), "content", docx))).toBe("docx");
    expect(binaryId(route(NULS, "x.unknownext", "Application/MSWord; charset=binary"))).toBe("doc");
    // The content still wins over the type, and a known extension over both.
    expect(binaryId(route(ole("WordDocument"), "content", docx))).toBe("doc");
    expect(route("plain words\n", "notes.txt", docx).route).toEqual({ kind: "text" });
    expect(binaryId(route(NULS, "blob", "application/octet-stream"))).toBe(GENERIC_BINARY);
  });

  it("routes an unknown name by the OS type's class", () => {
    expect(binaryId(route(NULS, "x.unknownext", "image/x-thing"))).toBe(GENERIC_IMAGE);
    expect(binaryId(route(NULS, "x.unknownext", "video/x-thing"))).toBe(GENERIC_MEDIA);
    expect(binaryId(route(NULS, "x.unknownext", "audio/x-thing"))).toBe(GENERIC_MEDIA);
    expect(binaryId(route(NULS, "x.unknownext", "application/java-archive"))).toBe(GENERIC_ARCHIVE);
  });

  it("leaves an SVG by type to the text path", () => {
    expect(route("<svg xmlns='http://www.w3.org/2000/svg'/>", "drawing", "image/svg+xml").route).toEqual({ kind: "text" });
  });

  it("opens text under an unknown extension in the text editor, not the one for huge files", () => {
    expect(route("hello\n", "a.unknownext", "text/plain").route.kind).toBe("text");
    expect(binaryId(route(NULS, "a.unknownext", "text/plain"))).toBe(GENERIC_BINARY);
  });

  it("shows binary-looking content of unknown type in the hex view", () => {
    expect(route(NULS, "blob.unknownext").route).toEqual({ kind: "binary", formatId: GENERIC_BINARY, mime: undefined, keepGzipName: true });
  });

  it("opens a text file with a few stray NULs as text, and saves them back (issue #118)", () => {
    const line = "¿Qué tal? Mañana iré a la tienda.\r\n";
    const text = line.repeat(9) + "\0" + line.repeat(9) + "\0\0" + line;
    expect(route(text, "notas.txt", "text/plain").route.kind).toBe("text");
    const decoded = decodeBytes(buf(text));
    expect(decoded.text).toBe(text);
    expect(encodeText(decoded.text, decoded.encoding)).toEqual(strToU8(text));
    expect(route(text, "notas.unknownext", "text/plain").route.kind).toBe("text");
    // Without a text extension or type, or with NULs all over it, the hex view asks what it is.
    expect(binaryId(route(text, "notas.unknownext"))).toBe(GENERIC_BINARY);
    expect(binaryId(route("id\0name\0".repeat(50), "records.txt"))).toBe(GENERIC_BINARY);
    expect(binaryId(route(new Uint8Array(900), "wiped.txt"))).toBe(GENERIC_BINARY);
    expect(binaryId(route(NULS, "blob.txt"))).toBe(GENERIC_BINARY);
  });

  it("decodes UTF-16 text in spite of its NULs", () => {
    const le = new Uint8Array([0xff, 0xfe, ...Array.from(strToU8("hello world")).flatMap((c) => [c, 0])]);
    expect(route(le, "notes.unknownext").route).toEqual({ kind: "text" });
  });

  it("opens text too large for one string in the read-only large-text view", () => {
    const d = route(new Uint8Array(TEXT_DECODE_MAX_BYTES + 1).fill(0x61), "huge.log");
    expect(d.route).toEqual({ kind: "binary", formatId: GENERIC_LARGE_TEXT, mime: undefined, keepGzipName: true, tooLargeForText: true });
  });

  it("decodes ordinary text", () => {
    expect(route("# Title\n", "readme.md", "text/markdown")).toEqual({ scorePdf: null, route: { kind: "text" } });
  });
});

describe("streamFormatFor", () => {
  it("streams archives and media from the Blob", () => {
    expect(streamFormatFor(formats, "a.tar.gz")).toBe("tar");
    expect(streamFormatFor(formats, "a.zip")).toBe(formats.byExtension(".zip")[0]!.manifest.id);
    expect(streamFormatFor(formats, "x.unknownext", "application/zip")).toBe(GENERIC_ARCHIVE);
    expect(streamFormatFor(formats, "clip.mp4")).toBe(formats.byExtension(".mp4")[0]!.manifest.id);
    expect(streamFormatFor(formats, "x.unknownext", "video/mp4")).toBe(GENERIC_MEDIA);
  });

  it("reads everything else, a MIDI score included", () => {
    expect(streamFormatFor(formats, "song.mid", "audio/midi")).toBeNull();
    expect(streamFormatFor(formats, "readme.md", "text/markdown")).toBeNull();
    expect(streamFormatFor(formats, "doc.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")).toBeNull();
  });
});

it("zip bytes behind a .bin name sniff as their office format", () => {
  const docx = zipSync({ "[Content_Types].xml": strToU8('<Override ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'), "word/document.xml": strToU8("<w:document/>") });
  expect(binaryId(route(docx, "file.bin"))).toBe("docx");
});

it("tells a playlist file from the media it names", () => {
  for (const name of ["mix.m3u", "Mix.M3U8", "a.pls", "a.xspf", "album.cue"]) expect(isPlaylistFile(formats, name)).toBe(true);
  for (const name of ["song.mp3", "clip.mp4", "notes.txt"]) expect(isPlaylistFile(formats, name)).toBe(false);
});
