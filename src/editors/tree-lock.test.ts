// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorMountContext, HostAPI, TreeView } from "../core/types";
import { treeEditor } from "./tree.impl";

function open(value: unknown, readOnly = false) {
  const text = JSON.stringify(value);
  const el = document.createElement("div");
  document.body.appendChild(el);
  const editor = treeEditor.create({} as HostAPI);
  const onChange = vi.fn();
  const ctx: EditorMountContext = {
    binary: false, bytes: null, text, model: text, view: "tree", onChange, readOnly,
    format: { parse: JSON.parse, serialize: String, toView: (model): TreeView => ({ value: JSON.parse(String(model)), stringify: (v) => JSON.stringify(v) }) },
  };
  editor.mount(el, ctx);
  const bar = editor.statusItems?.() ?? null;
  return { editor, el, bar, onChange };
}
const lockButton = (bar: HTMLElement | null) => bar?.querySelector<HTMLButtonElement>("button[aria-pressed]") ?? null;

beforeEach(() => localStorage.clear());

describe("tree editor lock", () => {
  it("locks every field and remembers the choice for the next file", () => {
    const { el, bar, editor } = open({ name: "a long value", list: [1, 2] });
    const lock = lockButton(bar)!;
    expect(lock.getAttribute("aria-pressed")).toBe("false");
    expect(el.querySelector<HTMLTextAreaElement>(".ot-leaf")!.readOnly).toBe(false);
    lock.click();
    expect(lock.getAttribute("aria-pressed")).toBe("true");
    expect(el.querySelector(".ot-tree")!.classList.contains("ot-locked")).toBe(true);
    expect([...el.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")].every((f) => f.readOnly)).toBe(true);
    editor.dispose();
    const next = open({ other: 1 });
    expect(lockButton(next.bar)!.getAttribute("aria-pressed")).toBe("true");
    expect(next.el.querySelector<HTMLTextAreaElement>(".ot-leaf")!.readOnly).toBe(true);
  });

  it("stays locked with no toggle when the host cannot save", () => {
    const { el, bar } = open({ name: "x" }, true);
    expect(lockButton(bar)).toBeNull();
    expect(el.querySelector<HTMLTextAreaElement>(".ot-leaf")!.readOnly).toBe(true);
  });

  it("commits a value on Enter and keeps Shift+Enter for a new line", () => {
    const { el, editor, onChange } = open({ name: "x" });
    const leaf = el.querySelector<HTMLTextAreaElement>(".ot-leaf")!;
    leaf.value = "[1]";
    leaf.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(onChange).toHaveBeenCalled();
    expect(JSON.parse(editor.getText())).toEqual({ name: [1] });
    const shift = new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true, cancelable: true });
    el.querySelector<HTMLTextAreaElement>(".ot-leaf")!.dispatchEvent(shift);
    expect(shift.defaultPrevented).toBe(false);
  });

  it("removes its bar and wrapper on dispose", () => {
    const { el, editor } = open({ a: 1 });
    editor.dispose();
    expect(el.children).toHaveLength(0);
  });
});
