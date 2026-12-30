import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { localeFor } from "./i18n";

// scripts/gen-sw.mjs: which files the worker precaches, and what an update reuses.
const { canCarry, classify, wantsLanguage } = await import("../scripts/sw-lib.mjs");
const { generateSw } = await import("../scripts/gen-sw.mjs");

describe("precache filter", () => {
  it("leaves the engines and the CJK faces to the network", () => {
    for (const p of [
      "assets/pdfcraft_wasm_bg.wasm-COrSPoAC.br",
      "assets/deckcraft_wasm_bg.wasm-C2y4dtlk.br",
      "libav/libav-6.9.8.1-video.wasm.wasm",
      "assets/BIZUDPGothic-Regular-Cb4pYHWU.ttf",
      "assets/NanumGothic-Regular-xHXjSUfO.ttf",
      "assets/OmnitextHans-Regular-CwUUVu26.otf",
      "tikzkit/fonts/TikZKitCMR10-Regular.woff",
      "assets/tikz.worker-Bx3k9Qa1.js",
    ]) expect(classify(p), p).toBe("lazy");
  });
  it("precaches everything else the app needs", () => {
    for (const p of ["index.html", "assets/index-abc.js", "assets/Inter-Regular-x.ttf", "assets/geoeditor.impl-x.js", "svgedit/omni.html", "libav/libav-6.9.8.1-audio.wasm.wasm"]) {
      expect(classify(p), p).toBe("precache");
    }
  });
  it("skips the worker itself and the screenshots", () => {
    for (const p of ["sw.js", "shots/a.png", "assets/.DS_Store"]) expect(classify(p), p).toBe("skip");
  });
});

describe("interface languages", () => {
  it("leaves them to the network, bar the browser's own", () => {
    expect(classify("assets/lang/hu/x1.js")).toBe("lazy");
    const wanted = (langs: string[]) => ["fr", "he", "hu", "id", "nb", "zh", "zh-TW"].filter((c) => wantsLanguage(`assets/lang/${c}/x1.js`, langs));
    expect(wanted(["hu-HU", "en"])).toEqual(["hu"]);
    expect(wanted(["zh-Hant-HK", "nn", "iw", "in"])).toEqual(["he", "id", "nb", "zh-TW"]);
    expect(wantsLanguage("assets/index-1.js", ["hu"])).toBe(false);
  });
  it("agrees with the app on every tag", () => {
    for (const tag of ["fr-CA", "zh", "zh-CN", "zh-TW", "zh-Hant", "no", "nn-NO", "iw", "in-ID", "sr-Latn", "pt-BR"]) {
      expect(wantsLanguage(`assets/lang/${localeFor(tag)}/x1.js`, [tag]), tag).toBe(true);
    }
  });
});

describe("carry-over", () => {
  it("reuses a file whose digest is unchanged, hashed name or not", () => {
    expect(canCarry("svgedit/a.js", { "svgedit/a.js": "1" }, { "svgedit/a.js": "1" })).toBe(true);
    expect(canCarry("svgedit/a.js", { "svgedit/a.js": "1" }, { "svgedit/a.js": "2" })).toBe(false);
    expect(canCarry("svgedit/a.js", {}, { "svgedit/a.js": "1" })).toBe(false);
  });
  it("falls back to hashed names only for a cache from before the digests", () => {
    expect(canCarry("assets/x-1.js", null, {})).toBe(true);
    expect(canCarry("svgedit/a.js", null, { "svgedit/a.js": "1" })).toBe(false);
  });
});

// A fake CacheStorage: one Map per cache, keyed by the path relative to the scope.
function fakeCaches() {
  const store = new Map<string, Map<string, Response>>();
  const key = (r: string | Request) => (typeof r === "string" ? r : new URL(r.url).pathname.slice(1)).replace(/\?.*$/, "");
  const open = async (name: string) => {
    if (!store.has(name)) store.set(name, new Map());
    const c = store.get(name)!;
    return {
      match: async (r: string | Request) => c.get(key(r))?.clone(),
      put: async (r: string | Request, res: Response) => void c.set(key(r), res),
    };
  };
  return { store, api: { open, keys: async () => [...store.keys()], delete: async (n: string) => store.delete(n) } };
}

