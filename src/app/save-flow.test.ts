// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { EditorInstance } from "../core/types";
import type { ParkedDoc } from "./doc-list";
import { saveFlow, type SaveDeps } from "./save-flow";
import type { FsHandle, Session } from "./session";

vi.mock("./archive-save", async (original) => ({
  ...(await original<typeof import("./archive-save")>()),
  entryBytes: vi.fn(async (_path: string, bytes: Uint8Array) => bytes),
  withEntry: vi.fn(async () => new Uint8Array([9, 9])),
}));

/** A file handle whose writes land in `written`; `fail` makes the write throw. */
function handle(name: string, opts: { fail?: unknown; during?: () => void } = {}) {
  const written: Uint8Array[] = [];
  const h = {
    name,
    written,
    getFile: vi.fn(async () => new File([(written.at(-1) ?? new Uint8Array()) as BlobPart], name)),
    createWritable: vi.fn(async () => ({
      write: vi.fn(async (b: Uint8Array) => {
        opts.during?.();
        if (opts.fail) throw opts.fail;
        written.push(b);
      }),
      close: vi.fn(async () => undefined),
    })),
  };
  return h as typeof h & FsHandle;
}

function session(over: Partial<Session> = {}, editor: Partial<EditorInstance> = {}): Session {
  let text = "hello";
  return {
    id: "s1",
    uri: "fs://a.txt",
    filename: "a.txt",
    formatId: "txt",
    encoding: { label: "utf-8", bom: false },
    editor: { getText: () => text, setText: (v: string) => void (text = v), ...editor } as unknown as EditorInstance,
    editorId: "codemirror",
    fileHandle: null,
    lastSavedText: "",
    dirty: true,
    binary: false,
    mime: null,
    readOnly: false,
    unprintable: false,
    gzipName: null,
    srcBytes: null,
    blob: null,
    revision: 1,
    ...over,
  } as Session;
}

function deps(s: Session | null, over: Partial<SaveDeps> = {}) {
  let current = s;
  const d = {
    session: () => current,
    navTop: () => undefined,
    diskChanges: { beforeSave: vi.fn(async () => "save" as const), note: vi.fn(async () => null) },
    docList: { get: vi.fn(() => undefined), changed: vi.fn() },
    store: { remove: vi.fn(async () => undefined) },
    events: { emit: vi.fn(), runHook: vi.fn(async (_n: string, ctx: unknown) => ctx) } as unknown as SaveDeps["events"],
    isNative: () => false,
    savePicker: () => undefined,
    prompt: vi.fn(() => null),
    confirm: vi.fn(() => true),
    chooseBetween: vi.fn(async () => null),
    refuseWrongType: () => false,
    suggestedName: () => "untitled.txt",
    saveNative: vi.fn(async () => true),
    officeHistoryBytes: () => undefined,
    reopenDocumentNative: vi.fn(async () => null),
    createDocumentNative: vi.fn(async () => null),
    saveBytesNative: vi.fn(async () => true),
    writeDocumentNative: vi.fn(async () => undefined),
    deleteDocumentNative: vi.fn(async () => undefined),
    downloadBytes: vi.fn(),
    rememberRecent: vi.fn(async () => undefined),
    openBuffer: vi.fn(async () => true),
    fingerprint: vi.fn(async () => "fp"),
    contentSaved: vi.fn(),
    scheduleAutosave: vi.fn(),
    updateUI: vi.fn(),
    setStatus: vi.fn(),
    error: vi.fn(),
    t: (key: string) => key,
    ...over,
  } satisfies SaveDeps;
  return Object.assign(d, { switchTo: (next: Session | null) => void (current = next) });
}

const text = (b: Uint8Array | undefined) => new TextDecoder().decode(b);

