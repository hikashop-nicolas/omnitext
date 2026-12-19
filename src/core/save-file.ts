import { createDocumentNative, isNative, NoDocumentCreatorError, saveBytesNative, writeDocumentNative } from "./platform";

/** Saves a file the person asked for: through the system picker in the app, as a download in a browser. */
export async function saveFile(bytes: Uint8Array, name: string, mime: string): Promise<boolean> {
  if (isNative()) {
    let picked;
    try {
      picked = await createDocumentNative(name, mime);
    } catch (e) {
      if (e instanceof NoDocumentCreatorError) return saveBytesNative(bytes, name);
      throw e;
    }
    if (!picked) return false;
    await writeDocumentNative(picked.uri, bytes);
    return true;
  }
  downloadBytes(bytes, name, mime);
  return true;
}

/** Hands bytes to the browser as a download. The URL is revoked later: revoking it at once
 *  can cancel the download before the browser has read the blob (seen in Firefox and Safari). */
export function downloadBytes(bytes: Uint8Array | Blob, name: string, mime = "application/octet-stream"): void {
  const url = URL.createObjectURL(bytes instanceof Blob ? bytes : new Blob([bytes as BlobPart], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
