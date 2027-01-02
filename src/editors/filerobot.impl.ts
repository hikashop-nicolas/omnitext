import type { EditorInstance, EditorModule, EditorMountContext } from "../core/types";
import { pictureSheet } from "./ui/paper";

// Thin adapter wrapping the standalone (vanilla) Filerobot Image Editor as an Omnitext editor.
// Raster only; editing re-encodes the image to the saved type (an animated GIF flattens to one
// frame). The library is lazy-loaded, so its (large) chunk is fetched only when this editor mounts.

type ImgData = { imageBase64?: string };
type CurrentResult = { imageData: ImgData; designState: unknown; hideLoadingSpinner?: () => void };
interface FilerobotInstanceApi {
  render(extra?: { onClose?: () => void }): void;
  terminate?(): void;
  // render() swaps any getCurrentImgDataFnRef passed in config for the instance's own ref.
  getCurrentImgData(fileInfo?: unknown, pixelRatio?: number, keepSpinner?: boolean): CurrentResult | undefined;
}
type FilerobotCtor = new (container: HTMLElement, config: Record<string, unknown>) => FilerobotInstanceApi;

// Saved type follows the source where Filerobot supports it; everything else exports as PNG.
const SAVED_TYPE_BY_MIME: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpeg",
  "image/webp": "webp",
};

// Hide Filerobot's own Save (Omnitext's Save owns the write-back, reading the edited image
// via getCurrentImgData) and its Close "X" (a no-op here), so there is one Save button
// and no dead control. Undo/redo/reset stay. Injected once.
const STYLE_ID = "ot-filerobot-style";
function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = ".FIE_topbar-save-wrapper,.FIE_topbar-save-button,.FIE_topbar-close-button{display:none!important;}";
  document.head.appendChild(s);
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(",");
  const bin = atob(comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const TYPING_PAUSE = 400;

/** The library answers each key in a number box late, with the old number, and turns an emptied box
 *  into 1: replacing 14 by 60 gave 140 or 160. It now gets the number once typing pauses. */
export function settleNumberBoxes(host: HTMLElement): void {
  const number = (e: Event): HTMLInputElement | null => (e.target instanceof HTMLInputElement && e.target.type === "number" ? e.target : null);
  let last = "";
  let passing = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const pass = (box: HTMLInputElement): void => {
    clearTimeout(timer);
    timer = undefined;
    if (box.value === "" || box.value === last) return;
    last = box.value;
    passing = true;
    box.dispatchEvent(new Event("input", { bubbles: true }));
    passing = false;
  };
  host.addEventListener("focusin", (e) => {
    const box = number(e);
    if (!box) return;
    last = box.value;
    box.select(); // typing replaces the number
  }, true);
  host.addEventListener("input", (e) => {
    const box = number(e);
    if (!box || passing) return;
    e.stopPropagation();
    clearTimeout(timer);
    timer = setTimeout(() => pass(box), TYPING_PAUSE);
  }, true);
  host.addEventListener("focusout", (e) => {
    const box = number(e);
    if (!box) return;
    if (box.value === "") box.value = last;
    if (timer) pass(box);
  }, true);
}

class FilerobotInstance implements EditorInstance {
  private host: HTMLElement | null = null;
  private editor: FilerobotInstanceApi | null = null;
  private srcUrl: string | null = null;
  private savedType = "png";
  private original: Uint8Array = new Uint8Array();

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    ensureStyle();
    this.original = ctx.bytes ?? new Uint8Array();
    const mime = ctx.mime || "image/png";
    this.savedType = SAVED_TYPE_BY_MIME[mime] ?? "png";
    this.srcUrl = URL.createObjectURL(new Blob([this.original as BlobPart], { type: mime }));
    if (!container.style.position) container.style.position = "relative";
    const host = document.createElement("div");
    host.style.cssText = "position:absolute;inset:0;";
    container.appendChild(host);
    settleNumberBoxes(host);
    this.host = host;
    void this.init(host, ctx.onChange);
  }

  private async init(host: HTMLElement, onChange: () => void): Promise<void> {
    try {
      const mod = await import("filerobot-image-editor");
      if (this.host !== host) return; // disposed while the library was loading
      const Filerobot = (mod.default ?? mod) as unknown as FilerobotCtor;
      const editor = new Filerobot(host, {
        source: this.srcUrl as string,
        defaultSavedImageType: this.savedType,
        defaultSavedImageQuality: 0.92,
        useBackendTranslations: false,
        onModify: () => onChange(),
      });
      editor.render({ onClose: () => {} });
      this.editor = editor;
    } catch (e) {
      host.textContent = `Could not load the image editor: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  getText(): string {
    return ""; // binary editor
  }

  // Export the current edited image. Falls back to the original bytes if the editor is not ready.
  getBytes(): Uint8Array {
    if (!this.editor) return this.original;
    try {
      const res = this.editor.getCurrentImgData(undefined, 1, false);
      res?.hideLoadingSpinner?.();
      return res?.imageData?.imageBase64 ? dataUrlToBytes(res.imageData.imageBase64) : this.original;
    } catch {
      return this.original;
    }
  }

  /** The edited picture, without the editor around it. */
  async printable(): Promise<HTMLElement> {
    const url = URL.createObjectURL(new Blob([this.getBytes() as BlobPart]));
    try {
      return await pictureSheet(url);
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 120_000);
    }
  }

  selection(): unknown {
    return null;
  }

  focus(): void {}

  dispose(): void {
    this.editor?.terminate?.();
    this.editor = null;
    if (this.srcUrl) {
      URL.revokeObjectURL(this.srcUrl);
      this.srcUrl = null;
    }
    this.host?.remove();
    this.host = null;
  }
}

export const filerobotEditor: EditorModule = {
  create: () => new FilerobotInstance(),
};
