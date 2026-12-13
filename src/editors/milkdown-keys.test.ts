// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { Editor, editorViewCtx, rootCtx, serializerCtx, defaultValueCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { trailing } from "@milkdown/kit/plugin/trailing";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { milkdownTypingFixes } from "./milkdown-keys";

let editor: Editor | null = null;
afterEach(async () => {
  await editor?.destroy();
  editor = null;
});

async function open(md: string): Promise<{ view: EditorView; markdown: () => string }> {
  const root = document.createElement("div");
  document.body.appendChild(root);
  editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, root);
      ctx.set(defaultValueCtx, md);
    })
    .use(commonmark)
    .use(gfm)
    .use(trailing) // its appended paragraph is what made the editor forget the shortcut
    .use(milkdownTypingFixes)
    .create();
  const ed = editor;
  const view = ed.action((ctx) => ctx.get(editorViewCtx));
  return { view, markdown: () => ed.action((ctx) => ctx.get(serializerCtx)(ctx.get(editorViewCtx).state.doc)) };
}

/** Types text at the cursor the way the view does, so input rules run. */
function type(view: EditorView, text: string): void {
  for (const ch of text) {
    const { from, to } = view.state.selection;
    const handled = view.someProp("handleTextInput", (f) => f(view, from, to, ch, () => view.state.tr.insertText(ch, from, to)));
    if (!handled) view.dispatch(view.state.tr.insertText(ch, from, to));
  }
}

function backspace(view: EditorView): void {
  const event = new KeyboardEvent("keydown", { key: "Backspace", keyCode: 8 });
  view.someProp("handleKeyDown", (f) => f(view, event));
}

function cursorAtEnd(view: EditorView): void {
  const end = view.state.doc.content.size - 2;
  view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(end), -1)));
}

describe("rich Markdown typing fixes", () => {
  it("gives the dash back on Backspace right after it became a bullet", async () => {
    const { view, markdown } = await open("");
    type(view, "- ");
    expect(view.state.doc.firstChild?.type.name).toBe("bullet_list");
    // a phone keyboard moves the selection in between, which the editor's own undo did not survive
    view.dispatch(view.state.tr.setSelection(view.state.selection));
    backspace(view);
    expect(view.state.doc.firstChild?.type.name).toBe("paragraph");
    expect(markdown()).toContain("-");
  });

  it("ends a numbered list on Backspace in its empty last item, without an indented line", async () => {
    const { view, markdown } = await open("1. one\n2. two\n");
    cursorAtEnd(view);
    view.dispatch(view.state.tr.split(view.state.selection.from, 2)); // a new, empty third item
    backspace(view);
    const list = view.state.doc.firstChild!;
    expect(list.childCount).toBe(2);
    expect(list.lastChild!.childCount).toBe(1); // nothing joined into the item above
    expect(markdown()).not.toMatch(/3\./);
  });

  it("makes a checkbox from [ ] at the start of a line", async () => {
    const { view } = await open("");
    type(view, "[ ] ");
    const item = view.state.doc.firstChild?.firstChild;
    expect(item?.type.name).toBe("list_item");
    expect(item?.attrs.checked).toBe(false);
  });
});