describe("a lossy save", () => {
  const lossy = (over: Partial<Session> = {}) => session(over, { saveWarnings: () => ["drops comments"] });

  it("writes nothing when the question is cancelled", async () => {
    const h = handle("a.txt");
    const s = lossy({ fileHandle: h });
    const d = deps(s);
    await saveFlow(d).saveFile();
    expect(d.chooseBetween).toHaveBeenCalledOnce();
    expect(h.createWritable).not.toHaveBeenCalled();
    expect(d.diskChanges.beforeSave).not.toHaveBeenCalled();
    expect(s.dirty).toBe(true);
    expect(s.lossAccepted).toBeFalsy();
  });

  it("saves a copy to a picked file and leaves the original alone", async () => {
    const h = handle("a.txt");
    const copy = handle("b.txt");
    const s = lossy({ fileHandle: h });
    const d = deps(s, { chooseBetween: vi.fn(async () => "first" as const), savePicker: () => async () => copy });
    await saveFlow(d).saveFile();
    expect(h.createWritable).not.toHaveBeenCalled();
    expect(text(copy.written[0])).toBe("hello");
    expect(d.diskChanges.beforeSave).not.toHaveBeenCalled();
    expect(s.fileHandle).toBe(copy);
    expect(s.filename).toBe("b.txt");
    expect(s.lossAccepted).toBe(true);
    expect(s.dirty).toBe(false);
  });

  it("writes over the original when saved anyway, and asks once", async () => {
    const h = handle("a.txt");
    const s = lossy({ fileHandle: h });
    const d = deps(s, { chooseBetween: vi.fn(async () => "second" as const) });
    const flow = saveFlow(d);
    await flow.saveFile();
    expect(text(h.written[0])).toBe("hello");
    expect(d.diskChanges.beforeSave).toHaveBeenCalledWith(s);
    expect(s.dirty).toBe(false);
    s.dirty = true;
    expect(await flow.askLossySave(s)).toBe("save");
    expect(d.chooseBetween).toHaveBeenCalledOnce();
  });

  it("asks a plain yes or no for an archive entry, which has no copy to offer", async () => {
    const s = lossy({ archive: { archiveBlob: new Blob(), path: "a.txt", parentName: "z.zip", parentHandle: null } });
    const d = deps(s, { confirm: vi.fn(() => false) });
    expect(await saveFlow(d).askLossySave(s)).toBe("cancel");
    expect(d.chooseBetween).not.toHaveBeenCalled();
  });
});

describe("an archive entry", () => {
  it("is written back into its archive, never through the document's own file", async () => {
    const parent = handle("z.zip");
    const s = session({ archive: { archiveBlob: new Blob(), path: "dir/a.txt", parentName: "z.zip", parentHandle: parent } });
    const d = deps(s);
    await saveFlow(d).saveFile();
    expect(d.diskChanges.beforeSave).not.toHaveBeenCalled();
    expect([...parent.written[0]!]).toEqual([9, 9]);
    expect(new Uint8Array(await s.archive!.archiveBlob.arrayBuffer())).toEqual(new Uint8Array([9, 9]));
    expect(s.dirty).toBe(false);
    expect(d.setStatus).toHaveBeenCalledWith("status.savedToArchive");
  });

  it("downloads the archive when there is nothing to write to", async () => {
    const s = session({ archive: { archiveBlob: new Blob(), path: "a.txt", parentName: "z.zip", parentHandle: null } });
    const d = deps(s);
    await saveFlow(d).saveFile();
    expect(d.downloadBytes).toHaveBeenCalledWith(new Uint8Array([9, 9]), "z.zip");
  });
});

describe("a file changed on disk by another app", () => {
  it("is left alone when the question is cancelled", async () => {
    const h = handle("a.txt");
    const s = session({ fileHandle: h });
    const d = deps(s, { diskChanges: { beforeSave: vi.fn(async () => "cancel" as const), note: vi.fn(async () => null) } });
    await saveFlow(d).saveFile();
    expect(h.createWritable).not.toHaveBeenCalled();
    expect(s.dirty).toBe(true);
  });

  it("gets a copy beside it when asked", async () => {
    const h = handle("a.txt");
    const copy = handle("a copy.txt");
    const s = session({ fileHandle: h });
    const d = deps(s, {
      diskChanges: { beforeSave: vi.fn(async () => "copy" as const), note: vi.fn(async () => null) },
      savePicker: () => async () => copy,
    });
    await saveFlow(d).saveFile();
    expect(h.createWritable).not.toHaveBeenCalled();
    expect(copy.written).toHaveLength(1);
    expect(s.fileHandle).toBe(copy);
  });

  it("is written over when overwrite is chosen, and noted as ours", async () => {
    const h = handle("a.txt");
    const s = session({ fileHandle: h });
    const d = deps(s);
    await saveFlow(d).saveFile();
    expect(h.written).toHaveLength(1);
    expect(d.diskChanges.note).toHaveBeenCalledWith(s);
    expect(d.events.emit).toHaveBeenCalledWith("documentSaved", { sessionId: "s1", uri: "fs://a.txt", historyBytes: undefined });
    await vi.waitFor(() => expect(d.contentSaved).toHaveBeenCalledWith("s1", "fp"));
  });

  it("is not asked about for a vault, which merges what changed itself", async () => {
    const h = handle("a.txt");
    h.written.push(new TextEncoder().encode("on disk"));
    const s = session({ fileHandle: h }, { takeDisk: vi.fn(async () => true) });
    const d = deps(s);
    await saveFlow(d).saveFile();
    expect(d.diskChanges.beforeSave).not.toHaveBeenCalled();
    expect(s.editor!.takeDisk).toHaveBeenCalledWith(new TextEncoder().encode("on disk"));
  });
});

