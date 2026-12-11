// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { tikzToSvgAsync } from "@gezhi-io/tikzkit";
import { fontRule, stillSkipped, toElement } from "./latex-drawings";

describe("fontRule", () => {
  it("serves tikzkit's math faces from KaTeX's fonts", () => {
    expect(fontRule("TikZKitMath_Main", "italic", "700", "tikzkit/fonts/x.woff", "woff")).toContain('url("latexjs/fonts/KaTeX_Main-BoldItalic.woff2")');
    expect(fontRule("TikZKitMath_AMSCaps", "normal", "400", "tikzkit/fonts/x.woff", "woff")).toContain("KaTeX_AMS-Regular.woff2");
  });
  it("uses the system Helvetica for Heros, and our copies of the rest", () => {
    expect(fontRule("TikZKitHeros", "normal", "700", "", "woff")).toContain('local("Arial Bold")');
    expect(fontRule("TikZKitCMR10", "normal", "400", "tikzkit/fonts/TikZKitCMR10-Regular.woff", "woff")).toBe(
      '@font-face{font-family:TikZKitCMR10;font-style:normal;font-weight:400;src:url("tikzkit/fonts/TikZKitCMR10-Regular.woff") format("woff")}',
    );
  });
  it("drops a font from anywhere else", () => {
    expect(fontRule("TikZKitCMR10", "normal", "400", "https://example.com/f.woff", "woff")).toBeNull();
  });
});

describe("toElement", () => {
  it("strips scripts, handlers and outside links, keeps the drawing", () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10">' +
      '<script>alert(1)</script><path d="M0 0L5 5" onclick="alert(1)" style="fill:url(https://x.test/a)"/>' +
      '<a href="javascript:alert(1)"><use xlink:href="#p"/></a><set attributeName="href" to="javascript:x"/></svg>';
    const el = toElement(svg, document)!;
    expect(el.querySelector("script,set")).toBeNull();
    expect(el.querySelector("path")!.getAttribute("onclick")).toBeNull();
    expect(el.querySelector("path")!.getAttribute("style")).toBe("fill:none");
    expect(el.querySelector("a")!.hasAttribute("href")).toBe(false);
    expect(el.querySelector("use")!.getAttribute("xlink:href")).toBe("#p");
  });
  it("leaves an empty or broken picture boxed", () => {
    expect(toElement('<svg xmlns="http://www.w3.org/2000/svg"><g/></svg>', document)).toBeNull();
    expect(toElement("<svg", document)).toBeNull();
  });
  it("draws a real picture without the embedded fonts, and moves its fonts to the page", async () => {
    const src = "\\begin{tikzpicture}\\draw[->] (0,0) -- (2,1) node[right] {$x^2$ and text};\\end{tikzpicture}";
    const { svg } = await tikzToSvgAsync(src, { fontUrlPrefix: "tikzkit/fonts/", idPrefix: "t0-" });
    expect(svg).not.toContain("base64");
    const el = toElement(svg, document)!;
    expect(el.querySelector("path")).not.toBeNull();
    expect(el.querySelector("style.tikzkit-default-font-style")).toBeNull();
    const fonts = document.getElementById("ot-tikz-fonts")!.textContent!;
    expect(fonts).toContain('url("tikzkit/fonts/TikZKitCMMI10-Italic.woff")');
  });
});

describe("stillSkipped", () => {
  const skipped = ["\\usetikzlibrary", "tikzpicture", "forest", "\\foo"];
  it("drops drawn pictures and the TikZ setup they used", () => {
    expect(stillSkipped(skipped, new Set())).toEqual(["forest", "\\foo"]);
  });
  it("keeps both when a picture stayed boxed", () => {
    expect(stillSkipped(skipped, new Set(["tikzpicture"]))).toEqual(skipped);
  });
});
