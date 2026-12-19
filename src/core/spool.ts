// Temporary files on disk (the origin private file system) for data too large to hold in memory,
// such as a 1 GB log unpacked from an archive. Each file holds a Web Lock while its page uses it;
// it is deleted once nothing references it, and a startup sweep removes files nobody holds.

const DIR = "spool";
const LOCK = "omnitext-spool:";

/** Not enough free storage for the unpacked file. */
export class SpoolSpaceError extends Error {
  constructor(readonly needed: number, readonly available: number) {
    super(`spool needs ${needed} bytes, ${available} available`);
    this.name = "SpoolSpaceError";
  }
}

type Root = { getDirectoryHandle(name: string, o?: { create?: boolean }): Promise<FileSystemDirectoryHandle> };

async function spoolDir(): Promise<FileSystemDirectoryHandle | null> {
  const storage = globalThis.navigator?.storage as (StorageManager & { getDirectory?: () => Promise<Root> }) | undefined;
  if (!storage?.getDirectory) return null;
  try {
    return await (await storage.getDirectory()).getDirectoryHandle(DIR, { create: true });
  } catch {
    return null;
  }
}

/** Whether temporary files can be written here (Safari before 18 cannot from a page). */
export function canSpool(): boolean {
  const fh = (globalThis as { FileSystemFileHandle?: { prototype: object } }).FileSystemFileHandle;
  return !!globalThis.navigator?.storage && "getDirectory" in navigator.storage && !!fh && "createWritable" in fh.prototype;
}

const released = new Map<string, () => void>();
const registry = typeof FinalizationRegistry === "function" ? new FinalizationRegistry<string>((name) => void dropSpool(name)) : null;

async function dropSpool(name: string): Promise<void> {
  released.get(name)?.();
  released.delete(name);
  await (await spoolDir())?.removeEntry(name).catch(() => undefined);
}

/**
 * Writes `stream` to a new temporary file and returns it as a File read from disk; null when this
 * browser cannot keep such files. `expected` (bytes) is checked against free storage first.
 */
export async function spoolStream(stream: ReadableStream<Uint8Array>, name: string, expected = 0, mime = ""): Promise<File | null> {
  if (!canSpool()) return null;
  const dir = await spoolDir();
  if (!dir) return null;
  if (expected > 0) {
    const { quota = 0, usage = 0 } = await navigator.storage.estimate().catch(() => ({}) as StorageEstimate);
    const free = quota - usage;
    if (quota > 0 && free < expected + 16 * 1024 * 1024) throw new SpoolSpaceError(expected, Math.max(0, free));
  }
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  // Held until the file is released, so a sweep in another tab leaves it alone.
  if (navigator.locks) {
    await new Promise<void>((held) => {
      void navigator.locks.request(LOCK + id, () => {
        held();
        return new Promise<void>((done) => released.set(id, done));
      });
    });
  }
  const handle = await dir.getFileHandle(id, { create: true });
  try {
    const writable = await handle.createWritable();
    await stream.pipeTo(writable);
  } catch (e) {
    await dropSpool(id);
    throw e;
  }
  const file = new File([await handle.getFile()], name, mime ? { type: mime } : {});
  registry?.register(file, id);
  return file;
}

/** Ties `owner` (a temporary file) to `part` (a slice of it), so the file lives as long as the slice. */
export function keepWith<T extends object>(part: T, owner: object): T {
  Object.defineProperty(part, "__spoolOwner", { value: owner });
  return part;
}

/** Removes temporary files that no open page holds (left by a crash or a closed tab). */
export async function sweepSpool(): Promise<void> {
  const dir = await spoolDir();
  if (!dir) return;
  const held = new Set(((await navigator.locks?.query().catch(() => null))?.held ?? []).map((l) => l.name ?? ""));
  const names: string[] = [];
  for await (const key of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) names.push(key);
  for (const n of names) {
    if (!held.has(LOCK + n) && !released.has(n)) await dir.removeEntry(n).catch(() => undefined);
  }
}
