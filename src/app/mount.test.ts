// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OmnitextEngine } from "../core/engine";
import type { EditorDescriptor, EditorInstance, EditorMountContext, FormatDescriptor, FormatModule } from "../core/types";
import { mounter, type MountDeps } from "./mount";
import { carryOver, type Session } from "./session";
import { state } from "./state";

/** Every editor instance made, with what it was mounted with. */
const made: { id: string; ctx: EditorMountContext | null; instance: EditorInstance }[] = [];

function fakeEditor(id: string, views: string[], over: { mountThrows?: boolean; readOnly?: boolean } = {}): EditorDescriptor {
  return {
    manifest: { kind: "editor", id, consumesViews: views, ...(over.readOnly ? { readOnly: true } : {}) },
    load: async () => ({
      create: (): EditorInstance => {
        const rec: (typeof made)[number] = { id, ctx: null, instance: null as unknown as EditorInstance };
        let text = "";
        rec.instance = {
          mount(_el: HTMLElement, ctx: EditorMountContext) {
            if (over.mountThrows) throw new Error("boom");
            rec.ctx = ctx;
            text = ctx.text;
          },
          getText: () => text,
          setText: (v: string) => void (text = v),
          selection: () => null,
          focus: vi.fn(),
          dispose: vi.fn(),
        } as unknown as EditorInstance;
        made.push(rec);
        return rec.instance;
      },
    }),
  } as EditorDescriptor;
}

function fakeFormat(id: string, over: { load?: () => Promise<FormatModule>; defaultEditor?: string } = {}): FormatDescriptor {
  return {
    manifest: { kind: "format", id, extensions: [`.${id}`], viewAdapters: ["table"], ...(over.defaultEditor ? { defaultEditor: over.defaultEditor } : {}) },
    detect: (input) => (input.filename?.endsWith(`.${id}`) ? 1 : 0),
    load: over.load ?? (async () => ({ parse: (text: string) => ({ model: { rows: text } }) }) as unknown as FormatModule),
  } as FormatDescriptor;
}

function engine(): OmnitextEngine {
  const e = new OmnitextEngine({ fallbackEditorId: "codemirror", binaryFallbackEditorId: "binary" });
  e.registerEditor(fakeEditor("codemirror", ["text"]));
  e.registerEditor(fakeEditor("table", ["table"]));
  e.registerEditor(fakeEditor("sheet", ["table"]));
  e.registerEditor(fakeEditor("binary", ["binary"], { readOnly: true }));
  e.registerFormat(fakeFormat("csv"));
  e.notificationSink = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return e;
}

function deps(over: Partial<MountDeps> = {}) {
  const d = {
    engine: engine(),
    editorEl: document.createElement("div"),
    loading: { begin: vi.fn(), paint: vi.fn(async () => undefined), end: vi.fn() },
    viewSwitcher: { release: vi.fn(), populate: vi.fn(), place: vi.fn() },
    preferredEditor: vi.fn((): string | undefined => undefined),
    keeping: vi.fn(() => false),
    park: vi.fn(() => false),
    dropCleanCopies: vi.fn(),
    forget: vi.fn(async () => undefined),
    flushPosition: vi.fn(),
    officeHistoryBytes: () => undefined,
    isNative: () => false,
    chooseBetween: vi.fn(async () => null as "first" | "second" | null),
    showWelcome: vi.fn(),
    hideWelcome: vi.fn(),
    setReason: vi.fn(),
    setFormatLabel: vi.fn(),
    setStatus: vi.fn(),
    updateUI: vi.fn(),
    scheduleAutosave: vi.fn(),
    editorLabel: (id: string) => id,
    formatSize: (mb: number | undefined) => `${mb} MB`,
    t: (key: string) => key,
    ...over,
  } satisfies MountDeps;
  return d;
}

const utf8 = { label: "utf-8", bom: false };
const editorOf = () => state.session?.editorId;

beforeEach(() => {
  state.session = null;
  made.length = 0;
  localStorage.clear();
});

