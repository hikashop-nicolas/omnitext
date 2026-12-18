import { createEditorAsync, fodtToOdt, inspectDocument, odtToFodt, setLocale, type EditorOptions, type RichEditor } from "richdoc";
import { richdocFonts } from "./richdoc-fonts";
import type { CollabBinding, EditorInstance, EditorModule, EditorMountContext, ExportTarget, HostAPI, ViewPosition } from "../core/types";
import { ScrollPosition } from "./ui/position";
import { ReadingFullscreen } from "./reading-fullscreen";
import { richdocBinding } from "./richdoc-binding";
import { getLocale, t } from "../i18n";
import { richdocPrintable, takeOverPrinting } from "./richdoc-print";
import { getSettings, saveSettings, userName } from "../settings";
import { pictureFromFile, type PictureKind } from "../formats/picture-convert";

export interface RichdocKind {
  /** richdoc's async factory for this file type (inflates off the main thread where it can). */
  create: (container: HTMLElement, bytes: Uint8Array, options: EditorOptions) => Promise<RichEditor>;
  /** Format name in the read-failure notice: "docx", "odt" or "doc". */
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
  private container: HTMLElement | null = null;
  /** richdoc has no position API: its scrolling element stands in (see ui/position). */
  private place = new ScrollPosition(() => this.container);

  constructor(private host: HostAPI, private kind: RichdocKind) {}

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    this.bytes = ctx.bytes ?? new Uint8Array();
    this.container = container;
    const s = getSettings();
    // A document under the wrong name (a .docx called .doc) opens as what it is. Files that
    // are none of the three keep their editor, which says why it cannot open them.
    let create = this.kind.create;
    try {
      const info = this.bytes.length ? inspectDocument(this.bytes) : null;
      if (info?.format && !info.problem && info.format !== this.kind.what) create = createEditorAsync;
    } catch {
      /* the editor reports what it cannot read */
    }
    // Omnitext's active language, loaded per mount so a language change reaches richdoc.
    this.ready = setLocale(getLocale())
      .then(() => {
        if (this.disposed) return null;
        return create(container, this.bytes, {
          onChange: ctx.onChange,
          fileName: ctx.filename,
          convertPicture: (file: File) => pictureFromFile(file, this.kind.pictures),
          ...(this.fullscreen = new ReadingFullscreen(container)).options(),
          author: userName(),
          fonts: richdocFonts(),
          defaultPageSize: s.pageSize,
          paginated: ctx.docOptions?.paginated ?? s.paginated, // per-doc choice (New dialog) wins
          spellcheck: s.spellcheck, // the user's last choice, kept across documents
          onSpellcheckChange: (on: boolean) => saveSettings({ spellcheck: on }),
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
    return this.editor?.getText() ?? "";
  }

  /** What saving drops from the source (macros, signatures, data the writer cannot carry). */
  saveWarnings(): string[] {
    return this.editor?.saveLosses().map((l) => l.message) ?? [];
  }

  /** Android Back: close richdoc's own dialog or popover first. */
  back(): boolean {
    return this.editor?.closeTopmost() ?? false;
  }

  /** An OpenDocument text converts between its zipped and flat forms; nothing else converts. */
  exports(): ExportTarget[] {
    if (this.kind.what !== "odt" || !this.editor) return [];
    let flat = false;
    try {
      flat = !!inspectDocument(this.bytes).flat;
    } catch {
      return [];
    }
    const editor = this.editor;
    return [
      flat
        ? { label: "OpenDocument (.odt)", ext: ".odt", mime: "application/vnd.oasis.opendocument.text", build: async () => fodtToOdt(await editor.getBytes()) }
        : { label: "Flat OpenDocument (.fodt)", ext: ".fodt", mime: "application/vnd.oasis.opendocument.text-flat-xml", build: async () => odtToFodt(await editor.getBytes()) },
    ];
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

  getPosition(): ViewPosition | null {
    return this.place.get();
  }

  setPosition(pos: ViewPosition): void {
    this.place.set(pos);
  }

  focus(): void {
    this.editor?.focus();
  }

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
