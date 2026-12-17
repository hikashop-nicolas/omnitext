// Files locked with a password, recognised before an editor sees them: unlocked in memory
// with the password the person gives, and locked again with it on save.
import { unzipSync } from "fflate";
import { isCfb, readCfb } from "./cfb";
import { isEncryptedOdf, unlockOdf } from "./odf";
import { isEncryptedOoxml, unlockOoxml } from "./ooxml";
import { LockError, type Unlocked } from "./types";

export { LockError, type Unlocked } from "./types";

export interface LockedFile {
  kind: "office" | "opendocument" | "word97";
  /** False when the encryption is one this app cannot open: asking for the password is pointless. */
  supported: boolean;
  unlock(password: string): Promise<Unlocked>;
}

/** A stream name in UTF-16, looked for before the whole compound file is read. */
function hasName(b: Uint8Array, name: string): boolean {
  const mark = Array.from(name).flatMap((c) => [c.charCodeAt(0), 0]);
  const first = mark[0]!;
  outer: for (let i = b.indexOf(first); i >= 0 && i <= b.length - mark.length; i = b.indexOf(first, i + 1)) {
    for (let k = 1; k < mark.length; k++) if (b[i + k] !== mark[k]) continue outer;
    return true;
  }
  return false;
}

const ascii = (b: Uint8Array, from: number, to: number): string => String.fromCharCode(...b.subarray(from, Math.min(to, b.length)));

/** The lock on these bytes, or null for a file anyone can open. */
export function lockedFile(bytes: Uint8Array): LockedFile | null {
  if (isCfb(bytes)) {
    if (hasName(bytes, "EncryptedPackage")) {
      let files: Map<string, Uint8Array>;
      try {
        files = readCfb(bytes);
      } catch {
        return null;
      }
      if (!isEncryptedOoxml(files)) return null;
      const info = files.get("EncryptionInfo")!;
      const version = `${info[0]}.${info[2]}`;
      return { kind: "office", supported: ["4.4", "3.2", "4.2"].includes(version), unlock: (pw) => unlockOoxml(files, pw) };
    }
    return hasName(bytes, "WordDocument") ? word97Locked(bytes) : null;
  }
  // An OpenDocument package starts with its stored "mimetype" file.
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && ascii(bytes, 30, 38) === "mimetype" && ascii(bytes, 38, 80).includes("opendocument")) {
    let files: Record<string, Uint8Array>;
    try {
      files = unzipSync(bytes);
    } catch {
      return null;
    }
    if (!isEncryptedOdf(files)) return null;
    const manifest = new TextDecoder().decode(files["META-INF/manifest.xml"]);
    const supported = !/Blowfish/i.test(manifest);
    return { kind: "opendocument", supported, unlock: (pw) => unlockOdf(files, pw) };
  }
  return null;
}

/** A Word 97-2003 document with its "encrypted" flag set: Omnitext cannot read those. */
function word97Locked(bytes: Uint8Array): LockedFile | null {
  let files: Map<string, Uint8Array>;
  try {
    files = readCfb(bytes);
  } catch {
    return null;
  }
  const fib = files.get("WordDocument");
  if (!fib || fib.length < 12 || fib[0] !== 0xec || fib[1] !== 0xa5) return null;
  if (!(fib[11]! & 0x01)) return null; // FibBase.fEncrypted
  return { kind: "word97", supported: false, unlock: () => Promise.reject(new LockError("unsupported")) };
}