describe("the editor a document opens in", () => {
  it("is the one asked for, before any saved preference", async () => {
    const d = deps({ preferredEditor: () => "table" });
    await mounter(d).mountDoc({ text: "a,b", filename: "x.csv", encoding: utf8, editorId: "codemirror" });
    expect(editorOf()).toBe("codemirror");
  });

  it("is the view last chosen for the format when none is asked for", async () => {
    const d = deps({ preferredEditor: (f) => (f === "csv" ? "sheet" : undefined) });
    await mounter(d).mountDoc({ text: "a,b", filename: "x.csv", encoding: utf8 });
    expect(editorOf()).toBe("sheet");
    expect(made.at(-1)?.ctx?.model).toEqual({ rows: "a,b" });
  });

  it("is the engine's resolution otherwise, the format found by its name", async () => {
    const d = deps();
    await mounter(d).mountDoc({ text: "a,b", filename: "x.csv", encoding: utf8 });
    expect(state.session?.formatId).toBe("csv");
    expect(editorOf()).toBe(d.engine.resolve(d.engine.formats.byId("csv")!).editor.manifest.id);
  });

  it("falls back to the text editor when the chosen one throws on mount", async () => {
    const d = deps();
    (d.engine as OmnitextEngine).registerEditor(fakeEditor("broken", ["table"], { mountThrows: true }));
    expect(await mounter(d).mountDoc({ text: "a,b", filename: "x.csv", encoding: utf8, editorId: "broken" })).toBe(true);
    expect(editorOf()).toBe("codemirror");
    expect(d.engine.notificationSink.error).toHaveBeenCalled();
  });

  it("asks before a large text file goes into a view that needs many times its size, and opens text on no", async () => {
    const d = deps({ preferredEditor: () => "sheet", chooseBetween: vi.fn(async () => "first" as const) });
    const big = { byteLength: 80_000_000 } as ArrayBuffer;
    await mounter(d).mountDoc({ text: "a,b", filename: "big.csv", encoding: utf8, srcBytes: big });
    expect(d.chooseBetween).toHaveBeenCalledOnce();
    expect(editorOf()).toBe("codemirror");
    expect(localStorage.getItem("omnitext:heavyOpen")).toBeNull();
  });

  it("marks a heavy open that goes ahead, so a crash during it can be offered a way out", async () => {
    const d = deps({ preferredEditor: () => "sheet", chooseBetween: vi.fn(async () => "second" as const) });
    const big = { byteLength: 80_000_000 } as ArrayBuffer;
    await mounter(d).mountDoc({ text: "a,b", filename: "big.csv", encoding: utf8, srcBytes: big });
    expect(editorOf()).toBe("sheet");
    expect(JSON.parse(localStorage.getItem("omnitext:heavyOpen")!)).toMatchObject({ name: "big.csv", editorId: "sheet" });
  });
});

describe("a new document", () => {
  it("gets a session of its own and drops the previous one's recovery copy", async () => {
    const d = deps();
    const m = mounter(d);
    await m.mountDoc({ text: "one", filename: "a.txt", encoding: utf8 });
    const first = state.session!;
    await m.mountDoc({ text: "two", filename: "b.txt", encoding: utf8 });
    expect(state.session!.id).not.toBe(first.id);
    expect(d.forget).toHaveBeenCalledWith(first.id);
    expect(first.editor!.dispose).toHaveBeenCalled();
  });

  it("keeps the previous one when an open the user asked for parks it", async () => {
    const d = deps({ keeping: () => true, park: vi.fn(() => true) });
    const m = mounter(d);
    await m.mountDoc({ text: "one", filename: "a.txt", encoding: utf8 });
    const first = state.session!;
    await m.mountDoc({ text: "two", filename: "b.txt", encoding: utf8 });
    expect(d.park).toHaveBeenCalledWith(first);
    expect(d.forget).not.toHaveBeenCalled();
  });

  it("restored from a crash keeps its id and its recovery copy", async () => {
    const d = deps();
    await mounter(d).mountDoc({ text: "draft", filename: "a.txt", encoding: utf8, recovered: true, sessionId: "rec-1", startDirty: true });
    expect(state.session).toMatchObject({ id: "rec-1", dirty: true });
    expect(d.setStatus).toHaveBeenCalledWith("status.recovered");
    expect(d.forget).not.toHaveBeenCalled();
  });

  it("announces itself once mounted", async () => {
    const d = deps();
    const seen = vi.fn();
    d.engine.events.on("documentOpened", seen);
    await mounter(d).mountDoc({ text: "x", filename: "a.txt", encoding: utf8, uri: "fs://a.txt" });
    expect(seen).toHaveBeenCalledWith(expect.objectContaining({ sessionId: state.session!.id, uri: "fs://a.txt" }));
  });
});

