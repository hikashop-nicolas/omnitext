// @vitest-environment happy-dom
import fs from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { OmnitextEngine } from "../core/engine";
import type { EditorDescriptor, EditorMountContext, HostAPI } from "../core/types";
import { saveSettings } from "../settings";

// Mount then dispose every registered editor: no listener it put on document or window, and
// no interval it started, may outlive it. One-shot timeouts end by themselves and are allowed.

/** Editors that cannot be checked here, and why. */
const SKIP: Record<string, string> = {
  sqliteviewer: "sql.js fetches its wasm by URL, which node cannot load",
};
/** Leaks in a library an editor wraps: expected to fail until fixed there. */
const KNOWN: Record<string, string> = {
  doc: "richdoc's assist popup leaves mousedown/keydown on document",
  docx: "richdoc's assist popup leaves mousedown/keydown on document",
  odt: "richdoc's assist popup leaves mousedown/keydown on document",
  sheet: "sheetedit's formula bar and assist leave click/mousedown/keydown/resize listeners",
};

async function descriptors(): Promise<EditorDescriptor[]> {
  const out: EditorDescriptor[] = [];
  const dir = `${process.cwd()}/src/editors/`;
  for (const f of fs.readdirSync(dir).filter((f) => /^[\w-]+\.ts$/.test(f) && !/\.(impl|test|worker)\.ts$/.test(f))) {
    if (!fs.readFileSync(dir + f, "utf8").includes('kind: "editor"')) continue;
    for (const v of Object.values((await import(`./${f.slice(0, -3)}`)) as Record<string, unknown>)) {
      const d = v as EditorDescriptor;
      if (d?.manifest?.kind === "editor" && typeof d.load === "function") out.push(d);
    }
  }
  return out;
}

type Listener = { target: EventTarget; type: string; fn: unknown; capture: boolean };

/** Records document/window listeners and intervals until stop(). */
function track(): { listeners: Listener[]; intervals: Set<unknown>; stop(): void } {
  const listeners: Listener[] = [];
  const intervals = new Set<unknown>();
  const undo: (() => void)[] = [];
  const capture = (o: unknown): boolean => (typeof o === "boolean" ? o : !!(o as AddEventListenerOptions | undefined)?.capture);
  for (const target of [document, window] as EventTarget[]) {
    const { addEventListener: add, removeEventListener: remove } = target;
    target.addEventListener = function (this: EventTarget, type: string, fn: EventListenerOrEventListenerObject | null, o?: boolean | AddEventListenerOptions) {
      const entry = { target, type, fn, capture: capture(o) };
      const signal = typeof o === "object" ? o.signal : undefined;
      if (!signal?.aborted && !(typeof o === "object" && o.once)) listeners.push(entry);
      signal?.addEventListener("abort", () => {
        const i = listeners.indexOf(entry);
        if (i >= 0) listeners.splice(i, 1);
      });
      return add.call(this, type, fn, o);
    };
    target.removeEventListener = function (this: EventTarget, type: string, fn: EventListenerOrEventListenerObject | null, o?: boolean | EventListenerOptions) {
      const i = listeners.findIndex((l) => l.target === target && l.type === type && l.fn === fn && l.capture === capture(o));
      if (i >= 0) listeners.splice(i, 1);
      return remove.call(this, type, fn, o);
    };
    undo.push(() => Object.assign(target, { addEventListener: add, removeEventListener: remove }));
  }
  const g = globalThis as unknown as { setInterval: (...a: unknown[]) => unknown; clearInterval: (id: unknown) => void };
  const { setInterval: si, clearInterval: ci } = g;
  g.setInterval = (...a) => {
    const id = si(...a);
    intervals.add(id);
    return id;
  };
  g.clearInterval = (id) => {
    intervals.delete(id);
    ci(id);
  };
  undo.push(() => Object.assign(g, { setInterval: si, clearInterval: ci }));
  return { listeners, intervals, stop: () => undo.forEach((u) => u()) };
}

const settle = () => new Promise((r) => setTimeout(r, 30));

beforeAll(() => {
  // A consent dialog belongs to the app, not the editor that asked: answer it up front.
  saveSettings({ mapBasemap: "deny", instrumentSounds: "deny" });
  // happy-dom has no Option constructor; the rich document editors build <select>s with it.
  (globalThis as { Option?: unknown }).Option ??= function (text = "", value?: string) {
    const o = document.createElement("option");
    o.text = text;
    if (value !== undefined) o.value = value;
    return o;
  };
});

function mountAndDispose(d: EditorDescriptor, host: HostAPI): () => Promise<void> {
  return async () => {
    const mod = await d.load();
    const el = document.createElement("div");
    document.body.appendChild(el);
    const inst = mod.create(host);
    const ctx: EditorMountContext = {
      text: "hello",
      bytes: new Uint8Array([1, 2, 3, 4]),
      binary: !!d.manifest.readOnly,
      model: "hello",
      format: null,
      view: d.manifest.consumesViews[0]!,
      onChange: () => undefined,
    };
    try {
      inst.mount(el, ctx); // input it cannot read is fine: the error view must clean up too
    } catch {
      /* the app falls back to another editor, and still disposes this one */
    }
    await settle();
    inst.dispose();
    await settle();
    el.remove();
  };
}

describe("editor lifecycle", async () => {
  const all = (await descriptors()).filter((d) => !SKIP[d.manifest.id]);
  const host = new OmnitextEngine({ fallbackEditorId: "codemirror" }).host("test");

  // Every editor once first: a library's one-time setup (module load, a per-document listener)
  // is not a leak, and must not land in whichever test happens to be running when it finishes.
  beforeAll(async () => {
    let added = 0;
    const { addEventListener: add } = document;
    document.addEventListener = function (this: Document, ...a: Parameters<Document["addEventListener"]>) {
      added++;
      return add.apply(this, a);
    };
    try {
      for (const d of all) await mountAndDispose(d, host)();
      // Heavy lazy imports finish late under load: wait until document listeners stop arriving.
      for (let quiet = 0, seen = -1, i = 0; quiet < 3 && i < 50; i++, seen = added) {
        await new Promise((r) => setTimeout(r, 100));
        quiet = added === seen ? quiet + 1 : 0;
      }
    } finally {
      document.addEventListener = add;
    }
  }, 60_000);

  it("finds the registered editors", () => {
    expect(all.length).toBeGreaterThan(30);
  });

  for (const d of all) {
    const id = d.manifest.id;
    const test = KNOWN[id] ? it.fails : it;
    test(`${id} leaves nothing behind${KNOWN[id] ? ` (known: ${KNOWN[id]})` : ""}`, async () => {
      const t = track();
      try {
        await mountAndDispose(d, host)();
      } finally {
        t.stop();
      }
      expect(t.listeners.map((l) => `${l.target === document ? "document" : "window"}:${l.type}`)).toEqual([]);
      expect(t.intervals.size).toBe(0);
    });
  }
});