describe("a failed write", () => {
  it("keeps the document dirty and forgets a refused file", async () => {
    const h = handle("a.txt", { fail: new DOMException("no", "NotAllowedError") });
    const s = session({ fileHandle: h });
    const d = deps(s, { savePicker: () => async () => handle("x") });
    await saveFlow(d).saveFile();
    expect(d.error).toHaveBeenCalledWith("notify.saveRefused");
    expect(s.dirty).toBe(true);
    expect(s.fileHandle).toBeNull();
    expect(d.events.emit).not.toHaveBeenCalled();
  });

  it("says a generic failure when the picker cannot ask again, and keeps the file", async () => {
    const h = handle("a.txt", { fail: new DOMException("no", "NotAllowedError") });
    const s = session({ fileHandle: h });
    const d = deps(s);
    await saveFlow(d).saveFile();
    expect(d.error).toHaveBeenCalledWith("notify.saveFailed");
    expect(s.fileHandle).toBe(h);
  });

  it("notes a write put back by our own writer as ours", async () => {
    const h = handle("a.txt", { fail: Object.assign(new Error("restored"), { code: "restored" }) });
    const s = session({ fileHandle: h });
    const d = deps(s);
    await saveFlow(d).saveFile();
    expect(d.error).toHaveBeenCalledWith("notify.saveFailedKept");
    expect(d.diskChanges.note).toHaveBeenCalledWith(s);
    expect(s.dirty).toBe(true);
  });
});

describe("the save picker", () => {
  it("dismissed is not an error and writes nothing", async () => {
    const s = session();
    const d = deps(s, { savePicker: () => async () => { throw new DOMException("x", "AbortError"); } });
    await saveFlow(d).saveFile();
    expect(d.error).not.toHaveBeenCalled();
    expect(d.downloadBytes).not.toHaveBeenCalled();
    expect(s.dirty).toBe(true);
  });

  it("that fails otherwise falls back to a download", async () => {
    const s = session();
    const d = deps(s, { savePicker: () => async () => { throw new Error("broken"); } });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await saveFlow(d).saveFile();
    expect(d.downloadBytes).toHaveBeenCalledOnce();
    expect(d.error).not.toHaveBeenCalled();
  });

  it("refusing the picked name writes nothing", async () => {
    const picked = handle("a.exe");
    const s = session();
    const d = deps(s, { savePicker: () => async () => picked, refuseWrongType: () => true });
    await saveFlow(d).saveFile();
    expect(picked.createWritable).not.toHaveBeenCalled();
    expect(d.downloadBytes).not.toHaveBeenCalled();
  });
});

describe("switching documents during a save", () => {
  it("stops before writing when the document left during a question", async () => {
    const h = handle("a.txt");
    const s = session({ fileHandle: h });
    const d = deps(s);
    vi.mocked(d.diskChanges.beforeSave).mockImplementation(async () => {
      d.switchTo(session({ id: "other" }));
      return "save";
    });
    await saveFlow(d).saveFile();
    expect(h.createWritable).not.toHaveBeenCalled();
  });

  it("gives the finished write to the kept copy, not the document on screen", async () => {
    const other = session({ id: "other" });
    const kept = { id: "s1", binary: false, text: "hello", dirty: true } as ParkedDoc;
    let d!: ReturnType<typeof deps>;
    const h = handle("a.txt", { during: () => d.switchTo(other) });
    const s = session({ fileHandle: h });
    d = deps(s, { docList: { get: vi.fn(() => kept), changed: vi.fn() } });
    await saveFlow(d).saveFile();
    expect(h.written).toHaveLength(1);
    expect(kept.dirty).toBe(false);
    expect(kept.savedText).toBe("hello");
    expect(d.docList.changed).toHaveBeenCalled();
    expect(d.store.remove).toHaveBeenCalledWith("s1");
    expect(d.events.emit).toHaveBeenCalledWith("documentSaved", expect.objectContaining({ sessionId: "s1" }));
    expect(other.dirty).toBe(true);
    expect(d.setStatus).not.toHaveBeenCalled();
    expect(d.updateUI).not.toHaveBeenCalled();
  });
});

describe("a document never named", () => {
  it("asks for a name before a download, and cancelling saves nothing", async () => {
    const s = session({ filename: null });
    const d = deps(s);
    await saveFlow(d).saveFile();
    expect(d.prompt).toHaveBeenCalledWith("app.saveAsPrompt", "untitled.txt");
    expect(d.downloadBytes).not.toHaveBeenCalled();
  });
});
