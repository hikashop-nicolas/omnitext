import { Crepe } from "@milkdown/crepe";
import { heldPictureProxy } from "./web-pictures";
import "@milkdown/crepe/theme/common/style.css";
import type { CollabService } from "@milkdown/plugin-collab";
import type { Awareness } from "y-protocols/awareness";
import type * as Y from "yjs";
import type {
  CollabBinding,
  CollabContext,
  EditorInstance,
  EditorModule,
  EditorMountContext,
  ViewPosition,
} from "../core/types";
import { ScrollPosition } from "./ui/position";
import { DomTextZoom, iconButton, undoButtons } from "./text-zoom";
import { FontButton } from "./text-font";
import { t } from "../i18n";
import { diagramEngine, diagramMarkup, lightDiagrams } from "./preview-diagrams";
import { dropEmptyLineMarkers } from "./milkdown-text";
import { embeddedPicture } from "./embedded-picture";
import { milkdownTypingFixes } from "./milkdown-keys";
import { crepeTexts, enhanceTopBar, TOP_BAR_CSS } from "./milkdown-ui";
import { symbolsKey, symbolsPlugin } from "./milkdown-symbols";
import { editorViewCtx } from "@milkdown/kit/core";

// The frame theme ships separate light/dark stylesheets; load the one matching the OS
// scheme so the editor doesn't render white-on-dark. Dynamic imports keep both lazy.
const prefersDark = (): boolean =>
  typeof window !== "undefined" &&
  !!window.matchMedia &&
  window.matchMedia("(prefers-color-scheme: dark)").matches;

function loadTheme(): void {
  if (prefersDark()) void import("@milkdown/crepe/theme/frame-dark.css");
  else void import("@milkdown/crepe/theme/frame.css");
}

// Markdown WYSIWYG editor (lazy-loaded), built on Milkdown's Crepe (batteries-included
// editor with toolbar + theme). It reformats Markdown on edit, so getText returns the
// original text until the user actually edits (we ignore changes during creation), and
// the byte-exact text editor + read-only preview stay available. Crepe creates
// asynchronously; getText falls back to the source until it is ready.

