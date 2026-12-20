// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { EditorMountContext, HostAPI, TreeView } from "../core/types";
import { treeEditor } from "./tree.impl";

function open(value: unknown) {
  const text = JSON.stringify(value);
  const el = document.createElement("div");
  const editor = treeEditor.create({} as HostAPI);
  const stringify = vi.fn((v: unknown) => JSON.stringify(v));
  const onChange = vi.fn();
  const parse = vi.fn(() => { throw Error("the host already supplied the model"); });
  const ctx: EditorMountContext = {
    binary: false, bytes: null, text, model: text, view: "tree", onChange,
    format: { parse, serialize: String, toView: (model): TreeView => ({value: JSON.parse(String(model)), stringify}) },
  };
  editor.mount(el, ctx);
  expect(parse).not.toHaveBeenCalled();
  return { editor, el, stringify, onChange, text };
}

describe("large structured documents", () => {
  it("limits the initial DOM and only serializes on demand, including unrendered entries", () => {
    const rows = Array.from({length: 10000}, (_, id) => ({id, active: true, name: "test"}));
    const { editor, el, stringify, onChange, text } = open(rows);
    expect(editor.deferTextComparison).toBe(true);
    expect(el.querySelectorAll("input, textarea").length).toBeLessThan(150);
    expect(editor.getText()).toBe(text);
    const field = el.querySelector<HTMLInputElement>(".ot-leaf")!;
    for (const value of ["8", "80", "801"]) {
      field.value = value;
      field.dispatchEvent(new Event("input"));
    }
    expect(onChange).toHaveBeenCalledTimes(3);
    expect(stringify).not.toHaveBeenCalled();
    rows[0]!.id = 801;
    expect(editor.getText()).toBe(JSON.stringify(rows));
    expect(editor.getText()).toBe(JSON.stringify(rows));
    expect(stringify).toHaveBeenCalledTimes(1);
    field.value = "7";
    field.dispatchEvent(new Event("input"));
    expect(JSON.parse(editor.getText())[0].id).toBe(7);
    editor.dispose();
    expect(el.childElementCount).toBe(0);
  });

  it("shows appended entries without rendering the entire list, then pages without duplicating them", () => {
    const {editor, el} = open(Array.from({length: 150}, (_, i) => i));
    const values = () => [...el.querySelectorAll<HTMLInputElement>(".ot-leaf")].map(e => e.value);
    const click = (last = false) => {
      const buttons = el.querySelectorAll<HTMLButtonElement>(".ot-add");
      buttons[last ? buttons.length - 1 : 0]!.click();
    };
    const first = values().length;
    click(true);
    expect(values()).toHaveLength(first + 1);
    expect(values().at(-1)).toBe("");
    expect(JSON.parse(editor.getText())).toHaveLength(151);
    click();
    expect(values()).toHaveLength(first + 101);
    click();
    expect(values()).toEqual([...Array.from({ length: 150 }, (_, i) => String(i)), ""]);
  });

  it("keeps a manually expanded section open across structural edits", () => {
    const {el} = open({ rows: Array.from({ length: 60 }, (_, i) => i), other: { name: "x" } });
    const toggle = el.querySelector<HTMLButtonElement>('.ot-toggle[aria-expanded="false"]')!;
    toggle.click();
    expect(el.querySelectorAll(".ot-leaf")).toHaveLength(61);
    el.querySelector<HTMLButtonElement>(".ot-add")!.click();
    expect(el.querySelectorAll(".ot-leaf")).toHaveLength(62);
  });
});
