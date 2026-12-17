import SevenZip from "7z-wasm";
import wasmUrl from "7z-wasm/7zz.wasm?url";
import type { ArchiveEntry } from "./archive";

// Writing 7z archives, so a file edited from inside one can be saved back into it.
//
// This is 7-Zip itself compiled to wasm, rather than a hand-written encoder: the container
// is intricate and getting it subtly wrong produces an archive that other tools reject.
// It is LGPL (plus the unRAR restriction that forbids building a RAR compressor from it,
// which nothing here does), kept as its own lazily-loaded chunk and never bundled into the
// page. See public/7z/NOTICE.md.
//
// Reading stays with libarchive: it is already there, already lazy, and smaller.

let modPromise: Promise<Awaited<ReturnType<typeof SevenZip>>> | null = null;
/** Where 7-Zip's messages go while a command runs, when its answer is needed. */
let sink: ((line: string) => void) | null = null;
function loadModule() {
  // Silenced: 7-Zip is a command-line program and chatters on stdout.
  if (!modPromise) {
    modPromise = SevenZip({ locateFile: () => wasmUrl, print: (l: string) => sink?.(l), printErr: (l: string) => sink?.(l) });
  }
  return modPromise;
}

type Module = Awaited<ReturnType<typeof SevenZip>>;

/** Runs one 7-Zip command; its messages, and whether it went wrong. */
function run(sz: Module, args: string[]): { failed: boolean; out: string } {
  let out = "";
  sink = (l) => (out += `${l}\n`);
  let failed = false;
  try {
    const code = (sz.callMain as (a: string[]) => number | undefined)(args);
    failed = typeof code === "number" && code !== 0;
  } catch (e) {
    failed = (e as { status?: number })?.status !== 0;
  } finally {
    sink = null;
  }
  return { failed, out };
}

/** The archive needs a password, or the one given is not it. */
export class ArchivePasswordError extends Error {}

const WRONG = /wrong password|encrypted archive|can ?not open encrypted/i;

/** Every file of a password-protected zip or 7z, read by 7-Zip itself. */
export async function extractWithPassword(bytes: Uint8Array, password: string): Promise<ArchiveEntry[]> {
  // An empty -p makes 7-Zip ask on stdin, which in a browser is a prompt() box.
  if (!password) throw new ArchivePasswordError("no password");
  const sz = await loadModule();
  const input = "/locked.bin";
  const dir = "/unlocked";
  rmrf(sz.FS, dir);
  sz.FS.mkdir(dir);
  sz.FS.writeFile(input, bytes);
  try {
    const r = run(sz, ["x", "-y", "-bsp0", `-p${password}`, `-o${dir}`, input]);
    // 7-Zip throws rather than say so when the list of files does not decrypt.
    if (WRONG.test(r.out) || (r.failed && hasHiddenNames(bytes))) throw new ArchivePasswordError("wrong password");
    if (r.failed) throw new Error("7z: the archive could not be read");
    const entries: ArchiveEntry[] = [];
    const walk = (path: string, prefix: string): void => {
      for (const name of sz.FS.readdir(path)) {
        if (name === "." || name === "..") continue;
        const full = `${path}/${name}`;
        if (sz.FS.isDir(sz.FS.stat(full).mode)) walk(full, `${prefix}${name}/`);
        else entries.push({ name: prefix + name, data: new Uint8Array(sz.FS.readFile(full)) });
      }
    };
    walk(dir, "");
    return entries;
  } finally {
    rmrf(sz.FS, dir);
    try {
      sz.FS.unlink(input);
    } catch {
      /* nothing to clean up */
    }
  }
}

/** True for a 7z whose very list of files is encrypted: its header is an encoded one, through AES. */
export function hasHiddenNames(bytes: Uint8Array): boolean {
  if (bytes.length < 32 || bytes[0] !== 0x37 || bytes[1] !== 0x7a) return false;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const at = 32 + Number(v.getBigUint64(12, true));
  const end = Math.min(bytes.length, at + Number(v.getBigUint64(20, true)));
  if (bytes[at] !== 0x17) return false; // kEncodedHeader
  for (let i = at; i + 4 <= end; i++) if (bytes[i] === 0x06 && bytes[i + 1] === 0xf1 && bytes[i + 2] === 0x07 && bytes[i + 3] === 0x01) return true;
  return false;
}

