import { decodeBytes, editableTextLimit, hasUtf16Bom, looksBinary, looksUtf16 } from "../core/encoding";
import { GENERIC_LARGE_TEXT } from "../core/generic-formats";
import type { PieceEdits } from "../core/piece-doc";
import { binaryFormatFor, isUnnamedGzip, routeOpen, streamFormatFor, type OpenDecision } from "../core/route-open";
import type { DocSnapshot } from "../core/session-store";
import { canSpool, spoolStream, SpoolSpaceError } from "../core/spool";
import type { FormatRegistryReadonly } from "../core/types";
import { gunzipAsync } from "../core/zip";
import { pdfScoreXml } from "../editors/score-pdf";
import { sheetExportFormatFor } from "../formats/sheet-export";
import type { ParkedDoc } from "./doc-list";
import type { FsHandle, MountOpts, SessionLinks } from "./session";
import { state } from "./state";
import { unlockOnOpen } from "./unlock";

/** What turning a file into a mounted document needs from the app, passed in so it can be tested. */
export interface FileOpenDeps {
  formats: FormatRegistryReadonly;
  mountDoc(opts: MountOpts): Promise<boolean>;
  /** A kept copy of this Android document with unsaved changes (see DocList.dirtyCopy). */
  dirtyCopy(nativeUri: string | null | undefined): ParkedDoc | undefined;
  switchToDoc(id: string): Promise<void>;
  /** Edits a crash left behind for a large file of this name and size. */
  pendingEdits(filename: string, size: number): Promise<DocSnapshot | undefined>;
  /** Opening a fresh file clears the Back trail. */
  newNavRoot(): void;
  loading: { begin(name: string | null): void; end(): void };
  isNative(): boolean;
  setStatus(message: string): void;
  error(message: string): void;
  warn(message: string): void;
  formatSize(mb: number | undefined): string;
  t(key: string, vars?: Record<string, string>): string;
}

