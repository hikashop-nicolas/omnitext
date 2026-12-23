// Content sniffing for files whose name or MIME type says nothing useful (.bin, no extension,
// application/octet-stream). Returns a registered format id, or null to keep today's routing.
import { unzipSync } from "fflate";
import { looksBinary } from "./encoding";
import { ctraceStart, isFxt, looksLikePerfetto, sniffProfileBytes } from "traceview";
import type { FormatDescriptor, FormatRegistryReadonly } from "./types";

const ascii = (b: Uint8Array, from: number, len: number): string =>
  String.fromCharCode(...b.subarray(from, Math.min(b.length, from + len)));

const starts = (b: Uint8Array, sig: number[], at = 0): boolean =>
  b.length >= at + sig.length && sig.every((v, i) => b[at + i] === v);

/** Portable Markdown is text whose first line is `%PMD-<version>`; the binary PageMaker .pmd never starts so. */
export const isPmdText = (sample: string): boolean => /^\uFEFF?%PMD-\d+\.\d+[ \t]*\r?(\n|$)/.test(sample);

/** Which metafile these bytes are, from the header: placeable or plain WMF, or EMF. */
export function metafileKind(b: Uint8Array): "wmf" | "emf" | null {
  if (b.length < 18) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (dv.getUint32(0, true) === 0x9ac6cdd7) return "wmf";
  if (b.length >= 44 && dv.getUint32(0, true) === 1 && dv.getUint32(40, true) === 0x464d4520) return "emf";
  // Plain WMF METAHEADER: type 1 (memory) or 2 (disk), 9-word header, version 1.0 or 3.0.
  const type = dv.getUint16(0, true);
  const version = dv.getUint16(4, true);
  if ((type === 1 || type === 2) && dv.getUint16(2, true) === 9 && (version === 0x100 || version === 0x300)) return "wmf";
  return null;
}

