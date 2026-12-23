// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import type { HostAPI } from "../core/types";
import { PptxCraftInstance } from "./pptxcraft.impl";

/** An editor on a stand-in engine that takes a while over every call, as on a busy or slow device. */
function slowEditor() {
  const engine = { text: "", editing: false, selected: false };
  const wait = () => new Promise((ok) => setTimeout(ok, 5));
  const inst = new PptxCraftInstance({ notifications: { error: (m: string) => { throw new Error(m); } } } as unknown as HostAPI);
  const log: string[] = [];
  let changes = 0;
  inst.onChange = () => void changes++;
  const session = {
    pointer: async ({ kind }: { kind: string }) => {
      await wait();
      if (kind === "doubleClick") engine.editing = true;
      if (kind === "down") engine.selected = true;
      return null;
    },
    execute: async (id: string, params: { text?: string }) => {
      await wait();
      log.push(id);
      if (id === "text.insert" && engine.editing) engine.text += params.text;
      if (id === "text.delete") engine.text = engine.text.slice(0, -1);
      if (id === "text.exit") engine.editing = false;
      if (id === "edit.deselect") engine.selected = false;
    },
    save: async () => new TextEncoder().encode(engine.text),
  };
  const root = document.body.appendChild(document.createElement("div"));
  Object.assign(inst, {
    session,
    root,
    input: document.createElement("textarea"),
    svg: { setPointerCapture: () => undefined },
    slideEl: document.createElement("div"),
    float: document.createElement("div"),
    original: new TextEncoder().encode("original"),
    needFonts: async () => undefined,
    refresh: async () => {
      await wait();
      inst.ov = { open: true, selection: engine.selected ? [{}] : [], text: engine.editing ? {} : undefined } as never;
      if (engine.text) inst.changed = true;
    },
  });
  const touch = (pointerId: number, detail = 1) => ({ pointerId, detail, button: 0, clientX: pointerId * 50, clientY: 10, pointerType: detail === 2 ? "mouse" : "touch", timeStamp: 0, preventDefault: () => undefined }) as unknown as PointerEvent;
  return {
    inst,
    engine,
    log,
    changes: () => changes,
    touch,
    type: (text: string) => { for (const data of text) inst.onBeforeInput({ inputType: "insertText", data, isComposing: false, preventDefault: () => undefined } as InputEvent); },
    press: (key: string) => inst.onKey(new KeyboardEvent("keydown", { key })),
  };
}

describe("typing in the presentation editor while the engine is busy", () => {
  it("keeps the keys typed right after the double-click that opens a text", async () => {
    const e = slowEditor();
    e.inst.onPointerDown(e.touch(1, 2));
    e.type("Helloo");
    e.press("Backspace");
    e.press("Escape");
    e.type("lost"); // the text is closed: these go nowhere
    await e.inst.commitPending();
    expect(e.engine.text).toBe("Hello");
    expect(e.log.at(-1)).toBe("text.exit");
  });

  it("saves the edit when Save comes right after typing", async () => {
    const e = slowEditor();
    e.inst.onPointerDown(e.touch(1, 2));
    e.type("Hello");
    expect(e.changes()).toBeGreaterThan(0); // unsaved from the first key, so that switching documents keeps it
    expect(new TextDecoder().decode(await e.inst.getBytes())).toBe("Hello");
  });

  it("does not show the format bar for the tap that began a pinch", async () => {
    const e = slowEditor();
    e.inst.onPointerDown(e.touch(1));
    e.inst.onPointerDown(e.touch(2));
    e.inst.onPointerUp(e.touch(1));
    e.inst.onPointerUp(e.touch(2));
    const seen: number[] = [];
    const watch = setInterval(() => seen.push(e.inst.ov.selection?.length ?? 0), 1);
    await e.inst.commitPending();
    clearInterval(watch);
    expect(Math.max(...seen)).toBe(0);
    expect(e.inst.undoingTap).toBe(false);
    expect(e.engine.selected).toBe(false);
  });
});