const STYLE_ID = "omnitext-milkdown-style";
// Lucide's image icon, as on the app's toolbar
// Lucide "hash"
const SYMBOLS_ICON = '<line x1="4" x2="20" y1="9" y2="9"/><line x1="4" x2="20" y1="15" y2="15"/><line x1="10" x2="8" y1="3" y2="21"/><line x1="16" x2="14" y1="3" y2="21"/>';
const PICTURE_ICON = '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>';

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  // Re-map Crepe's color tokens to the app palette (which already adapts to light/dark),
  // so the editor has crisp contrast and matches the rest of the UI in both themes.
  s.textContent = `
    .ot-milkdown { flex: 1 1 auto; min-height: 0; overflow: auto; background: var(--canvas); }
    .ot-milkdown .ot-diagram { overflow-x: auto; text-align: center; }
    .ot-milkdown .ot-diagram svg { max-width: 100%; height: auto; }
    .ot-milkdown .ot-diagram.is-graphviz svg { border-radius: 6px; }
    .ot-milkdown .milkdown {
      height: 100%;
      --crepe-color-background: var(--canvas);
      --crepe-color-on-background: var(--text);
      --crepe-color-surface: var(--chrome);
      --crepe-color-surface-low: var(--surface);
      --crepe-color-on-surface: var(--text);
      --crepe-color-on-surface-variant: var(--muted);
      /* Crepe colors toolbar/handle/menu icons with --crepe-color-outline, so it must
         be visible, not the subtle border tone. */
      --crepe-color-outline: var(--muted);
      --crepe-color-primary: var(--accent);
      --crepe-color-secondary: var(--surface);
      --crepe-color-on-secondary: var(--text);
      --crepe-color-hover: var(--surface-hover);
      --crepe-color-selected: var(--surface);
      --crepe-color-inline-code: var(--text);
      --crepe-color-inline-area: var(--surface);
    }
    .ot-milkdown .milkdown .ProseMirror {
      color: var(--text);
      /* the text size from the status bar slider; headings and code follow, being relative */
      --crepe-base-font-size: calc(16px * var(--ot-zoom, 1));
      font-size: var(--crepe-base-font-size);
      /* room to scroll the last line up to the middle of the screen */
      padding-bottom: 50vh;
    }
    /* the theme sizes checkboxes, bullets and numbers in fixed pixels: they follow the text size too.
       The 8px is the paragraph's own padding, which stays fixed. */
    .ot-milkdown .milkdown .milkdown-list-item-block li { gap: calc(10px * var(--ot-zoom, 1)); }
    .ot-milkdown .milkdown .milkdown-list-item-block li .label-wrapper { height: calc(24px * var(--ot-zoom, 1) + 8px); width: calc(24px * var(--ot-zoom, 1)); }
    .ot-milkdown .milkdown .milkdown-list-item-block li .label-wrapper .label { height: calc(24px * var(--ot-zoom, 1) + 8px); width: calc(24px * var(--ot-zoom, 1)); }
    .ot-milkdown .milkdown .milkdown-list-item-block li .label-wrapper svg { width: calc(24px * var(--ot-zoom, 1)); height: calc(24px * var(--ot-zoom, 1)); }
    /* the "small pictures" switch: thumbnails in the editor, the file keeps the pictures as they are */
    .ot-milkdown.ot-small-pictures .milkdown-image-block img,
    .ot-milkdown.ot-small-pictures .milkdown-image-inline img { height: auto !important; width: auto; max-height: 5em; max-width: 100%; }
    .ot-milkdown.ot-small-pictures .milkdown-image-block .image-resize-handle { display: none; }
    .ot-milkdown .ot-md-marked::before, .ot-milkdown .ot-md-marked::after, .ot-milkdown .ot-md-led::before, .ot-milkdown .ot-md-fence { color: var(--muted, #888); opacity: .75; font-weight: normal; font-style: normal; user-select: none; }
    .ot-milkdown .ot-md-marked::before { content: attr(data-md-open); }
    .ot-milkdown .ot-md-marked::after { content: attr(data-md-close); }
    .ot-milkdown del .ot-md-marked::before, .ot-milkdown del .ot-md-marked::after { display: inline-block; }
    .ot-milkdown .ot-md-led::before { content: attr(data-md-lead); white-space: pre; }
    .ot-milkdown .ot-md-led.crepe-placeholder::before { content: attr(data-md-lead) attr(data-placeholder); }
    .ot-milkdown .prosemirror-virtual-cursor { translate: var(--ot-md-caret, 0) 0; }
    .ot-milkdown .ot-md-fence { display: block; font: 14px ui-monospace, monospace; margin: 4px 0; }
    /* the written marker replaces the drawn bullet, except on checkboxes */
    .ot-milkdown.ot-md-symbols .milkdown-list-item-block li:not(:has(> .label-wrapper .checked, > .label-wrapper .unchecked)) > .label-wrapper { display: none; }
    /* the font picked in the status bar: on screen only, printing keeps the theme's; code keeps its own */
    @media screen {
      :root[data-markdown-font] .ot-milkdown .milkdown .ProseMirror { --crepe-font-title: var(--ot-markdown-font); --crepe-font-default: var(--ot-markdown-font); font-family: var(--ot-markdown-font); }
    }
    ${TOP_BAR_CSS}
    /* the theme paints the selection in --crepe-color-selected, our surface tone, which hardly shows */
    .ot-milkdown .milkdown .ProseMirror *::selection { background: color-mix(in srgb, var(--accent) 45%, transparent); }
    /* The theme pads the page 60px 120px, sized for a desktop window. On a phone that left about
       190px of a 432px screen for text, under 42px headings. Keep room on the left for the block
       handle, and bring the headings down to phone size. */
    @media (max-width: 600px) {
      .ot-milkdown .milkdown .ProseMirror { padding: 20px 16px 50vh 40px; }
      .ot-milkdown .milkdown .ProseMirror h1 { font-size: 1.875em; }
      .ot-milkdown .milkdown .ProseMirror h2 { font-size: 1.5em; }
      .ot-milkdown .milkdown .ProseMirror h3 { font-size: 1.25em; }
    }
  `;
  document.head.appendChild(s);
}

class MilkdownInstance implements EditorInstance {
  private crepe: Crepe | null = null;
  private ready = false;
  /** Resolves once the editor exists, so a session can bind whenever it starts. */
  private created: Promise<void> = Promise.resolve();
  private collabService: CollabService | null = null;
  private edited = false;
  private originalText = "";
  /** The markdown as the editor itself writes the loaded document, once it is ready. */
  private baseline: string | null = null;
  private root: HTMLElement | null = null;
  private wrap: HTMLElement | null = null;
  private place = new ScrollPosition(() => this.wrap);
  private zoom: DomTextZoom | null = null;
  private font: FontButton | null = null;
  private unTopBar: (() => void) | null = null;
  private pictureWatch: MutationObserver | null = null;

