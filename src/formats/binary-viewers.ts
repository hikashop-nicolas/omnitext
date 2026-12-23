import type { FormatDescriptor, FormatModule } from "../core/types";
import { textImpl } from "./_util";
import { GENERIC_ARCHIVE, GENERIC_BINARY, GENERIC_IMAGE, GENERIC_LARGE_TEXT, GENERIC_MEDIA } from "../core/generic-formats";

// Binary "viewer" formats: images and audio/video that the WebView can render natively.
// Each is a binary format whose native editor is the read-only image/media viewer. The
// document's MIME flows to the viewer (via the mount context) so it builds the right blob.
//
// SVG is intentionally NOT here: it has its own format module (formats/svg.ts) with the
// svgedit vector editor as native and the XML source a view switch away.

interface ViewerFormat {
  id: string;
  exts: string[];
  mime: string;
  viewer: "image" | "media" | "archive";
}

const VIEWER_FORMATS: ViewerFormat[] = [
  // Images (browser-renderable raster + vector-as-raster)
  { id: "png", exts: [".png", ".apng"], mime: "image/png", viewer: "image" },
  { id: "jpeg", exts: [".jpg", ".jpeg", ".jfif", ".pjpeg"], mime: "image/jpeg", viewer: "image" },
  { id: "gif", exts: [".gif"], mime: "image/gif", viewer: "image" },
  { id: "webp", exts: [".webp"], mime: "image/webp", viewer: "image" },
  { id: "avif", exts: [".avif"], mime: "image/avif", viewer: "image" },
  // Shown natively from Chrome/WebView 155; older WebViews get the viewer's "could not be displayed".
  { id: "jxl", exts: [".jxl"], mime: "image/jxl", viewer: "image" },
  { id: "bmp", exts: [".bmp"], mime: "image/bmp", viewer: "image" },
  { id: "icon", exts: [".ico"], mime: "image/x-icon", viewer: "image" },
  // Video. Chrome/WebView play more containers than commonly assumed (mkv shares the
  // WebM demuxer, mov/3gp are ISO-BMFF cousins); the ones the platform can't play get
  // the viewer's clear "not supported" message (and a remux attempt) instead of hex.
  { id: "mp4", exts: [".mp4", ".m4v"], mime: "video/mp4", viewer: "media" },
  { id: "webmv", exts: [".webm"], mime: "video/webm", viewer: "media" },
  { id: "ogv", exts: [".ogv"], mime: "video/ogg", viewer: "media" },
  { id: "mov", exts: [".mov"], mime: "video/quicktime", viewer: "media" },
  { id: "mkv", exts: [".mkv"], mime: "video/x-matroska", viewer: "media" },
  { id: "3gp", exts: [".3gp", ".3g2"], mime: "video/3gpp", viewer: "media" },
  { id: "mpegts", exts: [".mts", ".m2ts"], mime: "video/mp2t", viewer: "media" },
  { id: "avi", exts: [".avi"], mime: "video/x-msvideo", viewer: "media" },
  { id: "wmv", exts: [".wmv", ".asf"], mime: "video/x-ms-wmv", viewer: "media" },
  { id: "mpeg", exts: [".mpg", ".mpeg", ".mpe", ".vob", ".m2v"], mime: "video/mpeg", viewer: "media" },
  // Audio
  { id: "mp3", exts: [".mp3"], mime: "audio/mpeg", viewer: "media" },
  { id: "wav", exts: [".wav"], mime: "audio/wav", viewer: "media" },
  { id: "oga", exts: [".ogg", ".oga", ".opus"], mime: "audio/ogg", viewer: "media" },
  { id: "m4a", exts: [".m4a", ".m4b"], mime: "audio/mp4", viewer: "media" },
  { id: "aac", exts: [".aac"], mime: "audio/aac", viewer: "media" },
  // Known by content only: nothing here decodes AMR, so the list of supported formats must not offer it.
  { id: "amr", exts: [], mime: "audio/amr", viewer: "media" },
  { id: "flac", exts: [".flac"], mime: "audio/flac", viewer: "media" },
  { id: "weba", exts: [".weba"], mime: "audio/webm", viewer: "media" },
  { id: "mka", exts: [".mka"], mime: "audio/x-matroska", viewer: "media" },
  { id: "wma", exts: [".wma"], mime: "audio/x-ms-wma", viewer: "media" },
  // A playlist is text, but what it is for is playing: it opens as a queue in the media viewer,
  // which reads the file itself.
  { id: "playlist", exts: [".m3u", ".m3u8", ".pls", ".xspf", ".cue"], mime: "audio/x-mpegurl", viewer: "media" },
  // Archives (zip-based; docx/xlsx/odt/ods are also zips but have dedicated editors)
  { id: "zip", exts: [".zip"], mime: "application/zip", viewer: "archive" },
  { id: "jar", exts: [".jar"], mime: "application/java-archive", viewer: "archive" },
  { id: "cbz", exts: [".cbz"], mime: "application/vnd.comicbook+zip", viewer: "archive" },
  // tar / tar.gz / .tgz (.tar.gz is matched by full name in openBuffer, since the extension is .gz)
  { id: "tar", exts: [".tar", ".tgz"], mime: "application/x-tar", viewer: "archive" },
  // 7z / RAR / xz / bzip2 (+ tar wrapped in them) via libarchive-wasm. (This libarchive
  // build has no zstd/lz4, so those are intentionally not offered.)
  { id: "7z", exts: [".7z"], mime: "application/x-7z-compressed", viewer: "archive" },
  { id: "rar", exts: [".rar", ".cbr"], mime: "application/vnd.rar", viewer: "archive" },
  { id: "xz", exts: [".xz", ".txz"], mime: "application/x-xz", viewer: "archive" },
  { id: "bzip2", exts: [".bz2", ".tbz2", ".tbz"], mime: "application/x-bzip2", viewer: "archive" },
];

