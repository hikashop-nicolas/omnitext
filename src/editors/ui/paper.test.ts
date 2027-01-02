// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { cleanPage, paperCss, tableSheet } from "./paper";

describe("paper sheets", () => {
  it("keeps a page's CSS from fetching unless its web pictures were allowed", () => {
    const css = 'a { background: url("https://x.test/a.png"); } b { background: url("data:image/png;base64,AA"); } c { background: image-set("https://x.test/b.png" 1x); }';
    const out = paperCss(css, false);
    expect(out).not.toContain("x.test/a.png");
    expect(out).toContain("data:image/png;base64,AA");
    expect(out).not.toContain("image-set(");
    expect(paperCss(css, true)).toContain("https://x.test/a.png");
  });

  it("treats an address it cannot read as one to drop", () => {
    expect(paperCss('a { background: url("data:x\\") , url(https://x.test/c.png"); }', false)).not.toContain("x.test");
  });

  it("carries the page's own root size and variables into the sheet", () => {
    expect(paperCss(":root { --a: 1.5rem; } p:root { } .b { margin: -.5rem; }", false, 10)).toBe("html { --a: 15px; } p:root { } .b { margin: -5px; }");
  });

  it("takes out what could run or fetch, and keeps the content", () => {
    const page = new DOMParser().parseFromString(
      '<body onload="bad()"><script>bad()</script><img src="https://x.test/a.png" onerror="bad()" srcset="https://x.test/b.png 2x"><img src="data:image/png;base64,AA">' +
        '<a href="javascript:bad()">one</a><a href="https://x.test/">two</a><iframe src="https://x.test"></iframe><svg><use href="https://x.test/s.svg#a"></use><use href="#b"></use></svg>' +
        '<p style="background: url(https://x.test/p.png); color: red">text</p></body>', "text/html");
    cleanPage(page.documentElement, false);
    const html = page.documentElement.outerHTML;
    expect(html).not.toMatch(/bad\(\)|x\.test\/(a|b|s|p)\b|iframe/);
    expect(html).toContain('<a href="https://x.test/">two</a>');
    expect(html).toContain("data:image/png;base64,AA");
    expect(html).toContain('href="#b"');
    expect(html).toContain("color: red");
  });

  it("writes a table with every cell", () => {
    expect(tableSheet([["a", "b"], ["1", "<2>"]]).textContent).toBe("ab1<2>");
  });
});