  private symbolsOn = false;

  /** A status bar switch remembered for every file; `apply` is told its state at once and on each press. */
  private switchButton(key: string, icon: string, label: string, apply: (on: boolean) => void): HTMLButtonElement {
    let on = false;
    try {
      on = localStorage.getItem(key) === "1";
    } catch {
      // storage off: the switch starts off
    }
    const set = (): void => {
      button.setAttribute("aria-pressed", String(on));
      apply(on);
    };
    const button = iconButton(icon, label, () => {
      on = !on;
      set();
      try {
        localStorage.setItem(key, on ? "1" : "0");
      } catch {
        // storage off: the choice lasts until the editor closes
      }
    });
    set();
    return button;
  }

  /** Shows or hides the Markdown symbols around formatted text. */
  private showSymbols(on: boolean): void {
    this.symbolsOn = on;
    this.root?.classList.toggle("ot-md-symbols", on);
    if (!this.ready) return; // applied once the editor exists
    this.crepe?.editor.action((c) => {
      const view = c.get(editorViewCtx);
      view.dispatch(view.state.tr.setMeta(symbolsKey, on).setMeta("addToHistory", false));
    });
  }

  /** The status bar switch that shows pictures as thumbnails. */
  private smallPicturesButton(root: HTMLElement): HTMLButtonElement {
    const button = this.switchButton("omnitext:mdSmallPictures", PICTURE_ICON, t("viewers.richMarkdown.smallPictures"), (on) =>
      root.classList.toggle("ot-small-pictures", on),
    );
    // only offered while the text has pictures
    const show = (): void => {
      const has = !!root.querySelector(".ProseMirror img:not(.ProseMirror-separator)"); // separators: the editor's own spacers
      if (button.hidden === has) button.hidden = !has;
    };
    this.pictureWatch = new MutationObserver(show);
    this.pictureWatch.observe(root, { subtree: true, childList: true });
    show();
    return button;
  }

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    ensureStyles();
    loadTheme();
    this.originalText = ctx.text;
    // A wrapper of our own, so fullscreen takes the bar along with the text.
    const wrap = document.createElement("div");
    wrap.className = "ot-zoom-wrap";
    const root = document.createElement("div");
    root.className = "ot-milkdown";
    wrap.appendChild(root);
    container.appendChild(wrap);
    this.wrap = wrap;
    this.root = root;
    const symbols = this.switchButton("omnitext:mdSymbols", SYMBOLS_ICON, t("viewers.richMarkdown.symbols"), (on) => this.showSymbols(on));
    this.font = new FontButton("markdown", wrap);
    this.zoom = new DomTextZoom(wrap, root, [...undoButtons(() => root.querySelector<HTMLElement>(".ProseMirror")), symbols, this.smallPicturesButton(root)], this.font.el);
    this.unTopBar = enhanceTopBar(root, wrap);

