import { describe, expect, it, vi } from "vitest";
import { paletteEntries, type PaletteSources } from "./palette-entries";

const sources = (over: Partial<PaletteSources> = {}): PaletteSources => ({
  run: { newDocument: vi.fn(), open: vi.fn(), save: vi.fn(), print: vi.fn(), close: vi.fn(), settings: vi.fn(), formats: vi.fn(), transfer: vi.fn(), openFolder: vi.fn(), savePlaylist: vi.fn(), step: vi.fn(), switchTo: vi.fn(), changeEditor: vi.fn() },
  hasPlaylist: false,
  docs: [],
  exports: [],
  commands: [],
  views: [],
  ...over,
});

describe("paletteEntries", () => {
  it("lists the eight app actions when nothing else applies", () => {
    expect(paletteEntries(sources())).toHaveLength(8);
  });

  it("offers the transfer side that fits the device", () => {
    const recv = sources({ transfer: "receive" });
    const entries = paletteEntries(recv);
    expect(entries).toHaveLength(9);
    expect(entries[8]!.label).toBe("Receive from phone");
    entries[8]!.run();
    expect(recv.run.transfer).toHaveBeenCalled();
    expect(paletteEntries(sources({ transfer: "send" }))[8]!.label).toBe("Send a copy to computer");
  });

  it("offers only the file steps that exist", () => {
    const first = paletteEntries(sources({ siblings: { at: 0, count: 3 } }));
    const last = paletteEntries(sources({ siblings: { at: 2, count: 3 } }));
    expect(first).toHaveLength(9);
    expect(first[8].label).toContain("(1 / 3)");
    expect(last).toHaveLength(9);
    expect(last[8].label).toContain("(3 / 3)");
    const src = sources({ siblings: { at: 1, count: 3 } });
    const mid = paletteEntries(src);
    mid[8].run();
    mid[9].run();
    expect(src.run.step).toHaveBeenNthCalledWith(1, -1);
    expect(src.run.step).toHaveBeenNthCalledWith(2, 1);
  });

  it("skips the current view and switches to the others", () => {
    const src = sources({ views: [{ id: "codemirror", label: "Text" }, { id: "sheet", label: "Sheet" }], currentEditorId: "sheet" });
    const out = paletteEntries(src);
    expect(out).toHaveLength(9);
    expect(out[8].label).toContain("Text");
    out[8].run();
    expect(src.run.changeEditor).toHaveBeenCalledWith("codemirror");
  });

  it("names an untitled document and switches to it", () => {
    const src = sources({ docs: [{ id: "d1", filename: null }], hasPlaylist: true });
    const out = paletteEntries(src);
    expect(out).toHaveLength(10);
    out[9].run();
    expect(src.run.switchTo).toHaveBeenCalledWith("d1");
  });

  it("runs a command without waiting for it", () => {
    const run = vi.fn(() => Promise.resolve());
    const out = paletteEntries(sources({ commands: [{ title: "Sort", keybinding: "Ctrl+Alt+S", run }] }));
    expect(out[8].hint).toMatch(/S$/);
    expect(out[8].run()).toBeUndefined();
    expect(run).toHaveBeenCalledOnce();
  });
});
