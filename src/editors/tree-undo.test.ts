// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorMountContext, HostAPI, TreeView } from "../core/types";
import { treeEditor } from "./tree.impl";

function open(value: unknown) {
  const text = JSON.stringify(value);
  const el = document.createElement("div");
  document.body.appendChild(el);
  const editor = treeEditor.create({} as HostAPI);
  const ctx: EditorMountContext = {
    binary: false, bytes: null, text, model: text, view: "tree", onChange: vi.fn(),
    format: { parse: JSON.parse, serialize: String, toView: (model): TreeView => ({ value: JSON.parse(String(model)), stringify: (v) => JSON.stringify(v) }) },
  };
  editor.mount(el, ctx);
  const bar = editor.statusItems!()!;
  const undo = bar.querySelector<HTMLButtonElement>("button[aria-label='Undo']")!;
  const redo = bar.querySelector<HTMLButtonElement>("button[aria-label='Redo']")!;
  const json = () => JSON.parse(editor.getText());
  return { el, editor, undo, redo, json };
}
const type = (f: HTMLTextAreaElement | HTMLInputElement, v: string) => {
  f.value = v;
  f.dispatchEvent(new Event("input", { bubbles: true }));
};

beforeEach(() => localStorage.clear());

describe("tree editor undo", () => {
  it("undoes a burst of typing in one step, and redoes it", () => {
    const { el, undo, redo, json } = open({ name: "x", n: 1 });
    expect(undo.disabled).toBe(true);
    const leaf = el.querySelector<HTMLTextAreaElement>(".ot-leaf")!;
    leaf.dispatchEvent(new Event("focus"));
    type(leaf, "xy");
    type(leaf, "xyz");
    expect(json()).toEqual({ name: "xyz", n: 1 });
    expect(undo.disabled).toBe(false);
    undo.click();
    expect(json()).toEqual({ name: "x", n: 1 });
    expect(el.querySelector<HTMLTextAreaElement>(".ot-leaf")!.value).toBe("x");
    expect(redo.disabled).toBe(false);
    redo.click();
    expect(json()).toEqual({ name: "xyz", n: 1 });
  });

  it("undoes adding, removing and renaming, in order", () => {
    const { el, undo, json } = open({ a: 1, b: 2 });
    el.querySelector<HTMLButtonElement>(".ot-add")!.click();
    expect(Object.keys(json())).toEqual(["a", "b", "field"]);
    el.querySelector<HTMLButtonElement>(".ot-del")!.click();
    expect(Object.keys(json())).toEqual(["b", "field"]);
    const key = el.querySelector<HTMLInputElement>(".ot-keyinput")!;
    key.value = "renamed";
    key.dispatchEvent(new Event("change"));
    expect(Object.keys(json())).toEqual(["renamed", "field"]);
    undo.click();
    expect(Object.keys(json())).toEqual(["b", "field"]);
    undo.click();
    expect(json()).toEqual({ a: 1, b: 2, field: "" });
    undo.click();
    expect(json()).toEqual({ a: 1, b: 2 });
    expect(undo.disabled).toBe(true);
  });

  it("answers Ctrl+Z and Ctrl+Y in a field, and a new edit drops the redo", () => {
    const { el, redo, json } = open({ a: "1" });
    const leaf = el.querySelector<HTMLTextAreaElement>(".ot-leaf")!;
    type(leaf, "2");
    const key = (k: string) => el.querySelector(".ot-leaf")!.dispatchEvent(new KeyboardEvent("keydown", { key: k, ctrlKey: true, bubbles: true, cancelable: true }));
    key("z");
    expect(json()).toEqual({ a: "1" }); // the value as it was, still text
    key("y");
    expect(json()).toEqual({ a: 2 });
    key("z");
    el.querySelector<HTMLButtonElement>(".ot-add")!.click();
    expect(redo.disabled).toBe(true);
  });

  it("keeps a closed branch closed across Undo", () => {
    const { el, undo } = open({ inner: { deep: 1 }, x: 1 });
    const toggles = () => [...el.querySelectorAll<HTMLButtonElement>(".ot-toggle")];
    toggles()[1]!.click(); // close "inner"
    expect(toggles()[1]!.getAttribute("aria-expanded")).toBe("false");
    [...el.querySelectorAll<HTMLButtonElement>(".ot-del")].at(-1)!.click(); // remove "x"
    undo.click();
    expect(toggles()[1]!.getAttribute("aria-expanded")).toBe("false");
  });

  it("does nothing while locked", () => {
    const { el, undo, json, editor } = open({ a: 1 });
    el.querySelector<HTMLButtonElement>(".ot-add")!.click();
    editor.statusItems!()!.querySelector<HTMLButtonElement>("button[aria-pressed]")!.click();
    expect(undo.disabled).toBe(true);
    undo.click();
    expect(Object.keys(json())).toEqual(["a", "field"]);
  });
});
