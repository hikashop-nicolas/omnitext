// Previous / next file of the set a document came from: the archive it was opened from, or the
// files dropped or picked together. A file opened alone has no siblings we can reach.
import { naturalCompare, relativePath } from "../core/media-handoff";
import type { FsHandle } from "./session";

/** An archive's files in listing order, each read only when it is stepped to. */
export interface ArchiveSiblings {
  kind: "archive";
  names: readonly string[];
  read(name: string): Promise<Uint8Array>;
  /** A large entry as a temporary file on disk rather than in memory. */
  open?(name: string): Promise<Uint8Array | Blob>;
  /** Entries saved back since the listing read the archive: these bytes win over read(). */
  written: Map<string, Uint8Array>;
}

/** Files that arrived together (a dropped folder, several picked files). */
export interface FileSiblings {
  kind: "files";
  names: readonly string[];
  files: readonly { file: File; handle: FsHandle | null }[];
}

export type SiblingSet = ArchiveSiblings | FileSiblings;

/** Where a document sits in its set. */
export interface SiblingLink {
  set: SiblingSet;
  at: number;
}

/** Files that came together, by their path in natural order (file2 before file10). */
export function fileOrder<P extends { file: File }>(picked: readonly P[]): P[] {
  return [...picked].sort((a, b) => naturalCompare(relativePath(a.file), relativePath(b.file)));
}

export function archiveSiblings(names: readonly string[], read: (name: string) => Promise<Uint8Array>, path: string, open?: (name: string) => Promise<Uint8Array | Blob>): SiblingLink | undefined {
  const at = names.indexOf(path);
  if (at < 0 || names.length < 2) return undefined;
  return { set: { kind: "archive", names, read, ...(open ? { open } : {}), written: new Map() }, at };
}

/** null for a single file: there is nothing to step to. */
export function fileSiblings(ordered: readonly { file: File; handle: FsHandle | null }[]): FileSiblings | null {
  if (ordered.length < 2) return null;
  return { kind: "files", names: ordered.map((p) => relativePath(p.file)), files: ordered };
}

/** The index one step away, or null past either end (no wrap-around). */
export function stepTarget(link: SiblingLink, delta: number): number | null {
  const to = link.at + delta;
  return to >= 0 && to < link.set.names.length ? to : null;
}

/** An entry's bytes, with what was saved back into the archive since it was listed. */
export function readSibling(set: ArchiveSiblings, name: string): Promise<Uint8Array | Blob> {
  const saved = set.written.get(name);
  return saved ? Promise.resolve(saved) : (set.open ?? set.read)(name);
}

/**
 * Leaving an edited file goes through the open flow's guard (keep it in Previous documents, or ask
 * when it cannot be kept); a clean one is simply replaced, so stepping does not pile up kept files.
 */
export async function guardedStep(dirty: boolean, keep: <T>(fn: () => Promise<T>) => Promise<T | undefined>, open: () => Promise<boolean>): Promise<boolean> {
  if (!dirty) return open();
  return (await keep(open)) ?? false;
}

/** True when the key event is the step shortcut (Ctrl/Cmd+Alt+[ or ]); its direction, else 0. */
export function stepKey(e: Pick<KeyboardEvent, "code" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey"> & { getModifierState?(k: string): boolean }): -1 | 0 | 1 {
  if (!e.altKey || !(e.ctrlKey || e.metaKey) || e.shiftKey) return 0;
  // AltGr reads as Ctrl+Alt on Windows, and types characters on many layouts.
  if (e.getModifierState?.("AltGraph")) return 0;
  return e.code === "BracketLeft" ? -1 : e.code === "BracketRight" ? 1 : 0;
}
