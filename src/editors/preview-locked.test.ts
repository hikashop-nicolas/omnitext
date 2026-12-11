// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { lockedPage } from "./preview.impl";

const page = () => new DOMParser().parseFromString(
  '<!DOCTYPE html><html><head><script>alert(1)</script></head><body><img src="https://a.test/p.png"></body></html>', "text/html");

describe("HTML preview page", () => {
  it("blocks web pictures, styles and the document's scripts until allowed", () => {
    const html = lockedPage(page(), false);
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
    const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)![1];
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("img-src data: blob:;");
    // only our link script, by its nonce; the document's own script has none
    const nonce = csp.match(/'nonce-(\w+)'/)![1];
    expect(html).toContain(`<script nonce="${nonce}">`);
    expect(html.match(/<script nonce=/g)!.length).toBe(1);
    expect(html).toContain("<script>alert(1)</script>");
  });

  it("lets web pictures and styles in once allowed, with a new nonce each time", () => {
    const a = lockedPage(page(), true), b = lockedPage(page(), true);
    expect(a).toContain("img-src * data: blob:");
    expect(a.match(/'nonce-(\w+)'/)![1]).not.toBe(b.match(/'nonce-(\w+)'/)![1]);
  });
});