describe("a view switch", () => {
  async function opened(d: ReturnType<typeof deps>) {
    const m = mounter(d);
    await m.mountDoc({ text: "a,b", filename: "x.csv", encoding: utf8, editorId: "codemirror", gzipName: "x.csv.gz", links: { nativeUri: "content://x", nativeWritable: true } });
    return m;
  }

  it("carries the session's links, id and baseline, and recomputes dirty from the text", async () => {
    const d = deps();
    const m = await opened(d);
    const before = state.session!;
    before.lastSavedText = "a,b";
    before.lossAccepted = true;
    before.touched = true;
    await m.mountDoc({ text: "a,b,c", filename: "x.csv", encoding: utf8, formatId: "csv", editorId: "table", carry: carryOver(before) });
    const after = state.session!;
    expect(after).not.toBe(before);
    expect(after).toMatchObject({ id: before.id, editorId: "table", gzipName: "x.csv.gz", nativeUri: "content://x", nativeWritable: true, lossAccepted: true, touched: true, lastSavedText: "a,b", dirty: true });
    expect(d.forget).not.toHaveBeenCalled();
    expect(d.loading.begin).toHaveBeenCalledOnce(); // a switch shows no spinner
  });

  it("is clean when the text is back at the saved version", async () => {
    const d = deps();
    const m = await opened(d);
    const before = state.session!;
    before.dirty = true;
    await m.mountDoc({ text: "a,b", filename: "x.csv", encoding: utf8, formatId: "csv", editorId: "table", carry: carryOver(before) });
    expect(state.session!.dirty).toBe(false);
  });

  it("keeps a binary document's unsaved mark", async () => {
    const d = deps();
    const m = mounter(d);
    await m.mountDoc({ binary: true, bytes: new Uint8Array([1]), filename: "x.bin", encoding: utf8, editorId: "binary" });
    const before = state.session!;
    before.dirty = true;
    await m.mountDoc({ binary: true, bytes: new Uint8Array([1]), filename: "x.bin", encoding: utf8, editorId: "binary", carry: carryOver(before), forceFresh: true });
    expect(state.session!.dirty).toBe(true);
    expect(state.session!.srcBinary).toEqual(new Uint8Array([1]));
  });

  it("brings back the hidden editor when the text has not changed, so its undo survives", async () => {
    const d = deps();
    const m = await opened(d);
    const text = state.session!.editor!;
    await m.mountDoc({ text: "a,b", filename: "x.csv", encoding: utf8, formatId: "csv", editorId: "table", carry: carryOver(state.session!) });
    await m.mountDoc({ text: "a,b", filename: "x.csv", encoding: utf8, formatId: "csv", editorId: "codemirror", carry: carryOver(state.session!) });
    expect(state.session!.editor).toBe(text);
    expect(text.dispose).not.toHaveBeenCalled();
  });

  it("builds the editor again when the text changed in the other view", async () => {
    const d = deps();
    const m = await opened(d);
    const text = state.session!.editor!;
    await m.mountDoc({ text: "a,b", filename: "x.csv", encoding: utf8, formatId: "csv", editorId: "table", carry: carryOver(state.session!) });
    await m.mountDoc({ text: "a,b,c", filename: "x.csv", encoding: utf8, formatId: "csv", editorId: "codemirror", carry: carryOver(state.session!) });
    expect(state.session!.editor).not.toBe(text);
    expect(text.dispose).toHaveBeenCalled();
  });
});

describe("a later open", () => {
  it("supersedes one still loading: the first changes nothing", async () => {
    let release!: () => void;
    const slow = fakeFormat("slow", { load: () => new Promise((r) => (release = () => r({ parse: (t: string) => ({ model: t }) } as unknown as FormatModule))) });
    const d = deps();
    (d.engine as OmnitextEngine).registerFormat(slow);
    const m = mounter(d);
    const first = m.mountDoc({ text: "s", filename: "a.slow", encoding: utf8, formatId: "slow", editorId: "table" });
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    const second = await m.mountDoc({ text: "b", filename: "b.txt", encoding: utf8 });
    release();
    expect(await first).toBe(false);
    expect(second).toBe(true);
    expect(state.session!.filename).toBe("b.txt");
    expect(made.filter((e) => e.id === "table")).toHaveLength(0);
  });
});

describe("typing", () => {
  it("marks the document unsaved and schedules a recovery copy", async () => {
    const d = deps();
    await mounter(d).mountDoc({ text: "x", filename: "a.txt", encoding: utf8 });
    const onChange = made.at(-1)!.ctx!.onChange as () => void;
    (state.session!.editor as unknown as { setText(v: string): void }).setText("xy");
    onChange();
    const s = state.session as Session;
    expect(s).toMatchObject({ dirty: true, touched: true, revision: 1 });
    expect(d.scheduleAutosave).toHaveBeenCalled();
  });
});