export function fileOpener(deps: FileOpenDeps) {
  // Open a File from disk. Archives and media stream from the Blob (listed / played on demand
  // without loading the whole file); everything else reads its bytes as before.
  // False when a later open superseded this one (see mountDoc).
  async function openLocalFile(file: File, scheme: string, handle: FsHandle | null, links?: SessionLinks, buffer?: ArrayBuffer): Promise<boolean> {
    // The same Android document with unsaved edits: show that copy rather than a second one.
    // Opened again with write access, that copy can now save in place.
    const reused = (): true => {
      const s = state.session;
      if (links?.nativeWritable && s && s.nativeUri === links.nativeUri) s.nativeWritable = true;
      return true;
    };
    if (links?.nativeUri && state.session?.dirty && state.session.nativeUri === links.nativeUri) return reused();
    const kept = deps.dirtyCopy(links?.nativeUri);
    if (kept) {
      await deps.switchToDoc(kept.id);
      return reused();
    }
    const streamFormat = streamFormatFor(deps.formats, file.name, file.type);
    if (streamFormat) {
      return deps.mountDoc({
        blob: file,
        binary: true,
        formatId: streamFormat,
        filename: file.name,
        encoding: { label: "binary", bom: false },
        uri: `${scheme}://${file.name}`,
        fileHandle: handle,
        mime: file.type || undefined,
        links,
      });
    }
    // A .gz that unpacks past what memory can hold is unpacked to a temporary file instead.
    const unpacked = buffer ? null : await gunzipToDisk(file);
    if (unpacked === "stop") return false;
    // Never saved in place: that would write the unpacked content over the compressed file.
    if (unpacked) return openLocalFile(unpacked, scheme, null, links && { ...links, nativeWritable: false });
    // Text too large to edit here: shown read-only, read from the file where it is shown.
    if (!buffer && file.size > editableTextLimit(deps.isNative())) {
      const head = await file.slice(0, 65536).arrayBuffer();
      const text = hasUtf16Bom(head) || looksUtf16(head) || !looksBinary(head);
      if (text && !binaryFormatFor(deps.formats, file.name, new Uint8Array(head))) {
        // Edits a crash left behind for this file (Android could not reopen it at the time).
        const pending = deps.isNative() && !links?.archive ? await deps.pendingEdits(file.name, file.size).catch(() => undefined) : undefined;
        const restore = pending ? (({ modified: _copyTime, ...rest }) => rest)(pending.edits as PieceEdits) : null;
        const mounted = await deps.mountDoc({
          blob: file,
          binary: true,
          formatId: GENERIC_LARGE_TEXT,
          filename: file.name,
          encoding: { label: "binary", bom: false },
          uri: `${scheme}://${file.name}`,
          fileHandle: handle,
          mime: file.type || undefined,
          links,
          ...(pending && restore ? { recovered: true, sessionId: pending.id, restoreEdits: restore } : {}),
        });
        if (mounted && !pending && links?.archive) deps.setStatus(deps.t("status.tooLargeForText"));
        return mounted;
      }
    }
    return openBuffer(buffer ?? await file.arrayBuffer(), file.name, scheme, handle, file.type, null, links);
  }

  /** A large single-file .gz whose content would not fit in memory, unpacked to disk; null to read
   *  it the usual way, "stop" when there is not enough storage (already said). */
  async function gunzipToDisk(file: File): Promise<File | "stop" | null> {
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".tar.gz") || file.size < 16 * 1024 * 1024) return null;
    if (typeof DecompressionStream !== "function" || !canSpool()) return null;
    const head = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
    if (head[0] !== 0x1f || head[1] !== 0x8b) return null;
    const named = lower.endsWith(".gz");
    if (!named && !isUnnamedGzip(head, file.name, deps.formats)) return null;
    // The trailer holds the unpacked size modulo 4 GiB: smaller than the file means it wrapped.
    const tail = new DataView(await file.slice(file.size - 4).arrayBuffer());
    const isize = tail.getUint32(0, true);
    const wrapped = isize < file.size;
    if (!wrapped && isize <= editableTextLimit(deps.isNative())) return null;
    try {
      return await spoolStream(file.stream().pipeThrough(new DecompressionStream("gzip")), named ? file.name.slice(0, -3) : file.name, wrapped ? file.size * 4 : isize);
    } catch (e) {
      if (e instanceof SpoolSpaceError) {
        deps.error(deps.t("archive.noSpace", { name: file.name, size: deps.formatSize(e.needed / 1e6) }));
        return "stop";
      }
      console.error("unpacking to disk failed", e);
      return null;
    }
  }

  /** Opens a score PDF in the score editor (mountDoc's result); null (with a notice when reading
   *  failed) when it is not one. */
  async function openScorePdf(buffer: ArrayBuffer, filename: string, scheme: string, handle: FsHandle | null, mime?: string, links?: SessionLinks): Promise<boolean | null> {
    const bytes = new Uint8Array(buffer);
    // The light sniff first: the full library is 2 MB, and most PDFs are not scores.
    const sniff = await import("scoredit/sniff").catch(() => null);
    if (!sniff?.isScorePdf(bytes)) return null;
    deps.loading.begin(filename);
    let xml: string;
    try {
      const scoredit = await import("scoredit");
      xml = new XMLSerializer().serializeToString(await scoredit.readPdfScore(bytes));
    } catch (e) {
      console.error("score PDF not read", e);
      deps.loading.end();
      deps.warn(deps.t("notify.scorePdfFallback"));
      return null;
    }
    pdfScoreXml.set(buffer, xml);
    return deps.mountDoc({ bytes, binary: true, formatId: "score-pdf", filename, encoding: { label: "binary", bom: false }, uri: `${scheme}://${filename}`, fileHandle: handle, mime, links });
  }

  async function openBuffer(
    buffer: ArrayBuffer,
    filename: string,
    scheme: string,
    handle: FsHandle | null,
    mime?: string,
    gzipName: string | null = null,
    links?: SessionLinks,
  ): Promise<boolean> {
    // Opening a fresh file (anything but drilling into an archive entry) is a new nav root.
    if (scheme !== "archive") {
      deps.newNavRoot();
    }
    return runOpenDecision(routeOpen(buffer, filename, mime, deps.formats), { buffer, filename, scheme, handle, gzipName, links });
  }

  /** Carries out routeOpen's decision. */
  async function runOpenDecision(
    decision: OpenDecision,
    src: { buffer: ArrayBuffer; filename: string; scheme: string; handle: FsHandle | null; gzipName: string | null; links?: SessionLinks | undefined },
  ): Promise<boolean> {
    const { buffer, filename, scheme, handle, gzipName, links } = src;
    if (decision.scorePdf) {
      const score = await openScorePdf(buffer, filename, scheme, handle, decision.scorePdf.mime, links);
      if (score !== null) return score;
    }
    const route = decision.route;
    if (route.kind === "gunzip") {
      // foo.json.gz opens as foo.json; the wrapper name and handle ride along so Save re-compresses.
      const named = route.innerName !== filename;
      // Unpacked by content once already: Save could not put a second layer back.
      if (!named && gzipName) return runOpenDecision(route.orElse, src);
      let inner: Uint8Array;
      try {
        inner = await gunzipAsync(new Uint8Array(buffer));
      } catch (e) {
        console.error("gunzip failed", e);
        if (named) deps.warn(deps.t("notify.gzipCorrupt"));
        return runOpenDecision(route.orElse, src);
      }
      try {
        const innerBuf = inner.buffer.slice(inner.byteOffset, inner.byteOffset + inner.byteLength) as ArrayBuffer;
        return await openBuffer(innerBuf, route.innerName, scheme, handle, undefined, filename, links);
      } catch (e) {
        console.error("gunzip failed", e);
        return runOpenDecision(route.orElse, src);
      }
    }
    if (route.kind === "binary") {
      let bytes: Uint8Array = new Uint8Array(buffer);
      let opened = links;
      const lock = await unlockOnOpen(bytes, filename, { error: (m) => deps.error(m), status: deps.setStatus });
      if (lock.kind === "stop") return false;
      if (lock.kind === "unlocked") {
        bytes = lock.bytes;
        opened = { ...links, lock: lock.lock };
      }
      const mounted = await deps.mountDoc({
        bytes,
        binary: true,
        formatId: route.formatId,
        filename,
        encoding: { label: "binary", bom: false },
        uri: `${scheme}://${filename}`,
        fileHandle: handle,
        mime: route.mime,
        gzipName: route.keepGzipName ? gzipName : null,
        links: opened,
      });
      if (mounted && route.tooLargeForText && opened?.archive) deps.setStatus(deps.t("status.tooLargeForText"));
      return mounted;
    }
    const decoded = decodeBytes(buffer);
    // A spreadsheet saved as XML or a web page opens in the sheet editor; other XML and pages as before.
    const sheetExport = await sheetExportFormatFor(new Uint8Array(buffer), filename, (ext) => deps.formats.byExtension(ext).length > 0);
    const mounted = await deps.mountDoc({
      text: decoded.text,
      formatId: sheetExport,
      filename,
      encoding: decoded.encoding,
      uri: `${scheme}://${filename}`,
      fileHandle: handle,
      gzipName,
      srcBytes: buffer,
      links,
    });
    if (mounted && decoded.lossyOnSave) deps.setStatus(deps.t("status.encodingUtf8"));
    return mounted;
  }

  return { openLocalFile, openBuffer };
}
