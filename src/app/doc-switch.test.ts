// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorInstance } from "../core/types";
import { DocList } from "./doc-list";
import { docSwitch, type DocSwitchDeps } from "./doc-switch";
import type { LiveEditor } from "./mount";
import type { MountOpts, NavSnapshot, Session } from "./session";
import { state } from "./state";

function editor(over: Partial<EditorInstance> = {}): EditorInstance {
  let text = "edited";
  return {
    mount: vi.fn(),
    getText: () => text,
    setText: (v: string) => void (text = v),
    selection: () => null,
    focus: vi.fn(),
    dispose: vi.fn(),
    getPosition: () => ({ line: 42 }),
    setPosition: vi.fn(),
    ...over,
  } as unknown as EditorInstance;
}

function session(over: Partial<Session> = {}): Session {
  return {
    id: "s1",
    uri: "fs://a.txt",
    filename: "a.txt",
    formatId: "txt",
    encoding: { label: "utf-8", bom: false },
    editor: editor(),
    editorId: "codemirror",
    fileHandle: null,
    lastSavedText: "saved",
    dirty: true,
    binary: false,
    mime: null,
    readOnly: false,
    unprintable: false,
    gzipName: null,
    srcBytes: null,
    blob: null,
    ...over,
  } as Session;
}

const nav = (name: string): NavSnapshot => ({ binary: true, filename: name, formatId: "zip", encoding: { label: "binary", bom: false }, fileHandle: null });

function deps(over: Partial<DocSwitchDeps> = {}) {
  const live = new Map<string, LiveEditor>();
  const d = {
    docList: new DocList(),
    live: { get: (id: string) => live.get(id), delete: (id: string) => live.delete(id), disposeAll: vi.fn(() => live.clear()) },
    // Mounting puts a fresh session on screen, parking the current one as mountDoc would.
    mountDoc: vi.fn(async (opts: MountOpts) => {
      if (sw.keeping() && state.session) sw.park(state.session);
      state.session = session({ id: opts.sessionId ?? "new", filename: opts.filename, editorId: opts.editorId ?? "codemirror", dirty: !!opts.startDirty });
      return true;
    }),
    store: { save: vi.fn(async () => undefined), remove: vi.fn(async () => undefined), parked: vi.fn(async () => []) },
    navStack: [] as NavSnapshot[],
    updateBackBtn: vi.fn(),
    scheduleAutosave: vi.fn(),
    confirm: vi.fn(() => true),
    error: vi.fn(),
    t: (key: string) => key,
    ...over,
  } satisfies DocSwitchDeps;
  const sw = docSwitch(d);
  /** Put `s` on screen with its live editor, as mountDoc leaves it. */
  const show = (s: Session): Session => {
    live.set(s.editorId!, { instance: s.editor!, el: document.createElement("div"), text: s.editor!.getText() });
    state.session = s;
    return s;
  };
  return { d, sw, show, live };
}

beforeEach(() => {
  state.session = null;
});

describe("parking the document on screen", () => {
  it("keeps its text, saved baseline, unsaved mark, place and Back trail", async () => {
    const { d, sw, show } = deps();
    d.navStack.push(nav("z.zip"));
    const s = show(session());
    await sw.keepingCurrent(async () => expect(sw.park(s)).toBe(true));
    const doc = d.docList.get("s1")!;
    expect(doc).toMatchObject({ text: "edited", savedText: "saved", dirty: true, place: { line: 42 }, editorId: "codemirror" });
    expect(doc.nav.map((n) => n.filename)).toEqual(["z.zip"]);
    expect(s.editor!.dispose).toHaveBeenCalled();
    await doc.ready;
    await vi.waitFor(() => expect(d.store.save).toHaveBeenCalledWith(expect.objectContaining({ id: "s1", text: "edited" }), false));
  });

  it("keeps nothing for an untitled document nobody touched", () => {
    const { d, sw, show } = deps();
    const s = show(session({ filename: null, dirty: false }));
    expect(sw.park(s)).toBe(false);
    expect(d.docList.size).toBe(0);
  });

  it("exports an edited binary document before its editor goes", async () => {
    const { d, sw, show } = deps();
    const s = show(session({ binary: true, touched: true, editor: editor({ getBytes: async () => new Uint8Array([7, 7]) }) }));
    expect(sw.park(s)).toBe(true);
    const doc = d.docList.get("s1")!;
    expect(s.editor!.dispose).not.toHaveBeenCalled();
    await doc.ready;
    expect(new Uint8Array(await doc.content!.arrayBuffer())).toEqual(new Uint8Array([7, 7]));
    expect(s.editor!.dispose).toHaveBeenCalled();
  });
});

