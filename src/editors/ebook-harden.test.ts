// @vitest-environment happy-dom
import { addBookCsp, BOOK_CSP, dropSrcset, hardenSections, stripSvgScripts } from "./ebook-harden";

describe("ebook page hardening", () => {
  it("puts the CSP first in an existing head", () => {
    const out = addBookCsp('<?xml version="1.0"?><html xmlns="x"><head><script>bad()</script></head><body/></html>');
    expect(out).toMatch(/<head><meta http-equiv="Content-Security-Policy" content="[^"]+"\/><script>/);
    expect(out).toContain(BOOK_CSP);
  });

  it("creates a head when the page has none, and never matches <header>", () => {
    expect(addBookCsp("<html lang=\"en\"><body><header>x</header></body></html>")).toMatch(
      /^<html lang="en"><head><meta [^>]+\/><\/head><body><header>/,
    );
    expect(addBookCsp("<p>bare</p>")).toMatch(/^<meta [^>]+\/><p>bare<\/p>$/);
  });

  it("drops srcset so the rewritten src is used", () => {
    const out = dropSrcset(
      '<img src="blob:x" srcset="../images/a-2x.png 2x, ../images/a.png 1x" alt="a"/><picture><source srcset=\'b.png\'/></picture>',
    );
    expect(out).toBe('<img src="blob:x" alt="a"/><picture><source/></picture>');
  });

  it("strips scripts, handlers and javascript: links from SVG pages", () => {
    const out = stripSvgScripts(
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" onload="a()">' +
        '<script>b()</script><a xlink:href="javascript:c()"><rect width="1" height="1" onclick="d()"/></a></svg>',
    );
    expect(out).not.toMatch(/script|onload|onclick|javascript/);
    expect(out).toContain("<rect");
  });

  it("serves a hardened copy from section.load and frees it on unload", async () => {
    // happy-dom cannot fetch blob: URLs, so object URLs are kept in a map here.
    const store = new Map<string, Blob>();
    vi.spyOn(URL, "createObjectURL").mockImplementation((b) => {
      const u = `blob:test/${store.size}`;
      store.set(u, b as Blob);
      return u;
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation((u) => void store.delete(u));
    vi.stubGlobal("fetch", async (u: string) => ({ blob: async () => store.get(u)!, text: async () => store.get(u)!.text() }));
    const page = URL.createObjectURL(new Blob(["<html><head></head><body>hi</body></html>"], { type: "application/xhtml+xml" }));
    let unloaded = false;
    const sections = [{ load: () => page, unload: () => void (unloaded = true) }];
    const urls = new Set<string>();
    hardenSections(sections, urls);
    const url = await sections[0].load();
    expect(url).not.toBe(page);
    expect(urls.has(url)).toBe(true);
    expect(await (await fetch(url)).text()).toContain(BOOK_CSP);
    sections[0].unload();
    expect(unloaded).toBe(true);
    expect(urls.size).toBe(0);
    expect(store.has(url)).toBe(false);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
});
