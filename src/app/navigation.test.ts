import { describe, expect, it } from "vitest";
import { backStep, mountFromSnapshot, type BackScreen } from "./navigation";

const screen = (over: Partial<BackScreen> = {}): BackScreen => ({
  fullscreen: false,
  viewMenu: false,
  docSwitcher: false,
  palette: false,
  layer: false,
  editorDialog: false,
  editorBack: () => false,
  navDepth: 0,
  onWelcome: false,
  ...over,
});

describe("Android back", () => {
  it("undoes the innermost thing first", () => {
    const all = screen({ fullscreen: true, viewMenu: true, docSwitcher: true, palette: true, layer: true, editorDialog: true, editorBack: () => true, navDepth: 2 });
    expect(backStep(all)).toBe("exitFullscreen");
    expect(backStep({ ...all, fullscreen: false })).toBe("closeViewMenu");
    expect(backStep({ ...all, fullscreen: false, viewMenu: false })).toBe("closeDocSwitcher");
    expect(backStep({ ...all, fullscreen: false, viewMenu: false, docSwitcher: false })).toBe("closePalette");
    expect(backStep({ ...all, fullscreen: false, viewMenu: false, docSwitcher: false, palette: false })).toBe("escapeLayer");
    expect(backStep(screen({ editorDialog: true, editorBack: () => true }))).toBe("escapeEditorDialog");
  });

  it("lets the editor step back before leaving the document", () => {
    let asked = 0;
    expect(backStep(screen({ editorBack: () => (++asked, true), navDepth: 1 }))).toBe("editor");
    expect(asked).toBe(1);
    expect(backStep(screen({ navDepth: 1 }))).toBe("previousDocument");
  });

  it("does not ask the editor while something is open above it", () => {
    let asked = 0;
    backStep(screen({ palette: true, editorBack: () => (++asked, true) }));
    expect(asked).toBe(0);
  });

  it("closes the document, then leaves the app from the start screen", () => {
    expect(backStep(screen())).toBe("closeDocument");
    expect(backStep(screen({ onWelcome: true }))).toBe("leave");
  });
});

describe("Back to the archive", () => {
  const enc = { label: "utf-8", bom: false };
  it("reopens a streamed archive from its Blob and a read one from its bytes", () => {
    const blob = new Blob(["x"]);
    const streamed = mountFromSnapshot({ binary: true, blob, bytes: new Uint8Array([1]), filename: "a.zip", formatId: "archive", encoding: enc, fileHandle: null });
    expect(streamed).toMatchObject({ blob, bytes: null, binary: true, uri: "back://a.zip" });
    const read = mountFromSnapshot({ binary: true, bytes: new Uint8Array([1]), filename: "a.zip", formatId: "archive", encoding: enc, fileHandle: null });
    expect(read).toMatchObject({ blob: null, bytes: new Uint8Array([1]) });
  });

  it("reopens text as text, with no link when it had no name", () => {
    expect(mountFromSnapshot({ binary: false, text: "hi", filename: null, formatId: "markdown", encoding: enc, fileHandle: null })).toEqual({
      text: "hi",
      filename: null,
      formatId: "markdown",
      encoding: enc,
      fileHandle: null,
      uri: null,
    });
  });
});