/** Runs the generated worker's install handler against a dist folder; returns the fetched paths. */
async function install(dist: string, caches: ReturnType<typeof fakeCaches>): Promise<string[]> {
  const fetched: string[] = [];
  const handlers: Record<string, (e: unknown) => void> = {};
  const self = { addEventListener: (t: string, fn: (e: unknown) => void) => (handlers[t] = fn), location: { origin: "https://x" }, navigator: { languages: ["hu-HU"] } };
  const fetch = async (url: string) => {
    fetched.push(url);
    return new Response(readFileSync(join(dist, url)), { headers: { "Content-Type": "text/plain" } });
  };
  new Function("self", "caches", "fetch", readFileSync(join(dist, "sw.js"), "utf8"))(self, caches.api, fetch);
  let done: Promise<unknown> = Promise.resolve();
  handlers.install!({ waitUntil: (p: Promise<unknown>) => (done = p) });
  await done;
  return fetched.sort();
}

describe("generated worker", () => {
  let dir = "";
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const write = (files: Record<string, string>) => {
    for (const [p, body] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, p)), { recursive: true });
      writeFileSync(join(dir, p), body);
    }
  };
  const deploy1 = {
    "index.html": '<script type="module" src="./assets/index-1.js"></script><link rel="stylesheet" href="./assets/index-1.css">',
    "assets/index-1.js": "boot",
    "assets/index-1.css": "css",
    "assets/chunk-1.js": "chunk",
    "assets/deckcraft_wasm_bg.wasm-1.br": "deck",
    "assets/lang/hu/1.js": "hu",
    "assets/lang/fr/1.js": "fr",
    "assets/BIZUDPGothic-Regular-1.ttf": "font",
    "svgedit/same.js": "same",
    "svgedit/changed.js": "old",
  };

  it("precaches no LAZY file and refetches only what changed", async () => {
    dir = mkdtempSync(join(tmpdir(), "omnitext-sw-"));
    write(deploy1);
    generateSw(dir);
    const caches = fakeCaches();
    expect(await install(dir, caches)).toEqual(["assets/chunk-1.js", "assets/index-1.css", "assets/index-1.js", "assets/lang/hu/1.js", "index.html", "svgedit/changed.js", "svgedit/same.js"]);
    // The deck engine is used once: the fetch handler caches it like any other request.
    const [first] = [...caches.store.values()];
    first!.set("assets/deckcraft_wasm_bg.wasm-1.br", new Response("deck"));

    write({ "svgedit/changed.js": "new" });
    generateSw(dir);
    expect(await install(dir, caches)).toEqual(["assets/index-1.css", "assets/index-1.js", "index.html", "svgedit/changed.js"]);
    const second = caches.store.get((await caches.api.keys()).at(-1)!)!;
    expect(await second.get("svgedit/same.js")?.text()).toBe("same");
    expect(await second.get("assets/deckcraft_wasm_bg.wasm-1.br")?.text()).toBe("deck");
    expect(second.has("assets/BIZUDPGothic-Regular-1.ttf")).toBe(false); // never used, never fetched
  });

  it("reuses only hashed names from a cache made before the digests", async () => {
    dir = mkdtempSync(join(tmpdir(), "omnitext-sw-"));
    write(deploy1);
    generateSw(dir);
    const caches = fakeCaches();
    const legacy = await caches.api.open("omnitext-legacy");
    for (const p of ["assets/chunk-1.js", "svgedit/same.js"]) await legacy.put(p, new Response(deploy1[p as keyof typeof deploy1]));
    expect(await install(dir, caches)).toEqual(["assets/index-1.css", "assets/index-1.js", "assets/lang/hu/1.js", "index.html", "svgedit/changed.js", "svgedit/same.js"]);
  });

  it("tells the open windows about an update, not about the first install", async () => {
    dir = mkdtempSync(join(tmpdir(), "omnitext-sw-"));
    write(deploy1);
    generateSw(dir);
    const caches = fakeCaches();
    const activate = async (): Promise<string[]> => {
      const told: string[] = [];
      const handlers: Record<string, (e: unknown) => void> = {};
      const clients = { claim: async () => {}, matchAll: async () => [{ postMessage: (m: { type: string }) => told.push(m.type) }] };
      const self = { addEventListener: (t: string, fn: (e: unknown) => void) => (handlers[t] = fn), clients };
      new Function("self", "caches", readFileSync(join(dir, "sw.js"), "utf8"))(self, caches.api);
      let done: Promise<unknown> = Promise.resolve();
      handlers.activate!({ waitUntil: (p: Promise<unknown>) => (done = p) });
      await done;
      return told;
    };
    await install(dir, caches);
    expect(await activate()).toEqual([]);
    write({ "svgedit/changed.js": "new" });
    generateSw(dir);
    await install(dir, caches);
    expect(await activate()).toEqual(["omnitext-activated"]);
  });
});
