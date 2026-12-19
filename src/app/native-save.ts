import type { PickedDocument } from "../core/platform";
import { brokenWrite } from "./save";

/** The part of a session an Android save reads and, once a destination is picked, updates. */
export interface NativeTarget {
  nativeUri?: string | null;
  nativeWritable?: boolean;
  filename: string | null;
}

/** The platform calls an Android save needs, passed in so the routing can be tested on its own. */
export interface NativeSaveDeps {
  create(name: string, mime: string): Promise<PickedDocument | null>;
  write(uri: string, bytes: Uint8Array | Blob): Promise<void>;
  remove(uri: string): void;
  /** The share sheet, for an older app build with no document creator. */
  share(bytes: Uint8Array | Blob, name: string): Promise<boolean>;
  remember(picked: PickedDocument): void;
  /** True (and says why) when the picked name would change the document's type. */
  wrongType(name: string): boolean;
}

/**
 * Android saves: over the document itself when it was opened with a write grant, else to one the
 * person picks, which later saves then write in place. Each call resolves false when nothing was
 * saved (a cancelled sheet), so the document stays unsaved.
 */
export function nativeSaver(deps: NativeSaveDeps) {
  // A second Save while the sheet is open would open a second one and leave its document empty.
  let asking = false;

  async function saveAs(s: NativeTarget, bytes: Uint8Array | Blob, name: string, mime: string): Promise<boolean> {
    if (asking) return false;
    let picked: PickedDocument | null = null;
    try {
      asking = true;
      picked = await deps.create(name, mime);
    } catch (e) {
      console.error("save-as unavailable, offering the share sheet instead", e);
      return deps.share(bytes, name);
    } finally {
      asking = false;
    }
    if (!picked) return false;
    if (deps.wrongType(picked.name)) {
      deps.remove(picked.uri); // created empty by the sheet
      return false;
    }
    try {
      await deps.write(picked.uri, bytes);
    } catch (e) {
      deps.remove(picked.uri); // the sheet already created it: do not leave it empty
      throw e;
    }
    s.nativeUri = picked.uri;
    s.nativeWritable = true;
    s.filename = picked.name;
    deps.remember(picked);
    return true;
  }

  async function save(s: NativeTarget, bytes: Uint8Array | Blob, name: string, mime: string, inPlace: boolean): Promise<boolean> {
    if (inPlace) {
      try {
        await deps.write(s.nativeUri!, bytes);
        return true;
      } catch (e) {
        // A write that broke off partway is reported, not hidden behind a save-as sheet.
        if (brokenWrite(e)) throw e;
        console.error("write-back failed, asking for a destination instead", e);
      }
    }
    return saveAs(s, bytes, name, mime);
  }

  return { save, saveAs };
}
