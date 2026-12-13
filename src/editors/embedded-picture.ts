// A picture inserted in the rich Markdown editor goes into the file as a data address, so it
// still shows after the app restarts and in the preview. Large photos are scaled down first.

const MAX_SIDE = 1600;
const KEEP_BYTES = 300 * 1024;

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error("read failed"));
    r.readAsDataURL(blob);
  });
}

/** True when the picture is kept as it is: small, vector or animated. */
export function keepsOriginal(type: string, size: number): boolean {
  return size <= KEEP_BYTES || !/^image\/(jpeg|png|webp|bmp)$/.test(type);
}

export async function embeddedPicture(file: File): Promise<string> {
  if (keepsOriginal(file.type, file.size)) return readAsDataUrl(file);
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    // a PNG may be a screenshot or carry transparency, so it stays a PNG
    const type = file.type === "image/png" ? "image/png" : "image/jpeg";
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.85));
    if (blob && blob.size < file.size) return readAsDataUrl(blob);
  } catch {
    // a format the browser cannot draw keeps its own bytes
  }
  return readAsDataUrl(file);
}
