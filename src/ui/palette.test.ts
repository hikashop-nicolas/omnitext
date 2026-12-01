// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { PaletteEntry } from "../core/palette";
import { createPalette, shortcutLabel } from "./palette";

const input = () => document.querySelector<HTMLInputElement>(".palette-input")!;
const labels = () => [...document.querySelectorAll("#palette-list li[role=option] span:first-child")].map((s) => s.textContent);
const key = (k: string) => input().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
const type = (text: string) => {
  input().value = text;
  input().dispatchEvent(new Event("input"));
};

describe("command palette", () => {
  const save = vi.fn();
  const open = vi.fn();
  const entries: PaletteEntry[] = [
    { label: "Open", hint: "Ctrl+O", run: open },
    { label: "Save", hint: "Ctrl+S", run: save },
    { label: "Export as PDF", run: () => undefined },
  ];
  const palette = createPalette();

  it("builds nothing until it is opened", () => {
    expect(document.querySelector(".palette-input")).toBeNull();
    expect(palette.isOpen()).toBe(false);
  });

  it("lists every entry, then filters as the user types", () => {
    palette.open(entries);
    expect(palette.isOpen()).toBe(true);
    expect(labels()).toEqual(["Open", "Save", "Export as PDF"]);
    type("sav");
    expect(labels()).toEqual(["Save"]);
    type("zzz");
    expect(labels()).toEqual([]);
    expect(document.querySelector(".palette-none")).not.toBeNull();
  });

  it("runs the highlighted entry on Enter and closes", () => {
    palette.open(entries);
    key("ArrowDown");
    expect(document.querySelector("[aria-selected=true]")?.textContent).toContain("Save");
    key("Enter");
    expect(save).toHaveBeenCalledOnce();
    expect(palette.isOpen()).toBe(false);
  });

  it("wraps around with ArrowUp and closes on Escape without running anything", () => {
    palette.open(entries);
    key("ArrowUp");
    expect(document.querySelector("[aria-selected=true]")?.textContent).toContain("Export as PDF");
    key("Escape");
    expect(palette.isOpen()).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it("writes shortcuts the platform's way", () => {
    expect(shortcutLabel("Ctrl+Alt+N", false)).toBe("Ctrl+Alt+N");
    expect(shortcutLabel("Ctrl+Alt+N", true)).toBe("⌘⌥N");
  });
});