/** Format id recognised from the first bytes alone (no zip inspection). */
export function sniffHead(b: Uint8Array): string | null {
  if (b.length < 4) return null;
  const s4 = ascii(b, 0, 4);
  if (starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (starts(b, [0xff, 0xd8, 0xff])) return "jpeg";
  if (/^GIF8[79]a/.test(ascii(b, 0, 6))) return "gif";
  if (s4 === "RIFF") {
    const kind = ascii(b, 8, 4);
    if (kind === "WEBP") return "webp";
    if (kind === "WAVE") return "wav";
    if (kind === "AVI ") return "avi";
  }
  if (starts(b, [0xff, 0x0a]) || starts(b, [0, 0, 0, 0x0c, 0x4a, 0x58, 0x4c, 0x20])) return "jxl";
  if (ascii(b, 4, 4) === "ftyp") return ftyp(ascii(b, 8, 4));
  if (s4 === "II*\0" || s4 === "MM\0*") return "tiff";
  if (s4 === "8BPS") return "psd";
  const meta = metafileKind(b);
  if (meta) return meta;
  if (starts(b, [0x03, 0xd9, 0xa2, 0x9a, 0x67, 0xfb, 0x4b, 0xb5])) return "kdbx";
  if (ascii(b, 0, 2) === "BM" && b.length >= 10 && b[6] === 0 && b[7] === 0 && b[8] === 0 && b[9] === 0) return "bmp";
  if (starts(b, [0, 0, 1, 0]) && b.length >= 10 && b[4]! > 0 && b[9] === 0) return "icon";
  if (s4 === "OggS") return "oga";
  if (s4 === "fLaC") return "flac";
  if (ascii(b, 0, 3) === "ID3") return "mp3";
  if (/^#!AMR(-WB)?(_MC1\.0)?\n/.test(ascii(b, 0, 16))) return "amr";
  if (s4 === "MThd") return "midi";
  if (starts(b, [0x1a, 0x45, 0xdf, 0xa3])) return ascii(b, 0, 64).includes("webm") ? "webmv" : "mkv";
  if (starts(b, [0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11])) return "wmv";
  if (starts(b, [0, 0, 1, 0xba]) || starts(b, [0, 0, 1, 0xb3])) return "mpeg";
  // MPEG transport stream: a sync byte every 188 bytes, or 192 in .m2ts. Shares .mts and .ts with TypeScript.
  if ([[0, 188], [4, 192]].some(([at, step]) => [0, 1, 2].every((i) => b[at! + i * step!] === 0x47))) return "mpegts";
  if (ascii(b, 0, 16) === "SQLite format 3\0") return "sqlite";
  if (s4 === "PAR1") return "parquet";
  if (ascii(b, 0, 6) === "ARROW1") return "arrow";
  if (ascii(b, 128, 4) === "DICM") return "dicom";
  if (ascii(b, 60, 8) === "BOOKMOBI") return "ebook";
  if (ascii(b, 0, 5) === "{\\rtf") return "rtf";
  if (isPmdText(ascii(b, 0, 32))) return "pmd";
  if (/^AC10\d\d/.test(ascii(b, 0, 6))) return "dwg";
  if (s4 === "glTF") return "model3d";
  if (starts(b, [0, 0, 0x27, 0x0a]) && starts(b, [0xe8, 0x03, 0, 0], 28)) return "shp";
  if (s4 === "OTTO" || s4 === "true" || s4 === "wOFF" || starts(b, [0, 1, 0, 0, 0])) return "font";
  if (/^d\d+:(announce|info|created|comment|url-list)/.test(ascii(b, 0, 24))) return "torrent";
  if (starts(b, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return "7z";
  if (ascii(b, 0, 4) === "Rar!") return "rar";
  if (starts(b, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0])) return "xz";
  if (/^BZh[1-9]/.test(ascii(b, 0, 4))) return "bzip2";
  if (ascii(b, 257, 5) === "ustar") return "tar";
  if (isFxt(b)) return "fuchsia";
  if (ctraceStart(b) >= 0) return "ctrace";
  if (looksLikePerfetto(b)) return "perfetto";
  const profile = sniffProfileBytes(b);
  if (profile) return profile;
  // PDF readers accept junk before the header, up to 1 KiB.
  if (/%PDF-\d\.\d/.test(ascii(b, 0, 1024))) return "pdf";
  return null;
}

const MP3_KBPS = [
  [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], // MPEG 1
  [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160], // MPEG 2 and 2.5
];
const MP3_HZ = [[11025, 12000, 8000], [], [22050, 24000, 16000], [44100, 48000, 32000]]; // by version bits

/** Length of the MP3 (MPEG layer III) frame whose header is at `at`, or 0 when there is none. */
function mp3Frame(b: Uint8Array, at: number): number {
  if (b[at] !== 0xff || (b[at + 1]! & 0xe6) !== 0xe2) return 0;
  const version = (b[at + 1]! >> 3) & 3;
  const kbps = MP3_KBPS[version === 3 ? 0 : 1]![b[at + 2]! >> 4];
  const hz = MP3_HZ[version]![(b[at + 2]! >> 2) & 3];
  if (!kbps || !hz) return 0;
  return Math.floor(((version === 3 ? 144 : 72) * kbps * 1000) / hz) + ((b[at + 2]! >> 1) & 1);
}

/** Length of the raw AAC (ADTS) frame whose header is at `at`, or 0 when there is none. */
function adtsFrame(b: Uint8Array, at: number): number {
  if (b[at] !== 0xff || (b[at + 1]! & 0xf6) !== 0xf0 || ((b[at + 2]! >> 2) & 15) > 12) return 0;
  const length = ((b[at + 3]! & 3) << 11) | (b[at + 4]! << 3) | (b[at + 5]! >> 5);
  return length > 7 ? length : 0;
}

/** MP3 without an ID3 tag, or raw AAC. Two bytes prove little, so each frame must lead to the next. */
function sniffAudioFrames(b: Uint8Array): string | null {
  for (const [id, frame] of [["mp3", mp3Frame], ["aac", adtsFrame]] as const) {
    let at = 0;
    let n = 0;
    for (let len; n < 4 && at + 7 <= b.length && (len = frame(b, at)); n++) at += len;
    if (n === 4) return id;
  }
  return null;
}

/** How far into a file to look for marker-less Perfetto packets, which can be large. */
const PERFETTO_SCAN = 2 << 20;

// ISO base media brands (HEIF images, MP4/MOV/3GP video, M4A audio).
function ftyp(brand: string): string | null {
  if (brand === "avif" || brand === "avis") return "avif";
  if (["heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1"].includes(brand)) return "heic";
  if (brand === "qt  ") return "mov";
  if (brand.startsWith("3g")) return "3gp";
  if (brand === "M4A " || brand === "M4B ") return "m4a";
  return "mp4";
}

const ZIP_MIMETYPES: Record<string, string> = {
  "application/vnd.oasis.opendocument.text": "odt",
  "application/vnd.oasis.opendocument.spreadsheet": "ods",
  "application/vnd.oasis.opendocument.presentation": "odp",
  "application/vnd.oasis.opendocument.presentation-template": "odp",
  "application/epub+zip": "epub",
  "application/vnd.recordare.musicxml": "mxl",
};

/** Which zip-based format a zip is, from its entry names; only tiny entries are inflated. */
export function sniffZip(bytes: Uint8Array): string {
  const names: string[] = [];
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        names.push(f.name);
        return (f.name === "mimetype" || f.name === "[Content_Types].xml") && f.originalSize < 1 << 20;
      },
    });
  } catch {
    return "zip";
  }
  const dec = (n: string) => (files[n] ? new TextDecoder().decode(files[n]) : "");
  const mimetype = dec("mimetype").trim();
  if (ZIP_MIMETYPES[mimetype]) return ZIP_MIMETYPES[mimetype];
  const types = dec("[Content_Types].xml");
  if (types) {
    if (/wordprocessingml\.(document|template)\.main|ms-word\.(document|template)\.macroEnabled/.test(types)) return "docx";
    if (/spreadsheetml\.(sheet|template)\.main|ms-excel\.(sheet|template|sheet\.binary)\.macroEnabled/.test(types)) return "xlsx";
    if (/presentationml\.(presentation|slideshow|template)\.main|ms-powerpoint\.(presentation|slideshow|template)\.macroEnabled/.test(types)) return "pptx";
  }
  if (names.some((n) => /(^|\/)[^/]+\.Report\/definition\.pbir$/i.test(n))) return "pbix";
  if (names.includes("Version") && (names.includes("DataModelSchema") || names.includes("DataModel") || names.some((n) => /^Report\/(Layout$|definition\/)/.test(n)))) return "pbix";
  if (names.includes("pass.json") && names.includes("manifest.json")) return "pkpass";
  if (names.some((n) => /^[^/]+\.mscx$/i.test(n))) return "mscz";
  if (names.some((n) => /^[^/]+\.kml$/i.test(n))) return "kmz";
  if (names.includes("META-INF/MANIFEST.MF")) return "jar";
  return "zip";
}

