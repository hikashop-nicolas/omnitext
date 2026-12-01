// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { popupMenu } from "./menu";

function setup(): { host: HTMLElement; anchor: HTMLButtonElement } {
  document.body.innerHTML = "";
  const host = document.createElement("div");
  const anchor = document.createElement("button");
  host.appendChild(anchor);
  document.body.appendChild(host);
  return { host, anchor };
}

const press = (target: EventTarget): boolean => target.dispatchEvent(new Event("pointerdown", { bubbles: true }));

describe("popupMenu", () => {
  it("renders items, separators and shortcut labels, and runs a choice once closed", () => {
    const { host, anchor } = setup();
    const run = vi.fn();
    const m = popupMenu(host, anchor, [{ label: "A", run, keys: "Ctrl+A" }, "sep", { label: "B", run: () => {}, on: true }], { className: "menu" });
    const buttons = m.el.querySelectorAll("button");
    expect(buttons.length).toBe(2);
    expect(m.el.querySelector(".sep")).not.toBeNull();
    expect(buttons[0]!.querySelector(".keys")?.textContent).toBe("Ctrl+A");
    expect(buttons[1]!.classList.contains("on")).toBe(true);
    buttons[0]!.click();
    expect(run).toHaveBeenCalledOnce();
    expect(m.el.isConnected).toBe(false);
  });

  it("closes on a press elsewhere but not on its anchor", () => {
    const { host, anchor } = setup();
    const onClose = vi.fn();
    const m = popupMenu(host, anchor, [{ label: "A", run: () => {} }], { className: "menu", onClose });
    press(anchor);
    expect(m.el.isConnected).toBe(true);
    press(document.body);
    expect(m.el.isConnected).toBe(false);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("closes on Escape only when asked to", () => {
    const { host, anchor } = setup();
    const quiet = popupMenu(host, anchor, [{ label: "A", run: () => {} }], { className: "menu" });
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(quiet.el.isConnected).toBe(true);
    const esc = popupMenu(host, anchor, [{ label: "A", run: () => {} }], { className: "menu", escape: true });
    expect(quiet.el.isConnected).toBe(false); // one menu per host
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(esc.el.isConnected).toBe(false);
  });

  it("leaves no listener on document once closed", () => {
    const { host, anchor } = setup();
    const add = vi.spyOn(document, "addEventListener");
    const remove = vi.spyOn(document, "removeEventListener");
    popupMenu(host, anchor, [{ label: "A", run: () => {} }], { className: "menu", escape: true }).close();
    expect(remove.mock.calls.map((c) => c[1])).toEqual(expect.arrayContaining(add.mock.calls.map((c) => c[1])));
    add.mockRestore();
    remove.mockRestore();
  });
});
