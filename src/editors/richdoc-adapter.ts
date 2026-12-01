import { initLocale, type EditorOptions, type RichEditor } from "richdoc";
import { richdocFonts } from "./richdoc-fonts";
import type { CollabBinding, EditorInstance, EditorModule, EditorMountContext, HostAPI } from "../core/types";
import { ReadingFullscreen } from "./reading-fullscreen";
import { richdocBinding } from "./richdoc-binding";
import { t } from "../i18n";
import { richdocPrintable, takeOverPrinting } from "./richdoc-print";
import { getSettings, userName } from "../settings";
import { pictureFromFile, type PictureKind } from "../formats/picture-convert";

// Load the browser language once (a dynamic import of the matching richdoc locale chunk; only
// English is bundled). Started when this lazy editor chunk loads, awaited before the editor is
// built so the UI is localised on first paint.
const localeReady = initLocale();

export interface RichdocKind {
  /** richdoc's async factory for this file type (inflates off the main thread where it can). */
  create: (container: HTMLElement, bytes: Uint8Array, options: EditorOptions) => Promise<RichEditor>;
  /** Format name in the read-failure notice. */
  what: string;
  /** Picture types an inserted image is converted to. */
  pictures: readonly PictureKind[];
}

// Thin adapter wrapping one of richdoc's editors (docx, odt, doc) as an Omnitext editor module.
class RichdocInstance implements EditorInstance {
  private editor: RichEditor | null = null;
  private bytes: Uint8Array = new Uint8Array();
  private disposed = false;
  private fullscreen: ReadingFullscreen | null = null;
  private binding: CollabBinding | null = null;
  /** Resolves once the editor exists. A session may start before it does. */
  private ready: Promise<void> = Promise.resolve();

  constructor(private host: HostAPI, private kind: RichdocKind) {}

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    this.bytes = ctx.bytes ?? new Uint8Array();
    const s = getSettings();
    this.ready = localeReady
      .then(() => {
        if (this.disposed) return null;
        return this.kind.create(container, this.bytes, {
          onChange: ctx.onChange,
          convertPicture: (file: File) => pictureFromFile(file, this.kind.pictures),
          ...(this.fullscreen = new ReadingFullscreen(container)).options(),
          author: userName(),
          fonts: richdocFonts(),
          defaultPageSize: s.pageSize,
          paginated: ctx.docOptions?.paginated ?? s.paginated, // per-doc choice (New dialog) wins
        });
      })
      .then((editor) => {
        if (!editor) return;
        if (this.disposed) editor.destroy(); // disposed while inflating: don't leak the editor
        else {
          this.editor = editor;
          this.fullscreen?.attach(editor);
          takeOverPrinting(editor, this.host);
        }
      })
      .catch((e: unknown) => {
        // An async construction failure is otherwise an unhandled rejection with a blank editor.
        console.error("[omnitext] editor construction failed", e);
        this.host.notifications.error(t("notify.readFailed", { what: this.kind.what }));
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

/** An editor module for one richdoc file type. */
export function richdocEditorModule(kind: RichdocKind): EditorModule {
  return { create: (host) => new RichdocInstance(host, kind) };
}
