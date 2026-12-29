// How a file opens: a pure decision from its name, OS type and bytes. The shell executes it.
import { isTraceArchive } from "traceview";
import { contentFormatFor } from "./sniff";
import { exceedsTextDecodeLimit, hasUtf16Bom, looksBinary, looksUtf16, textWithStrayNuls } from "./encoding";
import { GENERIC_ARCHIVE, GENERIC_BINARY, GENERIC_IMAGE, GENERIC_LARGE_TEXT, GENERIC_MEDIA } from "./generic-formats";
import type { FormatDescriptor, FormatRegistryReadonly } from "./types";


export type OpenRoute =
  /** A single gzip-compressed file: decompress, open the inner file, else follow orElse.
   *  innerName is the file's own name when only the content says it is gzip. */
  | { kind: "gunzip"; innerName: string; orElse: OpenDecision }
  /** Bytes for a binary format. keepGzipName: a .gz wrapper name rides along for Save. */
  | { kind: "binary"; formatId: string; mime?: string; keepGzipName: boolean; tooLargeForText?: boolean }
  /** Decode to text and detect the format from the content. */
  | { kind: "text" };

export interface OpenDecision {
  /** A PDF that may be an engraved score: try the score editor first, with this MIME type. */
  scorePdf: { mime?: string } | null;
  route: OpenRoute;
}

/** A registered binary format matching the filename's extension, else null. With the first
 *  bytes, a binary format that recognises them wins over another one sharing the extension. */
export function binaryFormatFor(formats: FormatRegistryReadonly, filename: string, head?: Uint8Array): FormatDescriptor | null {
  const dot = filename.lastIndexOf(".");
  if (dot < 0) return null;
  const all = formats.byExtension(filename.slice(dot));
  const sniffed = head ? all.find((f) => f.manifest.binary && f.sniffBytes?.(head)) : undefined;
  if (sniffed) return sniffed;
  const d = all[0];
  return d?.manifest.binary ? d : null;
}

/** A binary format listing this MIME type, for a name with no registered extension, else null. */
export function binaryFormatForMime(formats: FormatRegistryReadonly, filename: string, mime: string | undefined): FormatDescriptor | null {
  const m = mime?.split(";")[0]!.trim().toLowerCase();
  if (!m || m === "application/octet-stream") return null;
  const dot = filename.lastIndexOf(".");
  if (dot >= 0 && formats.byExtension(filename.slice(dot)).length > 0) return null;
  // Archives and media keep their generic viewers, which stream from the Blob. Large text goes by size.
  const ok = (f: FormatDescriptor) => f.manifest.binary && f.manifest.id !== GENERIC_LARGE_TEXT && f.manifest.nativeEditor !== "archive" && f.manifest.nativeEditor !== "media";
  return formats.list().find((f) => ok(f) && f.manifest.mimeTypes?.some((t) => t.toLowerCase() === m)) ?? null;
}

/** The archive format id for a file that can be listed without loading it all, or null.
 *  A bare single-file .gz is not an archive here: it is decompressed instead. */
export function archiveFormatForFile(formats: FormatRegistryReadonly, name: string, mime?: string): string | null {
  if (name.toLowerCase().endsWith(".tar.gz")) return "tar"; // the trailing extension is .gz
  const bin = binaryFormatFor(formats, name);
  if (bin && bin.manifest.nativeEditor === "archive") return bin.manifest.id;
  if (mime === "application/zip" || mime === "application/java-archive") return GENERIC_ARCHIVE;
  return null;
}

/** The media format id for a video/audio file, or null. Media plays straight from the Blob. */
export function mediaFormatForFile(formats: FormatRegistryReadonly, name: string, mime?: string): string | null {
  const bin = binaryFormatFor(formats, name);
  if (bin) return bin.manifest.nativeEditor === "media" ? bin.manifest.id : null; // .mid is audio/midi but a score
  const cls = (mime ?? "").split("/")[0];
  if (cls === "video" || cls === "audio") return GENERIC_MEDIA;
  return null;
}

/** The format a file on disk streams from its Blob (archives, media), or null to read its bytes. */
export function streamFormatFor(formats: FormatRegistryReadonly, name: string, mime?: string): string | null {
  return archiveFormatForFile(formats, name, mime) ?? mediaFormatForFile(formats, name, mime);
}

/** A playlist file names other media to play rather than being one. */
export function isPlaylistFile(formats: FormatRegistryReadonly, name: string): boolean {
  return binaryFormatFor(formats, name)?.manifest.id === "playlist" || /\.(m3u8?|pls|xspf|cue)$/i.test(name);
}

/** An archive of traces opens on one timeline: the trace archive format for it, else null. */
export async function traceArchiveFormat(formats: FormatRegistryReadonly, source: Blob, name: string): Promise<FormatDescriptor | null> {
  return (await isTraceArchive(source, name)) ? (formats.byId("tracearchive") ?? null) : null;
}