/** How a password-protected archive is written back: the same password and kind of lock. */
export interface ArchiveLock {
  type: "zip" | "7z";
  password: string;
  /** zip: AES rather than ZipCrypto. */
  aes?: boolean;
  /** 7z: the list of files is encrypted too. */
  hideNames?: boolean;
}

/** The bits of emscripten's FS this file uses. */
interface VirtualFs {
  mkdir(path: string): void;
  writeFile(path: string, data: Uint8Array): void;
  readFile(path: string): Uint8Array;
  unlink(path: string): void;
  rmdir(path: string): void;
  readdir(path: string): string[];
  stat(path: string): { mode: number };
  isDir(mode: number): boolean;
  chdir(path: string): void;
  cwd(): string;
}

/** Delete a directory and everything under it, if it is there at all. */
function rmrf(fs: VirtualFs, path: string): void {
  let names: string[];
  try {
    names = fs.readdir(path);
  } catch {
    return; // not there, which is the state we wanted
  }
  for (const name of names) {
    if (name === "." || name === "..") continue;
    const child = `${path}/${name}`;
    if (fs.isDir(fs.stat(child).mode)) rmrf(fs, child);
    else fs.unlink(child);
  }
  fs.rmdir(path);
}

/** Create every parent directory of an entry path inside the module's virtual filesystem. */
function makeDirs(fs: VirtualFs, path: string): void {
  const parts = path.split("/").slice(0, -1);
  let sofar = "";
  for (const part of parts) {
    if (!part) continue;
    sofar += `/${part}`;
    try {
      fs.mkdir(sofar);
    } catch {
      /* already there */
    }
  }
}

/**
 * Pack entries into a .7z, compressed as 7-Zip would.
 *
 * Every entry is written into the module's in-memory filesystem and handed to the real
 * archiver, so the result is a genuine 7z rather than an approximation of one. Directory
 * entries are implied by the paths, as 7-Zip records them itself.
 */
export async function writeSevenZip(entries: ArchiveEntry[], lock?: ArchiveLock): Promise<Uint8Array> {
  const sz = await loadModule();
  const type = lock?.type ?? "7z";
  const out = `/out.${type}`;
  const work = "/work";
  rmrf(sz.FS, work); // a previous save's files must not end up in this archive
  sz.FS.mkdir(work);

  // Names are added relative to the working directory. Handing 7-Zip absolute paths instead
  // flattens anything in a subdirectory, so "src/data.json" came back as "data.json" or not
  // at all.
  const roots = new Set<string>();
  for (const entry of entries) {
    const name = entry.name.replace(/^\.?\/+/, "");
    if (!name || name.endsWith("/")) continue; // directories follow from the paths
    const path = `${work}/${name}`;
    makeDirs(sz.FS, path);
    sz.FS.writeFile(path, entry.data);
    roots.add(name.split("/")[0]!);
  }
  if (roots.size === 0) throw new Error("7z: nothing to write");

  const cwd = sz.FS.cwd();
  sz.FS.chdir(work);
  try {
    // -mx=5 is 7-Zip's own default, said out loud because "fast" would quietly make every
    // save-back produce a bigger archive than the one it replaced.
    const secret = lock ? [`-p${lock.password}`, ...(type === "zip" ? (lock.aes ? ["-mem=AES256"] : ["-mem=ZipCrypto"]) : lock.hideNames ? ["-mhe=on"] : [])] : [];
    const r = run(sz, ["a", `-t${type}`, "-mx=5", "-bso0", "-bsp0", ...secret, out, ...roots]);
    if (r.failed) throw new Error("7z: the archive could not be written");
  } finally {
    sz.FS.chdir(cwd);
  }

  const bytes = new Uint8Array(sz.FS.readFile(out));
  rmrf(sz.FS, work);
  try {
    sz.FS.unlink(out);
  } catch {
    /* nothing to clean up */
  }
  return bytes;
}
