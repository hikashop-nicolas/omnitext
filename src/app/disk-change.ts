// Notices a file changed on disk by another app (a sync client, another editor) since it was
// opened or last saved here, so Save does not silently write over it. One stat per Save.

/** What a cheap stat says about a file. `modified` is null when the platform does not tell. */
export interface DiskStamp {
  size: number;
  modified: number | null;
}

/** The same file as far as size and, when both are known, modification time say. */
export function sameStamp(a: DiskStamp, b: DiskStamp): boolean {
  return a.size === b.size && (a.modified === null || b.modified === null || a.modified === b.modified);
}

export interface DiskTarget {
  id: string;
  filename: string | null;
}

export interface DiskWatchDeps<T extends DiskTarget> {
  /** The file's stamp now, or null when it cannot be read (no file, or no way to ask). */
  stat(target: T): Promise<DiskStamp | null>;
  /** The changed-file question: a copy, an overwrite, or null for cancel. */
  ask(name: string): Promise<"copy" | "overwrite" | null>;
}

export function diskWatch<T extends DiskTarget>(deps: DiskWatchDeps<T>) {
  // Per document (session id): the stamp from when it was opened or last written here.
  const known = new Map<string, Promise<DiskStamp | null>>();
  // Per document: the changed file already pointed out, so a return does not repeat it.
  const warned = new Map<string, DiskStamp>();

  /** Take the stamp now, as the version this document holds. */
  function note(target: T): Promise<DiskStamp | null> {
    const stamp = deps.stat(target).catch(() => null);
    known.set(target.id, stamp);
    return stamp;
  }

  return {
    note,
    /** At open: a view switch or a document brought back keeps the stamp it already has. */
    opened(target: T): void {
      if (!known.has(target.id)) void note(target);
    },
    forget(id: string): void {
      known.delete(id);
      warned.delete(id);
    },
    /** Coming back to the window: "reload" an unedited document another app changed, "warn" once
     *  per change for an edited one (Save still asks), null when nothing is to be done. */
    async onReturn(target: T, edited: boolean): Promise<"reload" | "warn" | null> {
      const before = await known.get(target.id);
      if (!before) return null;
      const now = await deps.stat(target).catch(() => null);
      if (!now || sameStamp(before, now)) return null;
      if (!edited) return "reload";
      const told = warned.get(target.id);
      if (told && sameStamp(told, now)) return null;
      warned.set(target.id, now);
      return "warn";
    },
    /** Before writing in place: go on, save a copy instead, or write nothing. */
    async beforeSave(target: T): Promise<"save" | "copy" | "cancel"> {
      const before = await known.get(target.id);
      if (!before) return "save";
      const now = await deps.stat(target).catch(() => null);
      // Unreadable now (gone, refused): the write itself reports it.
      if (!now || sameStamp(before, now)) return "save";
      const answer = await deps.ask(target.filename ?? "");
      return answer === "overwrite" ? "save" : answer === "copy" ? "copy" : "cancel";
    },
  };
}