const OLE_STREAMS: [RegExp, string][] = [
  [/^WordDocument$/, "doc"],
  [/^(Workbook|Book)$/, "xls"],
  [/^__substg1\.0_/, "msg"],
  [/^PowerPoint Document$/, "ppt"],
];

/** Which Office binary an OLE compound file is, from its directory entry names (issue #76). */
export function sniffOle(b: Uint8Array): string | null {
  // Directory entries are 128 bytes on 128-byte boundaries past the 512-byte header.
  for (let at = 512; at + 128 <= b.length; at += 128) {
    const len = b[at + 64]! | (b[at + 65]! << 8);
    const type = b[at + 66]!;
    if (len < 4 || len > 64 || len % 2 || (type !== 1 && type !== 2 && type !== 5)) continue;
    let name = "";
    for (let i = 0; i < len - 2; i += 2) name += String.fromCharCode(b[at + i]! | (b[at + i + 1]! << 8));
    if (b[at + len - 2] !== 0 || b[at + len - 1] !== 0) continue;
    for (const [re, id] of OLE_STREAMS) if (re.test(name)) return id;
  }
  return null;
}

/** Format id from the content: magic number on the head, then zip entries when it starts with PK. */
export function sniffFormat(bytes: Uint8Array): string | null {
  if (starts(bytes, [0x50, 0x4b, 0x03, 0x04]) || starts(bytes, [0x50, 0x4b, 0x05, 0x06])) return sniffZip(bytes);
  if (starts(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return sniffOle(bytes);
  const audio = sniffAudioFrames(bytes.subarray(0, 32768));
  if (audio) return audio;
  return sniffHead(bytes.subarray(0, 4096)) ?? (looksLikePerfetto(bytes.subarray(0, PERFETTO_SCAN), bytes.length <= PERFETTO_SCAN) ? "perfetto" : null);
}

/** The binary format to open by content: only when the extension is unknown or binary bytes sit behind a text one. */
export function contentFormatFor(bytes: Uint8Array, filename: string, formats: FormatRegistryReadonly): FormatDescriptor | null {
  const dot = filename.lastIndexOf(".");
  const knownExt = dot >= 0 && formats.byExtension(filename.slice(dot)).length > 0;
  if (knownExt && !looksBinary(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + Math.min(bytes.byteLength, 8192)) as ArrayBuffer)) return null;
  const id = sniffFormat(bytes);
  const d = id ? formats.byId(id) : undefined;
  return d?.manifest.binary ? d : null;
}
