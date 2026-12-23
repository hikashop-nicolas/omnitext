import { detectArchiveKind, readArchiveAsync, writeArchiveAsync } from "../core/archive";
import type { ArchiveLock } from "../core/sevenzip";
import { gzipAsync } from "../core/zip";

/**
 * An edited entry as it goes back into its archive. A .gz entry was opened decompressed, as was
 * one that was gzip under another name (`wasGzip`), so it
 * is compressed again; .tar.gz/.tgz entries open as whole archives and stay compressed throughout.
 */
export async function entryBytes(path: string, data: Uint8Array, wasGzip = false): Promise<Uint8Array> {
  return wasGzip || (path.endsWith(".gz") && !path.endsWith(".tar.gz")) ? gzipAsync(new Uint8Array(data)) : new Uint8Array(data);
}

/**
 * Where a saved-back archive goes. On Android: over the archive's own document when it was opened
 * with a write grant, else to one the person picks ("ask"); in a browser: its file handle, else a download.
 */
export function archiveDestination(a: { parentHandle?: { createWritable?: unknown } | null; parentNativeUri?: string | null; parentNativeWritable?: boolean }, native: boolean): "original" | "ask" | "handle" | "download" {
  if (native) return a.parentNativeUri && a.parentNativeWritable ? "original" : "ask";
  return a.parentHandle?.createWritable ? "handle" : "download";
}

/** An export that produced nothing must never stand in for the entry or file it was meant to write. */
export const usableExport = (bytes: Uint8Array | null | undefined, binary: boolean): bytes is Uint8Array => !!bytes && (!binary || bytes.length > 0);

/**
 * The archive with the entry at `path` replaced, or added. Null when the archive cannot be
 * written (a RAR, say): going on would write a tar holding only this file over the original.
 */
export async function withEntry(archive: Uint8Array, path: string, data: Uint8Array, lock?: ArchiveLock): Promise<Uint8Array | null> {
  const kind = detectArchiveKind(archive);
  if (!kind) return null;
  // A password-protected archive goes through 7-Zip, and is written back with its password.
  const sz = lock ? await import("../core/sevenzip") : null;
  const entries = sz && lock ? await sz.extractWithPassword(archive, lock.password) : await readArchiveAsync(archive);
  const idx = entries.findIndex((e) => e.name === path);
  if (idx >= 0) entries[idx]!.data = data;
  else entries.push({ name: path, data });
  return sz && lock ? sz.writeSevenZip(entries, lock) : writeArchiveAsync(kind, entries);
}