/** Gzip by content behind a name that says nothing of it, such as an app's cache file (issue #115).
 *  A format that reads its own gzip-compressed files keeps them. */
export function isUnnamedGzip(head: Uint8Array, filename: string, formats: FormatRegistryReadonly): boolean {
  if (head.length < 18 || head[0] !== 0x1f || head[1] !== 0x8b || head[2] !== 8 || head[3]! > 31) return false;
  return !/\.t?gz$/i.test(filename) && !binaryFormatFor(formats, filename, head.subarray(0, 16)) && !contentFormatFor(head, filename, formats);
}

const isPdf = (b: Uint8Array): boolean => b.length >= 5 && String.fromCharCode(...b.subarray(0, 5)) === "%PDF-";

/** Decide how a file read into memory opens. */
export function routeOpen(buffer: ArrayBuffer, filename: string, mime: string | undefined, formats: FormatRegistryReadonly): OpenDecision {
  const lower = filename.toLowerCase();
  // tar family, gzip-wrapped too: by full name, since .tar.gz's trailing extension is .gz.
  if (lower.endsWith(".tar") || lower.endsWith(".tgz") || lower.endsWith(".tar.gz")) {
    return { scorePdf: null, route: { kind: "binary", formatId: "tar", mime, keepGzipName: false } };
  }
  const rest = routeBytes(buffer, filename, mime, formats);
  if (lower.endsWith(".gz")) return { scorePdf: null, route: { kind: "gunzip", innerName: filename.slice(0, -3), orElse: rest } };
  if (isUnnamedGzip(new Uint8Array(buffer), filename, formats)) return { scorePdf: null, route: { kind: "gunzip", innerName: filename, orElse: rest } };
  return rest;
}

function routeBytes(buffer: ArrayBuffer, filename: string, mime: string | undefined, formats: FormatRegistryReadonly): OpenDecision {
  const bytes = new Uint8Array(buffer);
  const binary = (formatId: string, m: string | undefined, extra: { tooLargeForText?: boolean } = {}): OpenRoute => ({ kind: "binary", formatId, mime: m, keepGzipName: true, ...extra });
  // A PDF engraved by notation software opens as the score it is, not as a PDF.
  const scoreByName = filename.toLowerCase().endsWith(".pdf") && isPdf(bytes) ? { mime } : null;
  // A registered binary format by extension (image/media/office/pdf) wins.
  const bin = binaryFormatFor(formats, filename, bytes.subarray(0, 16));
  if (bin) return { scorePdf: scoreByName, route: binary(bin.manifest.id, mime) };
  // The name says nothing (.bin, none, unknown) or binary bytes sit behind a text extension: go by content.
  const sniffed = contentFormatFor(bytes, filename, formats);
  if (sniffed) {
    const id = sniffed.manifest.id;
    // No mime: the OS type (often octet-stream) misled us, so the format supplies its own.
    return { scorePdf: scoreByName ?? (id === "pdf" && isPdf(bytes) ? {} : null), route: binary(id, undefined) };
  }
  // An unknown name whose OS type names a binary format: that format reads it, or reports why not (issue #100).
  const byMime = binaryFormatForMime(formats, filename, mime);
  if (byMime) return { scorePdf: scoreByName, route: binary(byMime.manifest.id, mime) };
  // No extension match, but the OS told us the type: route by MIME class. SVG is editable XML.
  const cls = mime?.split("/")[0];
  const generic =
    mime === "image/svg+xml" ? null
    : mime === "application/zip" || mime === "application/java-archive" ? GENERIC_ARCHIVE
    : cls === "image" ? GENERIC_IMAGE
    : cls === "video" || cls === "audio" ? GENERIC_MEDIA
    : null;
  if (generic) return { scorePdf: scoreByName, route: binary(generic, mime) };
  // Binary-looking content of unknown type: the hex view, not garbage text. A UTF-16 BOM or
  // UTF-16 shape overrides the sniff, since that text is full of NULs, and so does a text name or type
  // over readable text with a few stray ones.
  const dot = filename.lastIndexOf(".");
  const textName = cls === "text" || (dot >= 0 && formats.byExtension(filename.slice(dot)).length > 0);
  if (!hasUtf16Bom(buffer) && !looksUtf16(buffer) && looksBinary(buffer) && !(textName && textWithStrayNuls(buffer))) return { scorePdf: scoreByName, route: binary(GENERIC_BINARY, mime) };
  // Too large for one string: read-only text, built in pieces.
  if (exceedsTextDecodeLimit(buffer.byteLength)) return { scorePdf: scoreByName, route: binary(GENERIC_LARGE_TEXT, mime, { tooLargeForText: true }) };
  return { scorePdf: scoreByName, route: { kind: "text" } };
}
