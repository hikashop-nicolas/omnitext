import { describe, expect, it, vi } from "vitest";
import { brokenWrite, captureSave, pickDestination, saveFailureKey, serializedSave } from "./save";
import type { ParkedDoc } from "./doc-list";
import type { Session } from "./session";

function documentState(binary = false) {
  let text = "first";
  const session = { binary, dirty: true, lastSavedText: "old", editor: { getText: () => text } } as Session;
  return { session, edit(value: string) {
    text = value;
    session.revision = (session.revision ?? 0) + 1;
    session.dirty = binary || text !== session.lastSavedText;
  } };
}

describe("save destination", () => {
  it("leaves an existing destination alone when its extension is rejected", async () => {
    const file = { name: "existing.docx", remove: vi.fn(), createWritable: vi.fn(), getFile: vi.fn() };
    expect(await pickDestination(async () => file, name => name.endsWith(".docx"))).toBeNull();
    expect(file.remove).not.toHaveBeenCalled();
    expect(file.createWritable).not.toHaveBeenCalled();
    expect(await pickDestination(async () => file, () => false)).toBe(file);
  });
});

describe("edits during a save", () => {
  it.each(["newer", "old", "first"])("compares %s with what was written, even after undo", (value) => {
    const { session, edit } = documentState();
    const snapshot = captureSave(session);
    edit(value);
    snapshot.finish();
    expect(session.lastSavedText).toBe("first");
    expect(session.dirty).toBe(value !== "first");
  });

  it("keeps edits during binary export and clears them after a fresh save", () => {
    const { session, edit } = documentState(true);
    const snapshot = captureSave(session);
    edit("newer");
    snapshot.finish();
    expect(session.dirty).toBe(true);
    captureSave(session).finish();
    expect(session.dirty).toBe(false);
  });

  it("distinguishes an unavailable export from a valid zero-byte file", () => {
    const { session } = documentState(true);
    expect(captureSave(session).binaryBytes()).toBeUndefined();
    session.editor!.getBytes = () => new Uint8Array();
    expect(captureSave(session).binaryBytes()).toHaveLength(0);
  });

  it("queues a second write for newer edits and skips redundant writes", async () => {
    const { session, edit } = documentState();
    const writes: string[] = [];
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    const write = async () => {
      const snapshot = captureSave(session);
      writes.push(snapshot.text);
      await wait;
      snapshot.finish();
    };
    const first = serializedSave(session, write);
    edit("second");
    const second = serializedSave(session, write);
    const third = serializedSave(session, write);
    expect(writes).toEqual(["first"]);
    release();
    await Promise.all([first, second, third]);
    expect(writes).toEqual(["first", "second"]);
    expect(session.dirty).toBe(false);
  });
});

it("commits an encoding change and the reopen bytes only after a successful write", () => {
  const { session, edit } = documentState();
  session.encoding = { label: "windows-1252", bom: false };
  session.srcBytes = new ArrayBuffer(3);
  edit("🎻\r\n");
  const save = captureSave(session);
  expect(save.textBytes(() => false)).toBeNull();
  const bytes = save.textBytes(() => true);
  expect(session.encoding.label).toBe("windows-1252");
  expect(session.srcBytes.byteLength).toBe(3);
  save.finish();
  expect(session.encoding.label).toBe("utf-8");
  expect(session.lineEnding).toBe("crlf");
  expect(new Uint8Array(session.srcBytes)).toEqual(bytes);
});

it.each(["crlf", "cr"] as const)("writes regenerated LF text with the original %s convention", style => {
  const { session, edit } = documentState();
  session.encoding = { label: "utf-16be", bom: true };
  session.lineEnding = style;
  session.editorId = "milkdown";
  edit("a\nb\n");
  const save = captureSave(session);
  const bytes = save.textBytes(() => false)!;
  expect(new TextDecoder("utf-16be").decode(bytes)).toBe(style === "cr" ? "a\rb\r" : "a\r\nb\r\n");
  save.finish();
  expect(session.lineEnding).toBe(style);
  expect(session.lastSavedText).toBe("a\nb\n");
  expect(session.dirty).toBe(false);
});

describe("a save that ends after its document left the screen", () => {
  it("clears the kept copy when nothing changed after the write began", () => {
    const { session } = documentState();
    const snapshot = captureSave(session);
    const kept = { binary: false, text: "first", savedText: "old", dirty: true, encoding: { label: "utf-8", bom: false } } as ParkedDoc;
    snapshot.finishKept(kept);
    expect(kept).toMatchObject({ dirty: false, savedText: "first" });
  });

  it("keeps the kept copy dirty for edits made during the write", () => {
    const { session, edit } = documentState();
    const snapshot = captureSave(session);
    edit("second");
    const kept = { binary: false, text: "second", savedText: "old", dirty: true } as ParkedDoc;
    snapshot.finishKept(kept);
    expect(kept).toMatchObject({ dirty: true, savedText: "first" });
  });

  it("updates the document brought back meanwhile, against its own text", () => {
    const { session } = documentState();
    const snapshot = captureSave(session);
    let text = "first";
    const back = { binary: false, dirty: true, lastSavedText: "old", revision: 0, editor: { getText: () => text } } as unknown as Session;
    snapshot.finish(back);
    expect(back).toMatchObject({ dirty: false, lastSavedText: "first" });
    text = "first, then more";
    back.revision = 1;
    snapshot.finish(back);
    expect(back.dirty).toBe(true);
  });

  it("keeps a binary document brought back and edited dirty", () => {
    const { session } = documentState(true);
    const snapshot = captureSave(session);
    const back = { binary: true, dirty: true, revision: 0 } as unknown as Session;
    snapshot.finish(back);
    expect(back.dirty).toBe(false);
    back.revision = 2;
    snapshot.finish(back);
    expect(back.dirty).toBe(true);
  });
});

describe("save failure messages", () => {
  const err = (name: string) => new DOMException("x", name);
  it("names a full disk, a refused write and a missing file", () => {
    expect(saveFailureKey(err("QuotaExceededError"), true)).toBe("notify.saveNoSpace");
    expect(saveFailureKey(err("NotAllowedError"), true)).toBe("notify.saveRefused");
    expect(saveFailureKey(err("NoModificationAllowedError"), true)).toBe("notify.saveRefused");
    expect(saveFailureKey(err("NotFoundError"), true)).toBe("notify.saveFileGone");
  });
  it("offers another place only when the next Save can ask for one", () => {
    expect(saveFailureKey(err("NotFoundError"), false)).toBe("notify.saveFailed");
    expect(saveFailureKey(err("QuotaExceededError"), false)).toBe("notify.saveNoSpace");
  });
  it("says whether an Android write that broke off left the file as it was", () => {
    const native = (code: string) => Object.assign(new Error("write failed"), { code });
    expect(saveFailureKey(native("restored"), false)).toBe("notify.saveFailedKept");
    expect(saveFailureKey(native("partial"), false)).toBe("notify.saveIncomplete");
    expect(brokenWrite(native("partial"))).toBe("partial");
    expect(brokenWrite(native("unavailable"))).toBeNull();
    expect(brokenWrite(null)).toBeNull();
  });
  it("falls back to the general message", () => {
    expect(saveFailureKey(new Error("boom"), true)).toBe("notify.saveFailed");
    expect(saveFailureKey(null, true)).toBe("notify.saveFailed");
  });
});
