// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const root = document.documentElement;
beforeEach(() => {
  localStorage.clear();
  root.removeAttribute("style");
  vi.resetModules();
});

describe("text editor font", () => {
  it("keeps one font for code and one for Markdown, for next time too", async () => {
    const m = await import("./text-font");
    const code = vi.fn();
    const off = m.followFont("code", code);
    m.storeFont("code", 'My "Mono"');
    m.storeFont("markdown", "Georgia");
    expect(code).toHaveBeenCalledExactlyOnceWith('My "Mono"');
    expect(root.style.getPropertyValue("--ot-code-font")).toMatch(/^"My \\"Mono\\"", ui-monospace/);
    expect(root.hasAttribute("data-markdown-font")).toBe(true);
    off();
    vi.resetModules();
    root.removeAttribute("style");
    const again = await import("./text-font");
    expect(again.savedFont("code")).toBe('My "Mono"');
    expect(root.style.getPropertyValue("--ot-code-font")).toContain("Mono");
  });

  it("goes back to the default font", async () => {
    const m = await import("./text-font");
    m.storeFont("code", "Menlo");
    m.storeFont("code", "");
    expect(root.style.getPropertyValue("--ot-code-font")).toBe("");
    expect(root.hasAttribute("data-code-font")).toBe(false);
    expect(localStorage.length).toBe(0);
  });

  it("offers the default font first in the list, and the device's next", async () => {
    const m = await import("./text-font");
    m.storeFont("code", "Menlo");
    const b = new m.FontButton("code", document.body);
    await vi.waitFor(() => expect(b.el.querySelector("select")).not.toBeNull());
    const select = b.el.querySelector("select")!;
    expect(select.value).toBe("Menlo");
    expect(select.options[0]!.textContent).toBe("Default font");
    select.value = "";
    select.dispatchEvent(new Event("change"));
    expect(m.savedFont("code")).toBe("");
    b.dispose();
  });
});
