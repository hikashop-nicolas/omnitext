// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { attachSheetKeys, pressKey } from "./sheet-keys";

const none = { shift: false, ctrl: false, alt: false };

function cell(value = "abc"): { input: HTMLInputElement; seen: KeyboardEvent[] } {
  document.body.innerHTML = '<div id="root"><table><tr><td data-rc="1:1"><input /></td></tr></table></div>';
  const input = document.querySelector("input")!;
  input.value = value;
  const seen: KeyboardEvent[] = [];
  input.addEventListener("keydown", (e) => seen.push(e));
  return { input, seen };
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("pressKey", () => {
  it("sends the key with the armed modifiers", () => {
    const { input, seen } = cell();
    pressKey(input, "ArrowDown", { shift: false, ctrl: true, alt: false });
    expect(seen.map((e) => [e.key, e.ctrlKey])).toEqual([["ArrowDown", true]]);
  });

  it("moves the caret itself when no handler takes an arrow", () => {
    const { input } = cell();
    input.setSelectionRange(2, 2);
    pressKey(input, "ArrowLeft", none);
    expect(input.selectionStart).toBe(1);
    pressKey(input, "ArrowRight", { ...none, shift: true });
    expect([input.selectionStart, input.selectionEnd]).toEqual([1, 2]);
  });

  it("leaves the caret alone when the sheet took the arrow", () => {
    const { input } = cell();
    input.addEventListener("keydown", (e) => e.preventDefault());
    input.setSelectionRange(2, 2);
    pressKey(input, "ArrowLeft", none);
    expect(input.selectionStart).toBe(2);
  });

  it("turns Tab into a step right from the end of the text, Shift+Tab left from its start", () => {
    const { input, seen } = cell();
    input.setSelectionRange(1, 1);
    pressKey(input, "Tab", none);
    expect(seen.map((e) => e.key)).toEqual(["Tab", "ArrowRight"]);
    expect(input.selectionStart).toBe(3);
    pressKey(input, "Tab", { ...none, shift: true });
    expect(seen.slice(2).map((e) => e.key)).toEqual(["Tab", "ArrowLeft"]);
  });

  it("makes Shift+Enter go up a cell", () => {
    const { input, seen } = cell();
    pressKey(input, "Enter", { ...none, shift: true });
    expect(seen.map((e) => e.key)).toEqual(["ArrowUp"]);
  });
});

describe("attachSheetKeys", () => {
  const coarse = (yes: boolean): void => {
    window.matchMedia = ((q: string) => ({ matches: yes && q.includes("coarse") })) as unknown as typeof window.matchMedia;
  };

  it("shows the row while a cell has the focus on a touch screen, and sends its keys there", () => {
    const { input, seen } = cell();
    coarse(true);
    const detach = attachSheetKeys(document.getElementById("root")!, () => true);
    const bar = document.querySelector<HTMLElement>(".ot-sheet-keys")!;
    expect(bar.hidden).toBe(true);
    input.focus();
    expect(bar.hidden).toBe(false);
    const keys = [...bar.querySelectorAll<HTMLButtonElement>("button")];
    keys.find((b) => b.textContent === "↓")!.click();
    expect(seen.map((e) => e.key)).toEqual(["ArrowDown"]);
    detach();
    expect(document.querySelector(".ot-sheet-keys")).toBeNull();
  });

  it("arms a modifier for one key only", () => {
    const { input, seen } = cell();
    coarse(true);
    attachSheetKeys(document.getElementById("root")!, () => true);
    input.focus();
    const keys = [...document.querySelectorAll<HTMLButtonElement>(".ot-sheet-key")];
    const shift = keys.find((b) => b.textContent === "⇧")!;
    shift.click();
    expect(shift.getAttribute("aria-pressed")).toBe("true");
    keys.find((b) => b.textContent === "↑")!.click();
    keys.find((b) => b.textContent === "↑")!.click();
    expect(seen.map((e) => e.shiftKey)).toEqual([true, false]);
    expect(shift.getAttribute("aria-pressed")).toBe("false");
  });

  it("stays hidden with the setting off or without a touch screen", () => {
    const { input } = cell();
    coarse(false);
    attachSheetKeys(document.getElementById("root")!, () => true);
    input.focus();
    expect(document.querySelector<HTMLElement>(".ot-sheet-keys")!.hidden).toBe(true);
  });
});