// Binary viewers do not transform content; the editor reads ctx.bytes directly.
const viewerModule = (): FormatModule => textImpl();

function descriptor(id: string, exts: string[], mime: string, viewer: string): FormatDescriptor {
  return {
    manifest: {
      kind: "format",
      id,
      extensions: exts,
      mimeTypes: [mime],
      binary: true,
      nativeEditor: viewer,
      // Images also offer the raster image editor (Filerobot) as an opt-in alternative in the
      // switcher; the read-only viewer stays the default (no defaultEditor override).
      viewAdapters: viewer === "image" ? ["image"] : undefined,
    },
    detect: () => 0,
    load: () => Promise.resolve(viewerModule()),
  };
}

/** Per-type image/media formats (nice labels + extension routing + "Open with"). */
export function makeViewerFormats(): FormatDescriptor[] {
  return VIEWER_FORMATS.map((f) => descriptor(f.id, f.exts, f.mime, f.viewer));
}

/**
 * Generic formats with no extensions, used for MIME-class routing when an extension is
 * unknown but the OS reports image/*, video/* or audio/*. Routed to explicitly by id.
 */
export { GENERIC_ARCHIVE, GENERIC_BINARY, GENERIC_IMAGE, GENERIC_LARGE_TEXT, GENERIC_MEDIA };
export function makeGenericViewerFormats(): FormatDescriptor[] {
  return [
    descriptor(GENERIC_IMAGE, [], "", "image"),
    descriptor(GENERIC_MEDIA, [], "", "media"),
    descriptor(GENERIC_ARCHIVE, [], "", "archive"),
    descriptor(GENERIC_BINARY, [], "", "binary"),
    descriptor(GENERIC_LARGE_TEXT, [], "text/plain", "largetext"),
  ];
}

export const VIEWER_FORMAT_TABLE = VIEWER_FORMATS;
