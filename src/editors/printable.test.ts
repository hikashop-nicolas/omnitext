// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { EditorModule, EditorMountContext, HostAPI } from "../core/types";
import { withLayerSection } from "./psdviewer.impl";

const mounted = (module: EditorModule, ctx: Partial<EditorMountContext>) => {
  const editor = module.create({} as HostAPI);
  editor.mount(document.body.appendChild(document.createElement("div")), { text: "", bytes: null, binary: false, onChange: () => {}, ...ctx } as EditorMountContext);
  return editor;
};

describe("what an editor hands over for paper", () => {
  it("writes out a whole tree, not its first entries", async () => {
    const { treeEditor } = await import("./tree.impl");
    const value = { list: Array.from({ length: 300 }, (_, i) => i), empty: {}, none: null };
    const format = { toView: () => ({ value, stringify: JSON.stringify }) } as unknown as EditorMountContext["format"];
    const sheet = await mounted(treeEditor, { text: JSON.stringify(value), format }).printable!();
    expect(sheet!.textContent).toContain("299: 299");
    expect(sheet!.textContent).toContain("empty: {}");
    expect(sheet!.textContent).toContain("none: null");
  });

  it("gives a notebook's text to the view that follows", async () => {
    const { ipynbViewer } = await import("./ipynbviewer.impl");
    const text = '{"nbformat":4,"nbformat_minor":5,"metadata":{},"cells":[]}';
    expect(mounted(ipynbViewer, { text }).getText()).toBe(text);
  });

  it("gives a flattened Photoshop file the layers section its parser needs", () => {
    const head = [0x38, 0x42, 0x50, 0x53, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 8, 0, 1];
    const flat = new Uint8Array([...head, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 7]);
    const out = withLayerSection(flat);
    expect([...out.subarray(34)]).toEqual([0, 0, 0, 12, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 7]);
    expect(withLayerSection(out)).toBe(out);
  });
});
