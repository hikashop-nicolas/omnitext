// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { Editor, editorViewCtx, rootCtx, serializerCtx, defaultValueCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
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
});
