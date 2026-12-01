import { describe, expect, it } from "vitest";
import type { EditorInstance } from "../core/types";
import { carryOver, dirtyAfterSwitch, type Session } from "./session";

const editor = (converts = false): EditorInstance =>
  ({ getText: () => "", saveConverts: () => (converts ? { ext: ".xlsx", mime: "x", notice: null } : null) }) as unknown as EditorInstance;

function session(over: Partial<Session> = {}): Session {
  return {
    id: "s1", uri: null, filename: "a.txt", formatId: null, encoding: { label: "utf-8", bom: false },
    editor: editor(), editorId: "codemirror", fileHandle: null, lastSavedText: "saved", dirty: false,
    binary: false, mime: null, readOnly: false, unprintable: false, gzipName: null, srcBytes: null, blob: null,
    ...over,
  };
}

describe("view switch carry-over", () => {
  it("keeps the save-back links and the loss consent", () => {
    const archive = { archiveBlob: new Blob(), path: "x/y.txt", parentName: "a.zip", parentHandle: null };
    const blob = new Blob(["z"]);
    const src = new ArrayBuffer(2);
    const c = carryOver(session({ archive, nativeUri: "content://1", nativeWritable: true, lossAccepted: true, gzipName: "a.txt.gz", srcBytes: src, blob }));
    expect(c).toMatchObject({ id: "s1", archive, nativeUri: "content://1", nativeWritable: true, lossAccepted: true, gzipName: "a.txt.gz", srcBytes: src, blob });
  });

  it("keeps a binary document's unsaved flag", () => {
    expect(dirtyAfterSwitch(carryOver(session({ binary: true, dirty: true })), true, "")).toBe(true);
    expect(dirtyAfterSwitch(carryOver(session({ binary: true, dirty: false })), true, "")).toBe(false);
  });

  it("compares text with the on-disk baseline, not the text handed over", () => {
    const c = carryOver(session({ dirty: true }));
    expect(dirtyAfterSwitch(c, false, "saved")).toBe(false);
    expect(dirtyAfterSwitch(c, false, "edited")).toBe(true);
  });

  it("keeps edits that live outside the text (a sheet read from an export)", () => {
    const c = carryOver(session({ dirty: true, editor: editor(true) }));
    expect(c.editsOutsideText).toBe(true);
    expect(dirtyAfterSwitch(c, false, "saved")).toBe(true);
    expect(carryOver(session({ dirty: false, editor: editor(true) })).editsOutsideText).toBe(false);
  });
});
