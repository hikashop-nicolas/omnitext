// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderMarkdown } from "./markdown.impl";
import { asciidocToHtml } from "./asciidoc.impl";
import { cleanPreviewHtml } from "./preview-html";
import { typesetMath } from "../editors/preview-math";

const md = (s: string) => cleanPreviewHtml(renderMarkdown(s), { headingIds: true });

describe("math in Markdown", () => {
  it("marks inline, block and fenced math", () => {
    const html = md("Euler: $e^{i\\pi} + 1 = 0$.\n\n$$\n\\int_0^1 x\\,dx\n$$\n\n```math\na < b\n```\n");
    expect(html).toContain('<span class="ot-math" data-tex="e^{i\\pi} + 1 = 0">');
    expect(html).toContain('<div class="ot-math ot-math-block" data-tex="\\int_0^1 x\\,dx">');
    expect(html).toContain('data-tex="a &lt; b');
  });

  it("leaves prices, spaced dollars and code alone", () => {
    const html = md("It costs $5 and $10. A $ x $ here. `$a$` stays code. Escaped \\$a\\$ too.\n");
    expect(html).not.toContain("ot-math");
  });
});

describe("math in AsciiDoc", () => {
  it("marks latexmath inline and in stem blocks, but not in code", async () => {
    const html = await asciidocToHtml(":stem: latexmath\n\nArea latexmath:[\\pi r^2] here.\n\n[stem]\n++++\nx = \\frac{1}{2}\n++++\n\n----\nre = /\\(x\\)/\n----\n");
    expect(html).toContain('<span class="ot-math" data-tex="\\pi r^2">');
    expect(html).toContain('<div class="ot-math ot-math-block" data-tex="x = \\frac{1}{2}">');
    expect(html).toContain("re = /\\(x\\)/");
  });
});

describe("typesetting", () => {
  it("renders placeholders with KaTeX and adds its stylesheet once", async () => {
    const box = document.createElement("div");
    box.innerHTML = md("$x^2$ and $\\bad{$\n");
    document.body.append(box);
    await typesetMath(box, document);
    expect(box.querySelector(".ot-math .katex")).not.toBeNull();
    expect(box.querySelectorAll(".ot-math-done").length).toBe(2); // a bad formula shows as an error, not a throw
    expect(document.querySelectorAll("#ot-katex-css").length).toBe(1);
  });
});
