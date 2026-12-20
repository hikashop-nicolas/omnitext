// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorInstance } from "../core/types";
import type { Session } from "./session";
import { state } from "./state";
import { editorPrefs, viewSwitch, type ViewDeps } from "./views";

function session(over: Partial<Session> = {}, ed: Partial<EditorInstance> = {}): Session {
  return {
    id: "s1",
    uri: "fs://a.csv",
    filename: "a.csv",
    formatId: "csv",
    encoding: { label: "utf-8", bom: false },
    editor: { getText: () => "a,b", ...ed } as unknown as EditorInstance,
    editorId: "codemirror",
    fileHandle: null,
    lastSavedText: "a",
    dirty: true,
    binary: false,
    mime: "text/csv",
    readOnly: false,
    unprintable: false,
    gzipName: "a.csv.gz",
    srcBytes: null,
    blob: null,
    nativeUri: "content://a",
    nativeWritable: true,
    ...over,
  } as Session;
}

function deps(over: Partial<ViewDeps> = {}) {
  return {
    mountDoc: vi.fn(async () => true),
    events: { runHook: vi.fn(async (_n: string, ctx: unknown) => ctx) } as unknown as ViewDeps["events"],
    prefs: { remember: vi.fn() },
    updateUI: vi.fn(),
    ...over,
  } satisfies ViewDeps;
}

beforeEach(() => {
  state.session = null;
});

describe("changing the view", () => {
  it("hands the text over with what the session keeps, and remembers the choice", async () => {
    state.session = session();
    const d = deps();
    await viewSwitch(d).changeEditor("table");
    expect(d.mountDoc).toHaveBeenCalledWith(expect.objectContaining({
      text: "a,b",
      editorId: "table",
      formatId: "csv",
      carry: expect.objectContaining({ id: "s1", gzipName: "a.csv.gz", nativeUri: "content://a", nativeWritable: true, dirty: true, lastSavedText: "a" }),
    }));
    expect(d.prefs.remember).toHaveBeenCalledWith("csv", "table");
    expect(d.updateUI).toHaveBeenCalled();
  });

  it("does not rewrite the default when the switch was not the person's", async () => {
    state.session = session();
    const d = deps();
    await viewSwitch(d).changeEditor("table", { remember: false });
    expect(d.prefs.remember).not.toHaveBeenCalled();
    expect(d.mountDoc).toHaveBeenCalled();
  });

  it("does nothing for the view already shown, unless forced", async () => {
    state.session = session();
    const d = deps();
    const v = viewSwitch(d);
    await v.changeEditor("codemirror");
    expect(d.mountDoc).not.toHaveBeenCalled();
    await v.changeEditor("codemirror", { force: true });
    expect(d.mountDoc).toHaveBeenCalledWith(expect.objectContaining({ forceFresh: true }));
  });

  it("carries a binary document's bytes across", async () => {
    state.session = session({ binary: true }, { getBytes: async () => new Uint8Array([5]) });
    const d = deps();
    await viewSwitch(d).changeEditor("hex");
    expect(d.mountDoc).toHaveBeenCalledWith(expect.objectContaining({ binary: true, bytes: new Uint8Array([5]) }));
  });

  it("stops when another document opened while the bytes were read", async () => {
    state.session = session({ binary: true }, { getBytes: async () => {
      state.session = session({ id: "other" });
      return new Uint8Array([5]);
    } });
    const d = deps();
    await viewSwitch(d).changeEditor("hex");
    expect(d.events.runHook).not.toHaveBeenCalled();
    expect(d.mountDoc).not.toHaveBeenCalled();
  });

  it("stops when a tool cancels the hand-off, or another document opened meanwhile", async () => {
    state.session = session();
    const cancel = deps({ events: { runHook: vi.fn(async (_n: string, ctx: { cancel: boolean }) => ({ ...ctx, cancel: true })) } as unknown as ViewDeps["events"] });
    await viewSwitch(cancel).changeEditor("table");
    expect(cancel.mountDoc).not.toHaveBeenCalled();
    const moved = deps({ events: { runHook: vi.fn(async (_n: string, ctx: unknown) => ((state.session = session({ id: "other" })), ctx)) } as unknown as ViewDeps["events"] });
    state.session = session();
    await viewSwitch(moved).changeEditor("table");
    expect(moved.mountDoc).not.toHaveBeenCalled();
    expect(moved.prefs.remember).not.toHaveBeenCalled();
  });

  it("does not refresh the UI when the mount was superseded", async () => {
    state.session = session();
    const d = deps({ mountDoc: vi.fn(async () => false) });
    await viewSwitch(d).changeEditor("table");
    expect(d.updateUI).not.toHaveBeenCalled();
  });
});

describe("a theme change", () => {
  it("rebuilds a text view in place", async () => {
    state.session = session();
    const d = deps();
    viewSwitch(d).remountForTheme();
    await vi.waitFor(() => expect(d.mountDoc).toHaveBeenCalledWith(expect.objectContaining({ editorId: "codemirror", forceFresh: true })));
  });

  it("leaves a binary viewer alone (it draws its own chrome)", async () => {
    state.session = session({ binary: true });
    const d = deps();
    viewSwitch(d).remountForTheme();
    await Promise.resolve();
    expect(d.mountDoc).not.toHaveBeenCalled();
  });
});

describe("editor preferences", () => {
  it("persist across runs", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    editorPrefs(storage).remember("csv", "table");
    expect(editorPrefs(storage).get("csv")).toBe("table");
  });

  it("start empty from unreadable storage", () => {
    expect(editorPrefs({ getItem: () => "{oops", setItem: () => undefined }).get("csv")).toBeUndefined();
  });
});