    // Web pictures show a placeholder until the user allows their site.
    const proxyDomURL = heldPictureProxy(ctx.text, ctx.filename ?? "", () => this.root);
    const texts = crepeTexts();
    const crepe = new Crepe({
      root,
      defaultValue: ctx.text,
      features: { [Crepe.Feature.TopBar]: true },
      featureConfigs: {
        ...texts,
        // without onUpload a picture is saved as a blob: address, which is gone after a restart
        [Crepe.Feature.ImageBlock]: { ...texts[Crepe.Feature.ImageBlock], proxyDomURL, onUpload: embeddedPicture },
        [Crepe.Feature.Placeholder]: { text: t("viewers.richMarkdown.placeholder") },
        // Mermaid and Graphviz code blocks show their drawing under the code
        [Crepe.Feature.CodeMirror]: {
          ...texts[Crepe.Feature.CodeMirror],
          renderPreview: (language: string, content: string, apply: (v: string | null) => void) => {
            const engine = diagramEngine(language);
            if (!engine || !content.trim()) return null;
            void diagramMarkup(engine, content).then(apply);
            return undefined;
          },
          previewLabel: t("app.editors.preview"),
          previewLoading: t("viewers.loading"),
          previewToggleText: (previewOnly: boolean) => (previewOnly ? t("viewers.diagram.edit") : t("viewers.diagram.hide")),
        },
      },
    });
    crepe.on((listener) => {
      listener.markdownUpdated((_ctx, markdown) => {
        if (!this.ready) return; // ignore changes emitted during creation
        // Opening a file is not an edit. The editor re-serializes what it loaded ("-" bullets,
        // table spacing) and reports that as an update, which marked every opened Markdown file
        // as having unsaved changes. Only a difference from its own first rendering counts.
        if (markdown === this.baseline) return;
        this.edited = true;
        ctx.onChange();
      });
    });
    crepe.editor.use(milkdownTypingFixes).use(symbolsPlugin);
    this.crepe = crepe;
    // Collaboration is registered before the editor is created, because that is when
    // Milkdown builds its plugin pipeline. The service sits idle until a session binds.
    this.created = import("@milkdown/plugin-collab")
      .then(({ collab }) => void crepe.editor.use(collab))
      .then(() => crepe.create())
      .then(() => {
        this.baseline = crepe.getMarkdown();
        this.ready = true;
        if (this.symbolsOn) this.showSymbols(true);
      })
      .catch((e: unknown) => console.error("milkdown create failed", e));
  }

  collab(): CollabBinding {
    return {
      bind: async (ctx: CollabContext) => {
        await this.created;
        const crepe = this.crepe;
        if (!crepe) return;
        const { collabServiceCtx } = await import("@milkdown/plugin-collab");
        crepe.editor.action((c) => {
          const service = c.get(collabServiceCtx);
          this.collabService = service;
          service.bindDoc(ctx.doc as unknown as Y.Doc).setAwareness(ctx.awareness as Awareness);
          // Exactly one peer puts a document into an empty session. applyTemplate does
          // nothing once the shared document has content, which is the joiner's case:
          // it takes what the others have rather than writing its own copy over it.
          if (ctx.seed) service.applyTemplate(this.getText());
          service.connect();
        });
        if (ctx.readOnly) crepe.setReadonly(true);
      },
      unbind: () => {
        this.collabService?.disconnect();
        this.collabService = null;
      },
    };
  }

  /** A copy with its code blocks whole (on screen they hold the visible lines) and diagrams without their code. */
  async printable(): Promise<HTMLElement | null> {
    const blocks = ".milkdown-code-block";
    const live = Array.from(this.root?.querySelectorAll(blocks) ?? []);
    if (!this.root || !live.length) return null;
    const { EditorView } = await import("@codemirror/view");
    const sheet = this.root.cloneNode(true) as HTMLElement;
    sheet.querySelectorAll(blocks).forEach((block, i) => {
      const drawing = block.querySelector(".preview > *");
      const code = live[i]!.querySelector<HTMLElement>(".cm-editor");
      const pre = document.createElement("pre");
      pre.className = "print-text";
      pre.textContent = (code && EditorView.findFromDOM(code)?.state.doc.toString()) ?? block.querySelector(".cm-content")?.textContent ?? "";
      block.replaceChildren(drawing ?? pre);
    });
    await lightDiagrams(sheet);
    return sheet;
  }

  statusItems(): HTMLElement | null {
    return this.zoom?.bar.el ?? null;
  }

  getText(): string {
    return this.edited && this.crepe ? dropEmptyLineMarkers(this.crepe.getMarkdown()) : this.originalText;
  }

  selection(): unknown {
    return null;
  }

  getPosition(): ViewPosition | null {
    return this.place.get();
  }

  setPosition(pos: ViewPosition): void {
    this.place.set(pos);
  }

  focus(): void {
    // asked before the editor exists (a new document): focus it once it is created
    const go = (): void => this.root?.querySelector<HTMLElement>(".milkdown [contenteditable]")?.focus();
    if (this.ready) go();
    else void this.created.then(go);
  }

  dispose(): void {
    this.collabService?.disconnect();
    this.collabService = null;
    this.crepe?.destroy().catch(() => {});
    this.crepe = null;
    this.unTopBar?.();
    this.unTopBar = null;
    this.pictureWatch?.disconnect();
    this.pictureWatch = null;
    this.font?.dispose();
    this.zoom?.dispose();
    this.zoom = null;
    this.wrap?.remove();
    this.wrap = null;
    this.root = null;
  }
}

export const milkdownEditor: EditorModule = {
  create: () => new MilkdownInstance(),
};
