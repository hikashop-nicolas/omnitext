/** A new name for an open document. A file opened from .gz stays compressed while the name keeps .gz,
 *  and one that was compressed without saying so in its name stays compressed. */
export function renamed(name: string, gzipName: string | null): { filename: string; gzipName: string | null } {
  if (gzipName === null) return { filename: name, gzipName: null };
  if (!gzipName.toLowerCase().endsWith(".gz") && !name.toLowerCase().endsWith(".gz")) return { filename: name, gzipName: name };
  return name.toLowerCase().endsWith(".gz") ? { filename: name.slice(0, -3), gzipName: name } : { filename: name, gzipName: null };
}
