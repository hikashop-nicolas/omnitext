/** A new name for an open document. A file opened from .gz stays compressed while the name keeps .gz. */
export function renamed(name: string, gzipName: string | null): { filename: string; gzipName: string | null } {
  if (gzipName === null) return { filename: name, gzipName: null };
  return name.toLowerCase().endsWith(".gz") ? { filename: name.slice(0, -3), gzipName: name } : { filename: name, gzipName: null };
}