describe("keepingCurrent", () => {
  it("keeps only while the open runs", async () => {
    const { sw } = deps();
    let during = false;
    await sw.keepingCurrent(async () => void (during = sw.keeping()));
    expect(during).toBe(true);
    expect(sw.keeping()).toBe(false);
  });

  it("asks first for edits held only inside the editor, and keeps nothing then", async () => {
    const { d, sw, show } = deps({ confirm: vi.fn(() => false) });
    show(session({ editor: editor({ saveConverts: () => ({}) as never }) }));
    const fn = vi.fn(async () => true);
    expect(await sw.keepingCurrent(fn)).toBeUndefined();
    expect(d.confirm).toHaveBeenCalledWith("app.discardConfirm");
    expect(fn).not.toHaveBeenCalled();
  });
});

describe("switching to a kept document", () => {
  it("brings it back where the reader left it, and keeps the one it replaces", async () => {
    const { d, sw, show } = deps();
    const kept = show(session({ id: "k", filename: "k.txt", lossAccepted: true }));
    d.navStack.push(nav("k.zip"));
    await sw.keepingCurrent(async () => sw.park(kept));
    d.navStack.length = 0;
    show(session({ id: "cur", filename: "cur.txt", editor: editor() }));
    await sw.switchToDoc("k");
    const opts = vi.mocked(d.mountDoc).mock.calls[0]![0];
    expect(opts).toMatchObject({ sessionId: "k", text: "edited", savedText: "saved", startDirty: true, editorId: "codemirror" });
    expect(state.session!.id).toBe("k");
    expect(state.session!.lossAccepted).toBe(true);
    expect(state.session!.editor!.setPosition).toHaveBeenCalledWith({ line: 42 });
    expect(d.navStack.map((n) => n.filename)).toEqual(["k.zip"]);
    expect(d.docList.has("cur")).toBe(true);
    expect(d.docList.has("k")).toBe(false);
    expect(d.scheduleAutosave).toHaveBeenCalled();
  });

  it("puts it back in the list when the mount is superseded", async () => {
    const { d, sw, show } = deps();
    const kept = show(session({ id: "k" }));
    sw.park(kept);
    state.session = null;
    vi.mocked(d.mountDoc).mockResolvedValueOnce(false);
    await sw.switchToDoc("k");
    expect(d.docList.has("k")).toBe(true);
    expect(d.navStack).toEqual([]);
  });

  it("mounts nothing when it was closed while its export ran", async () => {
    const { d, sw, show } = deps();
    let finish!: (b: Uint8Array) => void;
    const kept = show(session({ id: "k", binary: true, touched: true, dirty: false, editor: editor({ getBytes: () => new Promise<Uint8Array>((r) => (finish = r)) }) }));
    sw.park(kept);
    const switching = sw.switchToDoc("k");
    sw.closeKeptDoc("k");
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    finish(new Uint8Array([1]));
    await switching;
    expect(d.mountDoc).not.toHaveBeenCalled();
  });
});

describe("closing", () => {
  it("asks before closing a kept document with unsaved changes, and keeps it on no", () => {
    const { d, sw, show } = deps({ confirm: vi.fn(() => false) });
    sw.park(show(session({ id: "k" })));
    sw.closeKeptDoc("k");
    expect(d.confirm).toHaveBeenCalledWith("app.closeUnsavedConfirm");
    expect(d.docList.has("k")).toBe(true);
    expect(d.store.remove).not.toHaveBeenCalled();
  });

  it("drops a kept document and its recovery copy on yes", () => {
    const { d, sw, show } = deps();
    sw.park(show(session({ id: "k" })));
    sw.closeKeptDoc("k");
    expect(d.docList.has("k")).toBe(false);
    expect(d.store.remove).toHaveBeenCalledWith("k");
  });

  it("asks before closing the unsaved document on screen, and leaves it on no", async () => {
    const { d, sw, show } = deps({ confirm: vi.fn(() => false) });
    show(session());
    await sw.closeDocument();
    expect(d.confirm).toHaveBeenCalledWith("app.discardConfirm");
    expect(d.mountDoc).not.toHaveBeenCalled();
  });

  it("drops the document's recovery copy and Back trail, then shows the start", async () => {
    const { d, sw, show } = deps();
    d.navStack.push(nav("z.zip"));
    show(session({ dirty: false }));
    await sw.closeDocument();
    expect(d.confirm).not.toHaveBeenCalled();
    expect(d.store.remove).toHaveBeenCalledWith("s1");
    expect(d.navStack).toEqual([]);
    expect(d.mountDoc).toHaveBeenCalledWith({ text: "", filename: null, encoding: { label: "utf-8", bom: false } });
  });
});

describe("relisting", () => {
  it("lists unsaved documents a previous run kept, not the one on screen", async () => {
    const snap = (id: string) => ({ id, filename: `${id}.txt`, formatId: "txt", encoding: { label: "utf-8", bom: false }, uri: null, text: "t", updatedAt: 1 });
    const { d, sw, show } = deps({ store: { save: vi.fn(), remove: vi.fn(), parked: vi.fn(async () => [snap("a"), snap("s1")]) } as unknown as DocSwitchDeps["store"] });
    show(session());
    await sw.relistKeptDocs();
    expect(d.docList.list().map((x) => x.id)).toEqual(["a"]);
    expect(d.docList.get("a")!.dirty).toBe(true);
  });
});
