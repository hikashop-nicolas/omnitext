// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { Editor, editorViewCtx, rootCtx, serializerCtx, defaultValueCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { symbolsKey, symbolsPlugin } from "./milkdown-symbols";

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
    .use(symbolsPlugin)
    .create();
  const ed = editor;
  const view = ed.action((ctx) => ctx.get(editorViewCtx));
  return { view, markdown: () => ed.action((ctx) => ctx.get(serializerCtx)(ctx.get(editorViewCtx).state.doc)) };
}

const shown = (view: EditorView): string[] => [...view.dom.children].map((c) => c.textContent ?? "");
const toggle = (view: EditorView, on: boolean): void => view.dispatch(view.state.tr.setMeta(symbolsKey, on));

describe("Markdown symbols", () => {
  const MD = "## Title\n\nSome **bold** and _it_, `code`, ~~gone~~ and [a link](https://x.test).\n\n> quoted *word*\n";

  it("shows each block and mark the way the file writes it", async () => {
    const { view, markdown } = await open(MD);
    expect(shown(view)[0]).toBe("Title");
    toggle(view, true);
    expect(shown(view)).toEqual([
      "## Title",
      "Some **bold** and _it_, `code`, ~~gone~~ and [a link](https://x.test).",
      "> quoted *word*",
    ]);
    expect(markdown()).toBe(MD); // shown, never written
  });

  it("nests marks inside one another", async () => {
    const { view } = await open("**bold *both*** end\n");
    toggle(view, true);
    expect(shown(view)[0]).toBe("**bold *both*** end");
  });

  it("writes list markers, and leaves checkboxes to their box", async () => {
    const { view } = await open("- one\n- two\n\n1. first\n2. second\n\n- [ ] task\n");
    toggle(view, true);
    const items = [...view.dom.querySelectorAll("li")].map((li) => li.textContent);
    expect(items).toEqual(["- one", "- two", "1. first", "2. second", "task"]);
  });

  it("follows edits and goes away when turned off", async () => {
    const { view } = await open("plain text\n");
    toggle(view, true);
    const { schema } = view.state;
    view.dispatch(view.state.tr.addMark(1, 6, schema.marks.strong!.create()));
    expect(shown(view)[0]).toBe("**plain** text");
    toggle(view, false);
    expect(shown(view)[0]).toBe("plain text");
  });

  // the line as drawn, with | where the cursor stands among the symbols
  const withCursor = (view: EditorView): string => {
    const { from } = view.state.selection;
    const here = symbolsKey.getState(view.state)!.set.find(from, from).sort((a, b) => a.spec.side - b.spec.side);
    const text = (side: (n: number) => boolean): string =>
      here.filter((d) => side(d.spec.side)).map((d) => d.spec.key.replace(/^[a-z][-\d.]*/, "")).join("");
    return `${text((n) => n < 0)}|${text((n) => n >= 0)}`;
  };
  const cursorAt = (view: EditorView, pos: number): void =>
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));

  it("puts the cursor on the side of a symbol where typing lands", async () => {
    const { view } = await open("**bold** x *it **both***\n");
    toggle(view, true);
    cursorAt(view, 5); // after "bold", still bold
    expect(withCursor(view)).toBe("|**");
    view.dispatch(view.state.tr.setStoredMarks([])); // bold turned off
    expect(withCursor(view)).toBe("**|");
    cursorAt(view, 1); // at the start of a line typing takes the marks that follow
    expect(withCursor(view)).toBe("**|");
    cursorAt(view, 8); // before "it", still plain
    expect(withCursor(view)).toBe("|*");
    cursorAt(view, view.state.doc.child(0).content.size + 1);
    expect(withCursor(view)).toBe("|***");
  });

  it("keeps the symbols' elements while typing next to them", async () => {
    const { view } = await open("**bold**\n");
    toggle(view, true);
    cursorAt(view, 5);
    const before = [...view.dom.querySelectorAll(".ot-md-sym")];
    view.dispatch(view.state.tr.insertText("er"));
    expect(shown(view)[0]).toBe("**bolder**");
    const after = [...view.dom.querySelectorAll(".ot-md-sym")];
    expect(after.length).toBe(2);
    expect(after.every((e, i) => e === before[i])).toBe(true);
  });
});
