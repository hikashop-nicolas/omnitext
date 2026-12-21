import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fingerprint, PositionTracker, positionToRestore, type CurrentView } from "./reading-position";
import type { StoredPosition } from "./recent-files";

describe("fingerprint", () => {
  it("is the same for the same bytes and changes with them", async () => {
    const a = await fingerprint(new Blob(["hello world"]));
    expect(await fingerprint(new Blob(["hello world"]))).toBe(a);
    expect(await fingerprint(new Blob(["hello World"]))).not.toBe(a);
    expect(a.startsWith("11:")).toBe(true);
  });

  it("sees a change near the end of a large file", async () => {
    const big = new Uint8Array(300_000);
    const a = await fingerprint(new Blob([big]));
    big[299_000] = 1;
    expect(await fingerprint(new Blob([big]))).not.toBe(a);
  });
});

describe("positionToRestore", () => {
  const stored: StoredPosition = { editor: "codemirror", at: { line: 40 }, fp: "f1", savedAt: 1 };
  it("restores only the same content in the same editor", () => {
    expect(positionToRestore(stored, "codemirror", "f1")).toEqual({ line: 40 });
    expect(positionToRestore(stored, "codemirror", "f2"), "the file changed").toBeNull();
    expect(positionToRestore(stored, "milkdown", "f1"), "another view").toBeNull();
    expect(positionToRestore(undefined, "codemirror", "f1")).toBeNull();
  });
});

describe("PositionTracker", () => {
  let view: CurrentView | null;
  let where: Record<string, unknown> | null;
  let saved: { id: string; pos: StoredPosition }[];
  let store: Map<string, StoredPosition>;
  const tracker = () =>
    new PositionTracker<string>({
      current: () => view,
      load: async (id) => store.get(id),
      save: async (id, pos) => {
        saved.push({ id, pos });
        store.set(id, pos);
      },
      delay: 1000,
      now: () => 5,
    });

  beforeEach(() => {
    vi.useFakeTimers();
    where = { line: 1 };
    view = { sessionId: "s1", editorId: "codemirror", getPosition: () => where };
    saved = [];
    store = new Map();
  });
  afterEach(() => vi.useRealTimers());

  it("returns the stored position for the same file, then saves moves at most once per delay", async () => {
    store.set("a.md", { editor: "codemirror", at: { line: 12 }, fp: "f", savedAt: 0 });
    const tr = tracker();
    expect(await tr.track("s1", "a.md", "f")).toEqual({ line: 12 });
    where = { line: 30 };
    tr.poke();
    tr.poke();
    where = { line: 31 };
    tr.poke();
    expect(saved).toHaveLength(0);
    vi.advanceTimersByTime(1000);
    expect(saved.map((s) => s.pos.at)).toEqual([{ line: 31 }]);
    expect(saved[0]!.pos).toMatchObject({ editor: "codemirror", fp: "f", savedAt: 5 });
  });

  it("does not restore a changed file, and saves against the new content", async () => {
    store.set("a.md", { editor: "codemirror", at: { line: 12 }, fp: "old", savedAt: 0 });
    const tr = tracker();
    expect(await tr.track("s1", "a.md", "new")).toBeNull();
    where = { line: 12 };
    tr.flush();
    expect(saved[0]!.pos.fp, "same place, but in the new content: still saved").toBe("new");
  });

  it("skips a save when nothing moved", async () => {
    store.set("a.md", { editor: "codemirror", at: { line: 12 }, fp: "f", savedAt: 0 });
    const tr = tracker();
    await tr.track("s1", "a.md", "f");
    where = { line: 12 };
    tr.flush();
    expect(saved).toHaveLength(0);
  });

  it("stops following a document once another one is on screen", async () => {
    const tr = tracker();
    await tr.track("s1", "a.md", "f");
    view = { sessionId: "s2", editorId: "codemirror", getPosition: () => ({ line: 99 }) };
    tr.flush();
    tr.poke();
    vi.advanceTimersByTime(2000);
    expect(saved).toHaveLength(0);
  });

  it("looks the position up with the content's fingerprint", async () => {
    const asked: [string, string][] = [];
    const tr = new PositionTracker<string>({ current: () => view, load: async (id, fp) => (asked.push([id, fp]), undefined), save: async () => undefined });
    expect(await tr.track("s1", "a.pdf", "fp1")).toBeNull();
    expect(asked).toEqual([["a.pdf", "fp1"]]);
  });

  it("does not restore into a document that replaced it while loading", async () => {
    store.set("a.md", { editor: "codemirror", at: { line: 12 }, fp: "f", savedAt: 0 });
    const tr = tracker();
    view = { sessionId: "s2", editorId: "codemirror" };
    expect(await tr.track("s1", "a.md", "f")).toBeNull();
  });

  it("moves the fingerprint on when the document is saved over its file", async () => {
    const tr = tracker();
    await tr.track("s1", "a.md", "f");
    where = { line: 8 };
    tr.contentSaved("s1", "g");
    expect(saved.at(-1)!.pos).toMatchObject({ fp: "g", at: { line: 8 } });
  });
});
