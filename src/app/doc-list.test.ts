import { describe, expect, it, vi } from "vitest";
import { DocList, worthKeeping, type ParkedDoc } from "./doc-list";

const doc = (id: string, o: Partial<ParkedDoc> = {}): ParkedDoc => ({
  id,
  filename: `${id}.txt`,
  formatId: null,
  editorId: "text",
  encoding: { label: "utf-8", bom: false },
  uri: null,
  fileHandle: null,
  mime: null,
  gzipName: null,
  srcBytes: null,
  links: {},
  binary: false,
  text: id,
  savedText: id,
  dirty: false,
  nav: [],
  ready: Promise.resolve(),
  parkedAt: 0,
  ...o,
});

describe("DocList", () => {
  it("lists the newest first and moves a re-added document to the top", () => {
    const l = new DocList();
    l.add(doc("a"));
    l.add(doc("b"));
    l.add(doc("a"));
    expect(l.list().map((d) => d.id)).toEqual(["a", "b"]);
  });

  it("drops the oldest clean documents beyond the cap, never unsaved ones", () => {
    const l = new DocList();
    l.add(doc("old-dirty", { dirty: true }), 3);
    l.add(doc("old-clean"), 3);
    l.add(doc("b"), 3);
    const dropped = l.add(doc("c"), 3);
    expect(dropped.map((d) => d.id)).toEqual(["old-clean"]);
    expect(l.list().map((d) => d.id)).toEqual(["c", "b", "old-dirty"]);
    l.add(doc("d", { dirty: true }), 1);
    l.add(doc("e", { dirty: true }), 1);
    expect(l.list().map((d) => d.id)).toEqual(["e", "d", "old-dirty"]);
    expect(l.hasDirty()).toBe(true);
  });

  it("takes a document out and tells listeners", () => {
    const l = new DocList();
    const spy = vi.fn();
    l.onChange(spy);
    l.add(doc("a"));
    expect(l.take("a")?.id).toBe("a");
    expect(l.take("a")).toBeUndefined();
    expect(l.size).toBe(0);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("drops clean copies of an Android document opened again, keeping edited ones", () => {
    const l = new DocList();
    l.add(doc("a", { links: { nativeUri: "content://x" } }));
    l.add(doc("b", { links: { nativeUri: "content://x" }, dirty: true }));
    l.add(doc("c", { links: { nativeUri: "content://y" } }));
    expect(l.dropCleanCopies("content://x").map((d) => d.id)).toEqual(["a"]);
    expect(l.dropCleanCopies(null)).toEqual([]);
    expect(l.list().map((d) => d.id)).toEqual(["c", "b"]);
  });
});

describe("worthKeeping", () => {
  it("skips an untouched untitled document", () => {
    expect(worthKeeping({ filename: null, dirty: false })).toBe(false);
    expect(worthKeeping({ filename: null, dirty: true })).toBe(true);
    expect(worthKeeping({ filename: "a.md", dirty: false })).toBe(true);
  });

  it("finds a kept copy with unsaved changes by its Android document", () => {
    const l = new DocList();
    l.add(doc("clean", { links: { nativeUri: "content://x/1" } }));
    expect(l.dirtyCopy("content://x/1")).toBeUndefined();
    l.add(doc("edited", { dirty: true, links: { nativeUri: "content://x/1" } }));
    expect(l.dirtyCopy("content://x/1")?.id).toBe("edited");
    expect(l.dirtyCopy(null)).toBeUndefined();
  });
});
