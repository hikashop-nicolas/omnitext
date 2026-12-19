import { describe, expect, it } from "vitest";
import { hostShortcut } from "./shortcuts";

const key = (code: string, key: string, mods: { ctrl?: boolean; meta?: boolean; alt?: boolean; shift?: boolean; altGr?: boolean } = {}) => ({
  code,
  key,
  ctrlKey: !!mods.ctrl,
  metaKey: !!mods.meta,
  altKey: !!mods.alt,
  shiftKey: !!mods.shift,
  getModifierState: (k: string) => k === "AltGraph" && !!mods.altGr,
});

describe("hostShortcut", () => {
  it("maps Ctrl or Cmd with a letter", () => {
    expect(hostShortcut(key("KeyS", "s", { ctrl: true }), false)).toBe("save");
    expect(hostShortcut(key("KeyO", "o", { meta: true }), false)).toBe("open");
    expect(hostShortcut(key("KeyK", "K", { ctrl: true }), false)).toBe("palette");
    expect(hostShortcut(key("KeyP", "p", { ctrl: true }), false)).toBe("print");
  });

  it("leaves plain keys, Shift combinations and unknown letters to the page", () => {
    expect(hostShortcut(key("KeyS", "s"), false)).toBeNull();
    expect(hostShortcut(key("KeyS", "S", { ctrl: true, shift: true }), false)).toBeNull();
    expect(hostShortcut(key("KeyN", "n", { ctrl: true }), false)).toBeNull();
  });

  it("uses Ctrl+Alt for the host's own actions, by physical key", () => {
    expect(hostShortcut(key("KeyN", "n", { ctrl: true, alt: true }), false)).toBe("newDocument");
    expect(hostShortcut(key("KeyW", "∑", { meta: true, alt: true }), false)).toBe("close");
    expect(hostShortcut(key("Comma", ",", { ctrl: true, alt: true }), false)).toBe("settings");
    expect(hostShortcut(key("KeyS", "s", { ctrl: true, alt: true }), false)).toBeNull();
  });

  it("lets AltGr type its characters", () => {
    expect(hostShortcut(key("KeyN", "ń", { ctrl: true, alt: true, altGr: true }), false)).toBeNull();
    expect(hostShortcut(key("KeyW", "w", { ctrl: true, alt: true, altGr: true }), false)).toBeNull();
  });

  it("steps between files only when there are some", () => {
    const left = key("BracketLeft", "[", { ctrl: true, alt: true });
    expect(hostShortcut(left, true)).toBe("prevFile");
    expect(hostShortcut(key("BracketRight", "]", { ctrl: true, alt: true }), true)).toBe("nextFile");
    expect(hostShortcut(left, false)).toBeNull();
  });
});
