import { codeLines } from "./code-lines";
import { basicSetup } from "codemirror";
import { Compartment, EditorState, type Extension, type StateEffect } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { type Diagnostic as CmDiagnostic, linter, lintGutter } from "@codemirror/lint";
import { closeSearchPanel, gotoLine, openSearchPanel, searchPanelOpen } from "@codemirror/search";
import { findBar } from "./codemirror-find";
import { oneDark } from "@codemirror/theme-one-dark";
import type * as Y from "yjs"; // types only: the adapter itself is loaded on demand
import type {
  CollabBinding,
  CollabContext,
  EditorInstance,
  EditorModule,
  EditorMountContext,
  ViewPosition,
} from "../core/types";
import { clampZoom, followZoom, iconButton, listenZoomGestures, savedZoom, storeZoom, tabButton, undoButtons, ZoomBar } from "./text-zoom";
import { CODE_FONT, followFont, FontButton } from "./text-font";
import { t } from "../i18n";

// The universal text editor (lazy-loaded). It consumes the "text" view, so it is the
// fallback for any format. It pulls optional syntax highlighting and diagnostics from
// the active format, keeping CodeMirror entirely out of the core.

/** The shared document's field name. Every peer must agree on it, so it is fixed here. */
const SHARED_TEXT = "codemirror";

// Comfortable typography and spacing, applied in both themes.
const baseTheme = EditorView.theme({
  "&": { height: "100%" },
  ".cm-scroller": {
    fontFamily: CODE_FONT,
    lineHeight: "1.65",
  },
  ".cm-content": { padding: "12px 0" },
  ".cm-gutters": { border: "none", background: "transparent" },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 12px 0 14px" },
});

// Text size: the font size at 100 %.
const BASE_FONT = 13.5;
// On the scroller (text and gutters) only: the find bar and tooltips keep their size.
const fontTheme = (zoom: number): Extension => EditorView.theme({ ".cm-scroller": { fontSize: `${(BASE_FONT * zoom) / 100}px` } });

// Lucide-style outline icons, as on the app's toolbar.
const SEARCH_ICON = '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>';

// CodeMirror's own words (the search panel, Go to line), in the app's language.
const CM_PHRASES: [string, string][] = [
  ["Find", "find"],
  ["Replace", "replace"],
  ["next", "next"],
  ["previous", "previous"],
  ["all", "all"],
  ["match case", "matchCase"],
  ["regexp", "regexp"],
  ["by word", "byWord"],
  ["replace", "replaceOne"],
  ["replace all", "replaceAll"],
  ["close", "close"],
  ["Go to line", "goToLine"],
  ["go", "go"],
  ["current match", "currentMatch"],
  ["on line", "onLine"],
  ["replaced $ matches", "replacedMatches"],
  ["replaced match on line $", "replacedMatchOnLine"],
];
export const phrases = (): Extension =>
  EditorState.phrases.of(Object.fromEntries(CM_PHRASES.map(([en, id]) => [en, t(`code.cm.${id}`)])));

export const prefersDark = (): boolean =>
  typeof window !== "undefined" &&
  !!window.matchMedia &&
  window.matchMedia("(prefers-color-scheme: dark)").matches;

class CodeMirrorInstance implements EditorInstance {
  private lines = codeLines("");
  // Opening history and parking both need the text. Reuse its original string
  // until the first edit instead of flattening the CodeMirror document twice.
  private initialText: string | null = null;
  private view: EditorView | null = null;
  /** Holds the collaboration extension, so a session can start and end after mount. */
  private readonly collabSlot = new Compartment();
  private readonly zoomSlot = new Compartment();
  private zoom = savedZoom();
  private follow = (z: number): void => this.setZoom(z);
  private unfollow = followZoom(this.follow);
  // A new theme, even at the same size, makes CodeMirror measure its text again.
  private unfollowFont = followFont("code", () => this.view?.dispatch({ effects: this.zoomSlot.reconfigure(fontTheme(this.zoom)) }));
  private font: FontButton | null = null;
  private bar: ZoomBar | null = null;
  private pos: HTMLButtonElement | null = null;
  private wrap: HTMLElement | null = null;

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    this.initialText = ctx.text;
    this.lines = codeLines(ctx.text);
    const extensions: Extension[] = [
      basicSetup,
      this.lines.extension,
      findBar(),
      baseTheme,
      EditorView.lineWrapping,
      this.collabSlot.of([]),
      this.zoomSlot.of(fontTheme(this.zoom)),
      phrases(),
      EditorView.updateListener.of((u) => {
        // Remote edits arrive as ordinary document changes, which is what we want: they
        // mark the document dirty and drive autosave exactly as typing does.
        if (u.docChanged) {
          this.initialText = null;
          ctx.onChange();
        }
        if (u.docChanged || u.selectionSet) this.showPosition();
      }),
    ];
    if (prefersDark()) extensions.push(oneDark);
    const langExt = ctx.format?.language?.();
    if (langExt) extensions.push(langExt as Extension);

