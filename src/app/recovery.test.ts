import { describe, expect, it } from "vitest";
import type { ParkedDoc } from "./doc-list";
import type { Session } from "./session";
import { parkedSnapshot, sessionSnapshot } from "./recovery";

const utf8 = { label: "utf-8", bom: false };

function session(over: Partial<Session> & { text?: string; bytes?: Uint8Array; defer?: boolean } = {}): Session {
  const { text = "edited", bytes, defer, ...rest } = over;
  return {
    id: "d1", uri: null, filename: "a.txt", formatId: "text", encoding: utf8, binary: false, dirty: true,
    lastSavedText: "saved", lineEnding: "\r\n", nativeUri: "content://x", nativeWritable: true, touched: true,
    editor: { getText: () => text, getBytes: async () => bytes, deferTextComparison: defer },
    ...rest,
  } as unknown as Session;
}

describe("recovery copy of the open document", () => {
  it("keeps the text, its line ending and where it came from", async () => {
    expect(await sessionSnapshot(session(), 5)).toEqual({
      id: "d1", uri: null, filename: "a.txt", formatId: "text", encoding: utf8, updatedAt: 5,
      nativeUri: "content://x", nativeWritable: true, text: "edited", lineEnding: "\r\n",
    });
  });

  it("stores nothing for a file opened with its password", async () => {
    expect(await sessionSnapshot(session({ lock: {} } as Partial<Session>))).toBeNull();
    expect(await sessionSnapshot(session({ editor: null }))).toBeNull();
  });

  it("reports a large tree edited back to its saved text", async () => {
    expect(await sessionSnapshot(session({ defer: true, text: "saved" }))).toBe("reverted");
    expect(await sessionSnapshot(session({ defer: false, text: "saved" }))).not.toBe("reverted");
  });

  it("stores a binary document's export, or nothing when the export gives nothing", async () => {
    const snap = await sessionSnapshot(session({ binary: true, mime: "application/pdf", bytes: new Uint8Array([1, 2]) }));
    expect(snap).toMatchObject({ binary: true, text: "", mime: "application/pdf", bytes: new Uint8Array([1, 2]) });
    expect(await sessionSnapshot(session({ binary: true }))).toBeNull();
  });
});

describe("recovery copy of a kept document", () => {
  const kept = (over: Partial<ParkedDoc> = {}) =>
    ({ id: "k", uri: null, filename: "b.md", formatId: "markdown", encoding: utf8, dirty: true, text: "kept", lineEnding: "\r\n", links: {}, binary: false, ...over }) as ParkedDoc;

  it("marks the copy as kept and keeps its line ending", async () => {
    expect(await parkedSnapshot(kept(), 7)).toMatchObject({ id: "k", text: "kept", lineEnding: "\r\n", parked: true, updatedAt: 7, nativeUri: null, nativeWritable: false });
  });

  it("stores nothing unsaved or private", async () => {
    expect(await parkedSnapshot(kept({ dirty: false }))).toBeNull();
    expect(await parkedSnapshot(kept({ private: true }))).toBeNull();
  });

  it("reads a binary document's content, and skips one not exported yet", async () => {
    const snap = await parkedSnapshot(kept({ binary: true, mime: "x/y", content: new Blob([new Uint8Array([9])]) }));
    expect(snap).toMatchObject({ binary: true, text: "", mime: "x/y", bytes: new Uint8Array([9]) });
    expect(await parkedSnapshot(kept({ binary: true, content: null }))).toBeNull();
  });
});
