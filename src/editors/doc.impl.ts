import { createDocEditorAsync, initLocale, type DocEditor } from "richdoc";
import { richdocFonts } from "./richdoc-fonts";
import type { CollabBinding, EditorInstance, EditorModule, EditorMountContext, HostAPI } from "../core/types";
import { ReadingFullscreen } from "./reading-fullscreen";
import { richdocBinding } from "./richdoc-binding";
import { t } from "../i18n";
import { richdocPrintable, takeOverPrinting } from "./richdoc-print";
import { getSettings, userName } from "../settings";
import { pictureFromFile } from "../formats/picture-convert";

// Thin adapter wrapping richdoc's legacy Word 97-2003 (.doc) editor as an Omnitext editor
// module. richdoc reads the binary to HTML and, on save, regenerates a valid .doc from the
// edited HTML (text + bold/italic/underline/strike, font size, colour, alignment, indent).

const localeReady = initLocale();

class DocInstance implements EditorInstance {
  private editor: DocEditor | null = null;
  private bytes: Uint8Array = new Uint8Array();
  private disposed = false;
  private fullscreen: ReadingFullscreen | null = null;
  private binding: CollabBinding | null = null;
  /** Resolves once the editor exists. A session may start before it does. */
  private ready: Promise<void> = Promise.resolve();

  constructor(private host: HostAPI) {}

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    this.bytes = ctx.bytes ?? new Uint8Array();
    const s = getSettings();
    this.ready = localeReady
      .then(() => {
        if (this.disposed) return null;
        return createDocEditorAsync(container, this.bytes, {
          onChange: ctx.onChange,
          convertPicture: (file: File) => pictureFromFile(file, ["png", "jpeg"]),
          ...(this.fullscreen = new ReadingFullscreen(container)).options(),
          author: userName(),
          fonts: richdocFonts(),
          defaultPageSize: s.pageSize,
          paginated: ctx.docOptions?.paginated ?? s.paginated,
        });
      })
      .then((editor) => {
        if (!editor) return;
        if (this.disposed) editor.destroy(); // disposed while constructing: don't leak the editor
        else {
          this.editor = editor;
          this.fullscreen?.attach(editor);
          takeOverPrinting(editor, this.host);
        }
      })
      .catch((e: unknown) => {
        console.error("[omnitext] editor construction failed", e);
        this.host.notifications.error(t("notify.readFailed", { what: "doc" }));
      });
  }

  getText(): string {
    return "";
  }

  /** The pages themselves, so printing does not print the editor around them. */
  printable(): HTMLElement | null {
    return richdocPrintable(this.editor);
  }

  getBytes(): Promise<Uint8Array> {
    return this.editor ? this.editor.getBytes() : Promise.resolve(this.bytes);
  }

  selection(): unknown {
    return null;
  }

  collab(): CollabBinding {
    // The editor may still be inflating when a session starts; the binding checks.
    return (this.binding ??= richdocBinding({ handle: () => this.editor, ready: () => this.ready }));
  }

  focus(): void {}

  dispose(): void {
    this.disposed = true;
    this.binding?.unbind();
    this.fullscreen?.dispose();
    this.editor?.destroy();
    this.editor = null;
  }
}

export const docEditor: EditorModule = {
  create: (host) => new DocInstance(host),
};
