// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { state } from "../app/state";
import { EditorRegistry } from "../core/registries";
import type { EditorDescriptor, EditorResolution } from "../core/types";
import { encodingPillLabel, lineEndingLabel } from "./encoding-pill";
import { initViewSwitcher } from "./view-switcher";

const editor = (id: string, extra: Partial<EditorDescriptor["manifest"]> = {}): EditorDescriptor => ({
  manifest: { kind: "editor", id, consumesViews: ["text"], ...extra },
  load: () => Promise.reject(new Error("not loaded in this test")),
});
const choice = (d: EditorDescriptor): EditorResolution => ({ editor: d, view: "text", reason: "view" });

describe("view switcher", () => {
  const a = editor("codemirror");
  const b = editor("table");
  const c = editor("tree");
  const pdf = editor("pdfcraft", { soleView: true });
  const editors = new EditorRegistry();
  for (const d of [a, b, c, pdf]) editors.register(d);
  const changeEditor = vi.fn<(id: string) => void>();
  let sw: ReturnType<typeof initViewSwitcher>;
  const btn = () => document.getElementById("view-btn") as HTMLButtonElement;

  beforeEach(() => {
    document.body.innerHTML = '<div id="status"><button id="enc-btn"></button><button id="view-btn"><span id="view-label"></span></button></div>';
    changeEditor.mockClear();
    sw = initViewSwitcher({ editors, changeEditor, refreshStatusBar: () => undefined });
    state.session = { editorId: "codemirror" } as typeof state.session;
  });

  it("hides the button with one view or for an editor that is the only view", () => {
    sw.populate([choice(a)], "codemirror");
    expect(btn().hidden).toBe(true);
    sw.populate([choice(pdf), choice(a)], "pdfcraft");
    expect(btn().hidden).toBe(true);
    sw.populate([choice(a), choice(b)], "codemirror");
    expect(btn().hidden).toBe(false);
    expect(state.viewChoices).toHaveLength(2);
  });

  it("toggles straight to the other of two views", () => {
    sw.populate([choice(a), choice(b)], "codemirror");
    btn().click();
    expect(changeEditor).toHaveBeenCalledWith("table");
    expect(sw.isPopoverOpen()).toBe(false);
  });

  it("offers three or more views in a popover, the current one marked", () => {
    sw.populate([choice(a), choice(b), choice(c)], "codemirror");
    btn().click();
    expect(sw.isPopoverOpen()).toBe(true);
    const items = [...document.querySelectorAll<HTMLButtonElement>(".view-pop button")];
    expect(items).toHaveLength(3);
    expect(items[0]!.getAttribute("aria-current")).toBe("true");
    items[2]!.click();
    expect(changeEditor).toHaveBeenCalledWith("tree");
    expect(sw.isPopoverOpen()).toBe(false);
  });

  it("moves an editor's status items into the status bar, before the encoding pill", () => {
    const items = document.createElement("span");
    sw.place({ statusItems: () => items } as never);
    expect(items.classList.contains("status-items")).toBe(true);
    expect(items.nextElementSibling?.id).toBe("enc-btn");
    sw.place({} as never);
    expect(document.querySelector(".status-items")).toBeNull();
  });
});

describe("encoding pill", () => {
  it("names the decode, the BOM and the line ending", () => {
    expect(encodingPillLabel({ label: "utf-8", bom: false }, "lf")).toBe("utf-8 · LF");
    expect(encodingPillLabel({ label: "utf-16le", bom: true }, "crlf")).toBe("utf-16le · BOM · CRLF");
    expect(encodingPillLabel({ label: "windows-1252", bom: false }, "none")).toBe("windows-1252");
    expect(lineEndingLabel("cr")).toBe("CR");
    expect(lineEndingLabel(undefined)).toBe("");
  });
});