    // Surface the format's diagnostics in the gutter. For text-model formats the
    // model is the text, so we pass the document text as both model and text.
    const fmt = ctx.format;
    if (fmt?.validate) {
      extensions.push(lintGutter());
      extensions.push(
        linter((view) => {
          const text = view.state.doc.toString();
          const len = text.length;
          return fmt.validate!(text, text).map((d): CmDiagnostic => {
            const from = Math.max(0, Math.min(d.from ?? 0, len));
            const to = Math.max(from, Math.min(d.to ?? from, len));
            return { from, to, severity: d.severity, message: d.message };
          });
        }),
      );
    }

    // A wrapper of our own, so fullscreen takes the bar along with the text.
    const wrap = document.createElement("div");
    wrap.className = "cm-wrap";
    container.appendChild(wrap);
    this.wrap = wrap;
    this.view = new EditorView({
      parent: wrap,
      state: EditorState.create({ doc: ctx.text, extensions }),
    });
    this.buildBar(wrap);
    listenZoomGestures(this.view.scrollDOM, {
      zoom: () => this.zoom,
      anchor: (x, y) => this.anchorAt(x, y),
      apply: (z, a, from, y) => this.setZoom(z, a ? { ...a, from, y } : undefined),
      commit: () => storeZoom(this.zoom, this.follow),
    });
  }

  /** Search, cursor position (a tap opens Go to line), text size and fullscreen, for the status bar. */
  private buildBar(wrap: HTMLElement): void {
    const pos = document.createElement("button");
    pos.type = "button";
    pos.className = "cm-statusbar-pos";
    pos.addEventListener("click", () => {
      if (this.view) gotoLine(this.view);
    });
    const search = iconButton(SEARCH_ICON, t("code.search"), () => {
      const v = this.view;
      if (!v) return;
      if (searchPanelOpen(v.state)) closeSearchPanel(v);
      else openSearchPanel(v);
    });
    this.font = new FontButton("code", wrap);
    this.bar = new ZoomBar({
      wrap,
      lead: [search, ...undoButtons(() => this.view?.contentDOM), tabButton(() => this.insertTab()), pos],
      font: this.font.el,
      zoom: this.zoom,
      onInput: (z) => this.setZoom(z),
      onCommit: () => storeZoom(this.zoom, this.follow),
      onFullscreen: () => this.view?.requestMeasure(),
    });
    this.pos = pos;
    this.showPosition();
  }

  private insertTab(): void {
    const view = this.view;
    if (!view || view.state.readOnly || !view.state.facet(EditorView.editable)) return;
    view.dispatch(view.state.replaceSelection("\t"), { scrollIntoView: true, userEvent: "input" });
    view.focus();
  }

  statusItems(): HTMLElement | null {
    return this.bar?.el ?? null;
  }

  private showPosition(): void {
    const view = this.view;
    if (!view || !this.pos) return;
    const head = view.state.selection.main.head;
    const line = view.state.doc.lineAt(head);
    const vars = { line: line.number, col: head - line.from + 1 };
    this.pos.textContent = t("code.positionShort", vars);
    this.pos.title = t("code.position", vars);
  }

  /**
   * Changes the text size. With an anchor, the character `at` ends up `off` pixels above
   * screen height `y` (off as measured at size `from`, scaled with the text), so the text
   * stays under the fingers or the pointer.
   */
  private setZoom(zoom: number, anchor?: { at: number; off: number; from: number; y: number }): void {
    const view = this.view;
    const z = clampZoom(zoom);
    // at a size limit a pinch still moves the text along with the fingers
    if (!view || (z === this.zoom && !anchor)) return;
    const effects: StateEffect<unknown>[] = [];
    if (z !== this.zoom) {
      this.zoom = z;
      this.bar?.show(z);
      effects.push(this.zoomSlot.reconfigure(fontTheme(z)));
    }
    // CodeMirror places the character itself once the new size is laid out; a scroll set from
    // outside is undone by its own scroll anchoring.
    if (anchor) {
      const top = view.scrollDOM.getBoundingClientRect().top;
      const yMargin = anchor.y - top - (anchor.off * z) / anchor.from;
      effects.push(EditorView.scrollIntoView(anchor.at, { y: "start", yMargin }));
    }
    view.dispatch({ effects });
  }

  /** The character under a screen point, and how far below its top the point is. */
  private anchorAt(x: number, y: number): { at: number; off: number } | null {
    const view = this.view;
    if (!view) return null;
    const at = view.posAtCoords({ x, y }, false);
    const c = view.coordsAtPos(at);
    return c ? { at, off: y - c.top } : null;
  }

  matchesText(saved: string): boolean {
    return this.view ? this.lines.matches(this.view.state, saved) : saved === "";
  }

  getText(): string {
    return this.initialText ?? (this.view ? this.lines.read(this.view.state) : "");
  }

  /**
   * The whole document as plain text for printing. CodeMirror keeps only the lines around
   * the viewport in the DOM (about twenty of them), and print takes the DOM as it finds it,
   * so printing the live surface yields the first page of any long file. Highlighting is
   * lost here, which is the trade for printing all of it.
   */
  printable(): HTMLElement | null {
    const pre = document.createElement("pre");
    pre.className = "print-text";
    pre.textContent = this.getText();
    return pre;
  }

  selection(): unknown {
    return this.view ? this.view.state.selection.main : null;
  }

  /**
   * Collaboration, via y-codemirror.next: a Y.Text mirrors the document and remote
   * cursors come from awareness. Loaded on demand, so a session's cost is paid only by
   * someone who starts one.
   */
  collab(): CollabBinding {
    return {
      bind: async (ctx: CollabContext) => {
        const view = this.view;
        if (!view) return;
        const { yCollab } = await import("y-codemirror.next");
        const ytext = ctx.doc.getText(SHARED_TEXT) as Y.Text;

        if (ctx.seed) {
          // Exactly one peer populates the shared document, from what is on screen.
          if (ytext.length === 0) ytext.insert(0, view.state.doc.toString());
        } else {
          // A joiner adopts the session's text wholesale. Done before the extension is
          // attached, so this replacement is not mirrored back as an edit of its own.
          view.dispatch({
            changes: { from: 0, to: view.state.doc.length, insert: ytext.toString() },
          });
        }

        const extensions: Extension[] = [yCollab(ytext, ctx.awareness as never)];
        if (ctx.readOnly) extensions.push(EditorView.editable.of(false));
        view.dispatch({ effects: this.collabSlot.reconfigure(extensions) });
      },
      unbind: () => {
        this.view?.dispatch({ effects: this.collabSlot.reconfigure([]) });
      },
    };
  }

  /** The first line at the top of the view, so a different window size still lands on it. */
  getPosition(): ViewPosition | null {
    const view = this.view;
    if (!view || view.scrollDOM.clientHeight === 0) return null; // hidden: nothing to measure
    const top = view.lineBlockAtHeight(view.scrollDOM.getBoundingClientRect().top - view.documentTop);
    return { line: view.state.doc.lineAt(top.from).number };
  }

  setPosition(pos: ViewPosition): void {
    const line = typeof pos.line === "number" ? pos.line : 0;
    const view = this.view;
    if (!view || line < 1) return;
    const at = view.state.doc.line(Math.min(line, view.state.doc.lines)).from;
    // After the first measure, so line heights are real; the cursor moves too, or the keyboard
    // opening on a phone scrolls back to it.
    requestAnimationFrame(() => {
      if (this.view === view) view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "start" }) });
    });
  }

  focus(): void {
    this.view?.focus();
  }

  dispose(): void {
    this.unfollow();
    this.unfollowFont();
    this.font?.dispose();
    this.bar?.dispose();
    this.bar = null;
    this.wrap?.remove();
    this.wrap = null;
    this.view?.destroy();
    this.view = null;
    this.initialText = null;
  }
}

export const codemirrorEditor: EditorModule = {
  create(): EditorInstance {
    return new CodeMirrorInstance();
  },
};
