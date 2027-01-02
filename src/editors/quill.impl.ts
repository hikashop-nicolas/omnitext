import Quill from "quill";
import QuillCursors from "quill-cursors";
import "quill/dist/quill.snow.css";
import type * as Y from "yjs";
import type {
  CollabBinding,
  CollabContext,
  EditorInstance,
  EditorModule,
  EditorMountContext,
} from "../core/types";
import { injectStyle } from "./ui/dom";
import { bodyOf, relaxSpaces, spliceBody } from "./quill-html";
import { holdHtmlPictures, realAddress, restoreHeldAddresses } from "./web-pictures";
import { requestWebPictures } from "../remote-consent";
import { REDO_ICON, svgIcon, UNDO_ICON } from "./text-zoom";
import { t } from "../i18n";
import { dropPageFonts, webSheet } from "./ui/paper";

/** Where the shared rich text lives. One name per editor: a session pins the editor. */
const SHARED_TEXT = "quill";

// HTML WYSIWYG editor (lazy-loaded), built on Quill. It is a rich-text editor: it
// normalizes HTML to the formats it supports, so it is best for simple documents and
// reformats/simplifies on edit. getText returns the original HTML until the user edits
// (Quill's initial paste fires with source "api", which we ignore), so opening here and
// switching back without editing preserves the source. The byte-exact text editor and
// sandboxed preview remain available.

const STYLE_ID = "omnitext-quill-style";
const TOOLBAR = [
  [{ header: [1, 2, 3, false] }],
  ["bold", "italic", "underline", "strike"],
  [{ list: "ordered" }, { list: "bullet" }],
  ["blockquote", "code-block"],
  ["link"],
  ["clean"],
];

function ensureStyles(): void {
  injectStyle(STYLE_ID, `
    .ot-quill { height: 100%; display: flex; flex-direction: column; background: var(--canvas); }
    .ot-quill .ql-toolbar { border-color: var(--border); background: var(--chrome); }
    .ot-quill .ql-container { flex: 1; overflow: auto; border-color: var(--border); font-size: 14px; }
    .ot-quill .ql-editor { color: var(--text); }
    /* Quill's #444 icons were 1.9:1 on the dark bar; hover and active keep Quill's blue. */
    .ot-quill .ql-snow .ql-stroke { stroke: var(--text); }
    .ot-quill .ql-snow .ql-fill { fill: var(--text); }
    .ot-quill .ql-snow .ql-picker { color: var(--text); }
  `);
}

// Remote carets come from the cursors module, which has to exist when the editor is
// built, so it is registered here rather than when a session starts.
Quill.register("modules/cursors", QuillCursors);

class QuillInstance implements EditorInstance {
  private quill: Quill | null = null;
  private originalText = "";
  private edited = false;
  private wrap: HTMLElement | null = null;
  private binding: { destroy(): void } | null = null;
  private web = false;

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    ensureStyles();
    this.originalText = ctx.text;
    const wrap = document.createElement("div");
    wrap.className = "ot-quill";
    const editorEl = document.createElement("div");
    wrap.appendChild(editorEl);
    container.appendChild(wrap);
    this.wrap = wrap;

    const quill = new Quill(editorEl, { theme: "snow", modules: { toolbar: TOOLBAR, cursors: true } });
    // Web pictures go in as placeholders; allowed, each is swapped silently (not an edit).
    const held = holdHtmlPictures(bodyOf(ctx.text));
    if (ctx.text) quill.clipboard.dangerouslyPasteHTML(held.html);
    quill.history.clear(); // undo stops at the file as opened, not at an empty editor
    if (held.hosts.length) {
      void requestWebPictures(held.hosts, ctx.filename ?? "").then((ok) => { if (ok) { this.web = true; this.releasePictures(); } });
    }
    quill.on("text-change", (_delta, _old, source) => {
      // A remote edit arrives as an api change. It is still an edit of this document, so
      // it marks it dirty and drives autosave exactly as typing does.
      if (source === "user" || this.binding) {
        this.edited = true;
        ctx.onChange();
      }
    });
    this.quill = quill;
    this.addUndoButtons(wrap);
  }

  /** Undo and Redo first in the toolbar, as in the other editors: a phone keyboard has neither. */
  private addUndoButtons(wrap: HTMLElement): void {
    const bar = wrap.querySelector(".ql-toolbar");
    if (!bar) return;
    const group = document.createElement("span");
    group.className = "ql-formats";
    for (const [redo, icon, label] of [[false, UNDO_ICON, t("code.undo")], [true, REDO_ICON, t("code.redo")]] as const) {
      const b = document.createElement("button");
      b.type = "button";
      b.title = label;
      b.setAttribute("aria-label", label);
      b.innerHTML = svgIcon(icon).replace(/<path /g, '<path class="ql-stroke" '); // Quill's own icon colours
      b.addEventListener("pointerdown", (e) => e.preventDefault());
      b.addEventListener("click", () => (redo ? this.quill?.history.redo() : this.quill?.history.undo()));
      group.append(b);
    }
    bar.prepend(group);
  }

  collab(): CollabBinding {
    return {
      bind: async (ctx: CollabContext) => {
        const quill = this.quill;
        if (!quill) return;
        const { QuillBinding } = await import("y-quill");
        const ytext = ctx.doc.getText(SHARED_TEXT) as Y.Text;
        // Exactly one peer puts a document into an empty session; everyone else takes
        // what is there, which QuillBinding applies to the editor as it attaches.
        if (ctx.seed && ytext.length === 0) ytext.applyDelta(quill.getContents().ops);
        this.binding = new QuillBinding(ytext, quill, ctx.awareness as never);
        if (ctx.readOnly) quill.disable();
      },
      unbind: () => {
        this.binding?.destroy();
        this.binding = null;
      },
    };
  }

  getText(): string {
    if (!this.edited || !this.quill) return this.originalText;
    // Only the body was edited: the page around it (head, title, scripts) is written back as it was.
    return spliceBody(this.originalText, relaxSpaces(restoreHeldAddresses(this.quill.getSemanticHTML())));
  }

  /** The page as it looks in a browser: this view shows its text without its own styles. */
  async printable(): Promise<HTMLElement> {
    dropPageFonts();
    const { lockedPage } = await import("./preview.impl");
    return webSheet({ html: lockedPage(new DOMParser().parseFromString(this.getText(), "text/html"), this.web), web: this.web });
  }

  private releasePictures(): void {
    const quill = this.quill;
    if (!quill) return;
    const Delta = Quill.import("delta") as typeof import("quill-delta").default;
    let index = 0;
    for (const op of quill.getContents().ops) {
      const image = typeof op.insert === "object" ? (op.insert as { image?: unknown }).image : undefined;
      const real = typeof image === "string" ? realAddress(image) : null;
      if (real) quill.updateContents(new Delta().retain(index).delete(1).insert({ image: real }, op.attributes), "silent");
      index += typeof op.insert === "string" ? op.insert.length : 1;
    }
  }

  selection(): unknown {
    return this.quill?.getSelection() ?? null;
  }

  focus(): void {
    this.quill?.focus();
  }

  dispose(): void {
    this.binding?.destroy();
    this.binding = null;
    this.wrap?.remove();
    this.wrap = null;
    this.quill = null;
  }
}

export const quillEditor: EditorModule = {
  create: () => new QuillInstance(),
};
