// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorInstance } from "../core/types";
import { createToolUi } from "../ui/tool-ui";
import type { Session } from "./session";
import { state } from "./state";
import { createWorkspace, type Shell } from "./workspace";

function shell(over: Partial<Shell> = {}): Shell {
  return {
    mountDoc: vi.fn(async () => true),
    openBuffer: vi.fn(async () => true),
    openLocalFile: vi.fn(async () => true),
    changeEditor: vi.fn(async () => undefined),
    confirmDiscard: vi.fn(() => true),
    print: vi.fn(),
    exportFile: vi.fn(),
    forget: vi.fn(async () => undefined),
    pushNav: vi.fn(),
    updateUI: vi.fn(),
    setStatus: vi.fn(),
    scheduleAutosave: vi.fn(),
    ...over,
  };
}
const editor = (bytes = new Uint8Array([1, 2])): EditorInstance =>
  ({ getText: () => "text", getBytes: async () => bytes }) as unknown as EditorInstance;
function open(over: Partial<Session> = {}): Session {
  state.session = {
    id: "s1", uri: "fs://a.zip", filename: "a.zip", formatId: "zip", encoding: { label: "binary", bom: false },
    editor: editor(), editorId: "archive", fileHandle: null, lastSavedText: "", dirty: false, binary: true,
    mime: null, readOnly: true, unprintable: false, gzipName: null, srcBytes: null, blob: null, ...over,
  };
  return state.session;
}

describe("workspace", () => {
  beforeEach(() => {
    state.session = null;
  });

  it("describes the open document, or nothing", () => {
    const ws = createWorkspace(shell());
    expect(ws.getActiveDocument()).toBeNull();
    open();
    expect(ws.getActiveDocument()).toMatchObject({ sessionId: "s1", key: "fs://a.zip", binary: true, text: "", readOnly: true, editorId: "archive" });
  });

  it("opens an archive entry with its archive as the save-back link and a Back step", async () => {
    const sh = shell();
    const blob = new Blob(["zip"]);
    open({ blob });
    createWorkspace(sh).openFile!("b.txt", new Uint8Array([104, 105]), "text/plain", "dir/b.txt");
    await vi.waitFor(() => expect(sh.openBuffer).toHaveBeenCalled());
    expect(sh.pushNav).toHaveBeenCalledWith(expect.objectContaining({ binary: true, blob, filename: "a.zip" }));
    const [, name, scheme, , mime, , links] = vi.mocked(sh.openBuffer).mock.calls[0]!;
    expect([name, scheme, mime]).toEqual(["b.txt", "archive", "text/plain"]);
    expect(links?.archive).toMatchObject({ archiveBlob: blob, path: "dir/b.txt", parentName: "a.zip" });
    expect(links?.siblings).toBeUndefined();
  });

  it("reopens the raw bytes as text on the same file, still compressed and saved in place", async () => {
    const sh = shell();
    open({ filename: "a.log", editor: editor(new Uint8Array([97, 0, 98])), gzipName: "a.log.gz", nativeUri: "content://a", nativeWritable: true });
    createWorkspace(sh).openActiveAsText!();
    await vi.waitFor(() => expect(sh.mountDoc).toHaveBeenCalled());
    expect(sh.mountDoc).toHaveBeenCalledWith(expect.objectContaining({
      text: "a\0b", gzipName: "a.log.gz", links: expect.objectContaining({ nativeUri: "content://a", nativeWritable: true }),
    }));
  });

  it("gives an archive entry its place in the listing, without reading the others", async () => {
    const sh = shell();
    open({ blob: new Blob(["zip"]) });
    const read = vi.fn(async () => new Uint8Array());
    createWorkspace(sh).openFile!("b.txt", new Uint8Array([1]), undefined, "dir/b.txt", undefined, { names: ["a.txt", "dir/b.txt", "z.txt"], read });
    await vi.waitFor(() => expect(sh.openBuffer).toHaveBeenCalled());
    const links = vi.mocked(sh.openBuffer).mock.calls[0]![6];
    expect(links?.siblings).toMatchObject({ at: 1, set: { kind: "archive", names: ["a.txt", "dir/b.txt", "z.txt"] } });
    expect(read).not.toHaveBeenCalled();
  });

  it("opens a derived document only after the unsaved-changes check", () => {
    const refuse = shell({ confirmDiscard: () => false });
    createWorkspace(refuse).openDerived!("x.xlsx", new Uint8Array([1]));
    expect(refuse.openBuffer).not.toHaveBeenCalled();
    const sh = shell();
    createWorkspace(sh).openDerived!("x.xlsx", new Uint8Array([1]), "application/x");
    expect(sh.openBuffer).toHaveBeenCalledWith(expect.any(ArrayBuffer), "x.xlsx", "upload", null, "application/x");
  });

  it("follows a playing queue in the title and prints through the shell", () => {
    const sh = shell();
    const s = open();
    const ws = createWorkspace(sh);
    ws.setTitle!("track 2.mp3");
    expect(s.filename).toBe("track 2.mp3");
    ws.print!();
    expect(sh.print).toHaveBeenCalledOnce();
  });

  it("marks a restored text document unsaved against the on-disk baseline", async () => {
    const sh = shell();
    open({ binary: false, lastSavedText: "on disk" });
    const ws = createWorkspace(sh);
    ws.setActiveText("restored");
    await vi.waitFor(() => expect(sh.scheduleAutosave).toHaveBeenCalled());
    expect(state.session!.lastSavedText).toBe("on disk");
    expect(state.session!.dirty).toBe(true);
  });
});

describe("tool UI", () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="tools"></div><aside id="panel" hidden><h2 id="panel-title"></h2><button id="panel-close"></button><div id="panel-body"></div></aside>';
  });

  it("adds buttons, hiding the ones that ask to on a read-only document", () => {
    let readOnly = true;
    const t = createToolUi(() => readOnly);
    const onClick = vi.fn();
    const handle = t.ui.addToolbarButton({ id: "history", title: "History", onClick, hideWhenReadOnly: true });
    const b = document.getElementById("toolbtn-history")!;
    expect(b.hidden).toBe(true);
    readOnly = false;
    t.setReadOnly(false);
    expect(b.hidden).toBe(false);
    b.click();
    expect(onClick).toHaveBeenCalledOnce();
    handle.dispose();
    expect(document.getElementById("toolbtn-history")).toBeNull();
  });

  it("opens one panel at a time and runs its cleanup on close", () => {
    const t = createToolUi(() => false);
    const cleanup = vi.fn();
    t.ui.openPanel({ title: "One", render: (el) => { el.textContent = "1"; return cleanup; } });
    expect(t.isPanelOpen()).toBe(true);
    expect(document.getElementById("panel-title")!.textContent).toBe("One");
    t.ui.openPanel({ title: "Two", render: (el) => void (el.textContent = "2") });
    expect(cleanup).toHaveBeenCalledOnce();
    document.getElementById("panel-close")!.click();
    expect(t.isPanelOpen()).toBe(false);
    expect(document.getElementById("panel-body")!.textContent).toBe("");
  });
});
