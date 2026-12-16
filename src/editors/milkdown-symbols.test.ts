// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { Editor, editorViewCtx, rootCtx, serializerCtx, defaultValueCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { backspaceSymbol, symbolsKey, symbolsPlugin } from "./milkdown-symbols";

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

// The text with the symbols CSS draws from the attributes.
const drawn = (n: Node): string => {
  if (!(n instanceof HTMLElement)) return n.textContent ?? "";
  const { mdLead = "", mdOpen = "", mdClose = "" } = n.dataset;
  return mdLead + mdOpen + [...n.childNodes].map(drawn).join("") + mdClose;
};
const shown = (view: EditorView): string[] => [...view.dom.children].map(drawn);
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
    const mixed = await open("**bold ~~gone~~** ~~x **y**~~ *a **b** c*\n");
    toggle(mixed.view, true);
    expect(shown(mixed.view)[0]).toBe("**bold ~~gone~~** ~~x **y**~~ *a **b** c*");
  });

  it("writes list markers, and leaves checkboxes to their box", async () => {
    const { view } = await open("- one\n- two\n\n1. first\n2. second\n\n- [ ] task\n");
    toggle(view, true);
    const items = [...view.dom.querySelectorAll("li")].map(drawn);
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

  const cursorAt = (view: EditorView, pos: number): void =>
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));

  it("puts no uneditable element in a line of text, where Android closes the keyboard", async () => {
    const { view } = await open("# **bold** x *it **both***\n\n> - [a](https://x.test) `c`\n");
    toggle(view, true);
    expect(shown(view)[0]).toBe("# **bold** x *it **both***");
    expect(view.dom.querySelectorAll("[contenteditable=false]").length).toBe(0);
  });

  it("keeps the element and text node being typed in", async () => {
    const { view } = await open("**bold**\n");
    toggle(view, true);
    cursorAt(view, 5);
    const el = view.dom.querySelector(".ot-md-marked")!;
    const text = el.firstChild;
    view.dispatch(view.state.tr.insertText("er"));
    expect(shown(view)[0]).toBe("**bolder**");
    expect(view.dom.querySelector(".ot-md-marked")).toBe(el);
    expect(el.firstChild).toBe(text);
  });

  it.each([
    ["**hello**", "**hello*"],
    ["x *it*", "x *it"],
    ["a `code`", "a `code"],
    ["**bold *both***", "**bold *both**"],
    ["[a](https://x.test)", "[a](https://x.test"],
  ])("deletes the last symbol of %s with Backspace", async (md, left) => {
    const { view } = await open(`${md}\n`);
    const end = view.state.doc.child(0).content.size + 1;
    const outside = (): void => {
      cursorAt(view, end);
      view.dispatch(view.state.tr.setStoredMarks([]));
    };
    outside();
    expect(backspaceSymbol(view.state)).toBeNull(); // symbols off: the letter goes, as usual
    toggle(view, true);
    cursorAt(view, end);
    if (!md.includes("`") && !md.includes("[")) expect(backspaceSymbol(view.state)).toBeNull(); // still inside: the letter goes
    outside();
    view.dispatch(backspaceSymbol(view.state)!);
    expect(shown(view)[0]).toBe(left);
    expect(view.state.selection.from).toBe(view.state.doc.child(0).content.size + 1);
  });

  it("does the same for a phone keyboard, which deletes the letter without a key", async () => {
    const { view } = await open("**hello**\n");
    toggle(view, true);
    const deleteLetter = (): void => {
      cursorAt(view, 6);
      view.dispatch(view.state.tr.setStoredMarks([]));
      view.dispatch(view.state.tr.delete(5, 6));
    };
    deleteLetter(); // someone else's edit
    expect(shown(view)[0]).toBe("**hell**");
    view.dispatch(view.state.tr.insertText("o", 5));
    view.dom.dispatchEvent(new InputEvent("beforeinput", { inputType: "deleteContentBackward", bubbles: true }));
    deleteLetter();
    expect(shown(view)[0]).toBe("**hello*");
    expect(view.state.selection.from).toBe(9);
  });
});
