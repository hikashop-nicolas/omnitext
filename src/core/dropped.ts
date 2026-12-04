// What a drop handed over, as a flat list of files. A dropped folder arrives as a directory
// entry, which dataTransfer.files shows as one useless item, so the entries are read directly.
// The entries must be taken synchronously, inside the drop event, which is why this is not
// behind a dynamic import.

function withPath(file: File, path: string): File {
  if (!(file as File & { webkitRelativePath?: string }).webkitRelativePath) {
    Object.defineProperty(file, "webkitRelativePath", { value: path });
  }
  return file;
}

const entryFile = (entry: FileSystemFileEntry): Promise<File> => new Promise((resolve, reject) => entry.file(resolve, reject));

/** A directory's own files, in batches until the reader is empty (it returns about 100 at a time). */
async function directoryFiles(dir: FileSystemDirectoryEntry): Promise<File[]> {
  const reader = dir.createReader();
  const files: File[] = [];
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) break;
    for (const e of batch) if (e.isFile) files.push(withPath(await entryFile(e as FileSystemFileEntry), `${dir.name}/${e.name}`));
  }
  return files;
}

/** Every file under a folder, with its path from the folder: a Power BI project spans subfolders. */
async function allFiles(dir: FileSystemDirectoryEntry, prefix = dir.name, depth = 0): Promise<File[]> {
  if (depth > 12) return [];
  const reader = dir.createReader();
  const files: File[] = [];
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) break;
    for (const e of batch) {
      const path = `${prefix}/${e.name}`;
      if (e.isFile) files.push(withPath(await entryFile(e as FileSystemFileEntry), path));
      else if (e.isDirectory) files.push(...(await allFiles(e as FileSystemDirectoryEntry, path, depth + 1)));
    }
  }
  return files;
}

/** A Power BI project folder (it holds a .pbip file) as one zip, opened like a .pbix. */
async function projectZip(dir: FileSystemDirectoryEntry, own: File[]): Promise<File | null> {
  const pbip = own.find((f) => /\.pbip$/i.test(f.name));
  if (!pbip) return null;
  const { zipSync } = await import("fflate");
  const parts: Record<string, Uint8Array> = {};
  for (const f of await allFiles(dir)) parts[(f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name] = new Uint8Array(await f.arrayBuffer());
  return new File([zipSync(parts, { level: 0 }) as BlobPart], pbip.name, { type: "application/zip" });
}

/** The files in a drop: each file itself, and the own files of each folder. Call it in the event. */
export function readDropped(data: DataTransfer): Promise<File[]> {
  const items = Array.from(data.items ?? []).filter((i) => i.kind === "file");
  const entries = items.map((i) => i.webkitGetAsEntry?.() ?? null);
  const plain = Array.from(data.files);
  if (!items.length || entries.some((e) => !e)) return Promise.resolve(plain);
  return (async () => {
    const out: File[] = [];
    for (const entry of entries as FileSystemEntry[]) {
      if (entry.isFile) out.push(await entryFile(entry as FileSystemFileEntry));
      else if (entry.isDirectory) {
        const own = await directoryFiles(entry as FileSystemDirectoryEntry);
        const project = await projectZip(entry as FileSystemDirectoryEntry, own);
        out.push(...(project ? [project] : own));
      }
    }
    return out;
  })();
}

/**
 * Each dropped item's file handle (Chromium), or null where the browser gives none, so a dropped
 * file can be saved in place and listed as recent. Call it in the event, like readDropped.
 */
export function dropHandles<H extends { kind: string }>(data: DataTransfer): Promise<(H | null)[]> {
  const items = Array.from(data.items ?? []).filter((i) => i.kind === "file");
  const pending = items.map((i) => {
    const get = (i as DataTransferItem & { getAsFileSystemHandle?: () => Promise<H | null> }).getAsFileSystemHandle;
    return get ? get.call(i).catch(() => null) : Promise.resolve(null);
  });
  return Promise.all(pending);
}
