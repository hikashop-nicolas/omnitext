// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { OmnitextEngine } from "../core/engine";
import type { DocSnapshot } from "../core/session-store";
import type { EditorDescriptor, FormatDescriptor } from "../core/types";
import { restorer, type RestoreDeps } from "./restore";

function engine(): OmnitextEngine {
  const e = new OmnitextEngine({ fallbackEditorId: "codemirror" });
  const ed = (id: string, views: string[], readOnly = false) => ({ manifest: { kind: "editor", id, consumesViews: views, readOnly }, load: async () => ({}) }) as unknown as EditorDescriptor;
  e.registerEditor(ed("codemirror", ["text"]));
  e.registerEditor(ed("player", ["media"], true));
  e.registerFormat({ manifest: { kind: "format", id: "mp4", extensions: [".mp4"], binary: true, nativeEditor: "player" }, detect: () => 0, load: async () => ({}) } as unknown as FormatDescriptor);
  return e;
}

function deps(over: Partial<RestoreDeps> = {}) {
  return {
    engine: engine(),
    mountDoc: vi.fn(async () => true),
    forget: vi.fn(async () => undefined),
    reopenDocumentNative: vi.fn(async () => null),
    isNative: () => false,
    chooseBetween: vi.fn(async () => null),
    error: vi.fn(),
    t: (key: string) => key,
    ...over,
  } satisfies RestoreDeps;
}

const snap = (over: Partial<DocSnapshot>): DocSnapshot => ({ id: "r1", uri: null, filename: "a.txt", formatId: null, encoding: { label: "utf-8", bom: false }, updatedAt: 1, ...over }) as DocSnapshot;

describe("crash recovery", () => {
  it("brings unsaved text back under its own id, marked unsaved", async () => {
    const d = deps();
    expect(await restorer(d).mountRecovered(snap({ text: "draft", nativeUri: "content://a" }))).toBe(true);
    expect(d.mountDoc).toHaveBeenCalledWith(expect.objectContaining({ text: "draft", recovered: true, sessionId: "r1", startDirty: true, links: { nativeUri: "content://a", nativeWritable: false } }));
  });

  it("does not reopen a read-only viewer", async () => {
    const d = deps();
    expect(await restorer(d).mountRecovered(snap({ binary: true, bytes: new Uint8Array([1]), formatId: "mp4" }))).toBe(false);
    expect(d.mountDoc).not.toHaveBeenCalled();
  });

  it("drops edits whose file can no longer be read", async () => {
    const d = deps();
    expect(await restorer(d).mountRecovered(snap({ edits: {} }))).toBe(false);
    expect(d.error).toHaveBeenCalledWith("large.recoverChanged");
    expect(d.forget).toHaveBeenCalledWith("r1");
  });
});
