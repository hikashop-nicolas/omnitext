// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { scaleBookText, scaledSize, textSizeCss } from "./ebook-textsize";

describe("ebook text size", () => {
  it("scales absolute sizes and leaves relative ones", () => {
    expect(scaledSize("12pt")).toBe("calc(12pt * var(--ot-text-size, 1))");
    expect(scaledSize("medium")).toBe("calc(16px * var(--ot-text-size, 1))");
    for (const v of ["1.2em", "110%", "1rem", "smaller", "normal", "1.5", "0px", "", "calc(12pt * var(--ot-text-size, 1))"]) expect(scaledSize(v)).toBeNull();
  });

  it("reaches rules, inline styles and font tags, and keeps the book's root size", () => {
    const doc = document;
    doc.head.innerHTML = `<style>html { font-size: 20px } p { font-size: 12pt } @media all { h1 { font-size: 30px !important } } q { font-size: 2em }</style>`;
    doc.body.innerHTML = `<p style="font-size: 10px">a</p><font size="+1">b</font>`;
    scaleBookText(doc);
    const css = (s: CSSStyleSheet): string => Array.from(s.cssRules, (r) => r.cssText).join("\n");
    const text = css(doc.styleSheets[0]!);
    expect(text).toMatch(/p \{\s*font-size: calc\(12pt \* var/);
    expect(text).toMatch(/h1 \{\s*font-size: calc\(30px \* var\(--ot-text-size, 1\)\)/);
    expect(text).toContain("2em");
    expect(doc.querySelector("p")!.style.fontSize).toContain("10px *");
    expect(doc.querySelector("font")!.style.fontSize).toContain("18px *");
    expect(doc.documentElement.style.getPropertyValue("--ot-root-size")).toBe("20px");
    expect(textSizeCss(150)).toContain("--ot-text-size: 1.5");
  });
});
