// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderMarkdown } from "./markdown.impl";
import { cleanPreviewHtml } from "./preview-html";

const show = (md: string) => cleanPreviewHtml(renderMarkdown(md), { headingIds: true });

describe("Markdown preview", () => {
  it("turns GitHub alerts into callouts", () => {
    const html = show("> [!WARNING]\n> Mind the gap.\n\n> [!NOTE] same line\n");
    expect(html).toContain('<div class="markdown-alert markdown-alert-warning"><p class="markdown-alert-title">Warning</p>');
    expect(html).toContain("Mind the gap.");
    expect(html).toContain("<blockquote>"); // a marker with text after it stays a quote, as on GitHub
  });

  it("shows front matter as a block instead of a heading", () => {
    const html = show("---\ntitle: Hi <there>\n---\n# Body\n");
    expect(html).toContain('<pre class="ot-front-matter"><code class="language-yaml">title: Hi &lt;there&gt;</code></pre>');
    expect(html).toContain('<h1 id="ot-body">Body</h1>');
    expect(html).not.toContain("<hr>");
  });

  it("keeps GitHub's slug for a heading ending in spaces", () => {
    expect(show("## Contributors ![b](x.png)\n")).toContain('id="ot-contributors-"');
  });
});

describe("Markdown tables", () => {
  it("puts each table in its own scroll box", () => {
    expect(show("| a | b |\n|---|---|\n| 1 | 2 |\n")).toMatch(/^<div class="ot-table-scroll"><table>/);
  });
});

describe("Markdown footnotes", () => {
  it("numbers footnotes and links them both ways", () => {
    const html = show("Text[^a] and more[^b].\n\n[^a]: First note.\n[^b]: Second note.\n");
    expect(html).toMatch(/<sup><a id="footnote-ref-a" href="#footnote-a" data-footnote-ref="" aria-describedby="footnote-label">1<\/a><\/sup>/);
    expect(html).toContain('<section class="footnotes" data-footnotes="">');
    expect(html).toContain("First note.");
    expect(html).toContain('href="#footnote-ref-a"');
    expect(html).toContain(">Footnotes</h2>");
  });
});
