import { detectArchiveKind, readArchiveAsync, writeArchiveAsync } from "../core/archive";
import type { ArchiveLock } from "../core/sevenzip";
import { gzipAsync } from "../core/zip";

/**
 * An edited entry as it goes back into its archive. A .gz entry was opened decompressed, so it
 * is compressed again; .tar.gz/.tgz entries open as whole archives and stay compressed throughout.
 */
export async function entryBytes(path: string, data: Uint8Array): Promise<Uint8Array> {
  return path.endsWith(".gz") && !path.endsWith(".tar.gz") ? gzipAsync(new Uint8Array(data)) : new Uint8Array(data);
}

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
