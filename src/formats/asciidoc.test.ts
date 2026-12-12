// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { StringStream } from "@codemirror/language";
import { asciidocToHtml, diagramsAsSource } from "./asciidoc.impl";
import { asciidocMode } from "./asciidoc-mode";

const DOC = `= The Title
:toc:

== Section

Some *bold*, _italic_ and \`mono\` text.

NOTE: Mind this.

[source,js]
----
const a = 1; // *not bold*
----

include::secret.adoc[]

video::https://x.test/clip.mp4[]

image::https://x.test/song.mp3[Song]

++++
<script>alert(1)</script><b onclick="x()">raw</b>
++++
`;

describe("AsciiDoc preview", () => {
  it("renders the title, sections, admonitions and code", async () => {
    const html = await asciidocToHtml(DOC);
    expect(html).toContain("<h1>The Title</h1>");
    expect(html).toContain('id="toc"');
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("admonitionblock note");
    expect(html).toContain("const a = 1; // *not bold*");
  });

  it("never reads includes and strips scripts from passthrough blocks", async () => {
    const html = await asciidocToHtml(DOC);
    expect(html).not.toMatch(/<script|onclick/);
    expect(html).toContain("<b>raw</b>");
    expect(html).toContain('href="secret.adoc"');
  });

  it("plays audio and video given by address", async () => {
    const box = document.createElement("div");
    box.innerHTML = await asciidocToHtml(DOC);
    expect(box.querySelector("video")!.getAttribute("src")).toBe("https://x.test/clip.mp4");
    expect(box.querySelector("audio")!.getAttribute("src")).toBe("https://x.test/song.mp3");
  });
  it("carries the upstream fixes for compat-mode ++ and verse in a list", async () => {
    expect(await asciidocToHtml("Title\n=====\n\nall ++a++ x")).toContain("all <code>a</code> x");
    const html = await asciidocToHtml("* item\n+\n[verse]\nline one\n+\nAfter.");
    expect(html).toMatch(/<pre class="content">line one<\/pre>/);
    expect(html).toMatch(/<p>After\.<\/p>/);
  });
});

describe("AsciiDoc highlighting", () => {
  // Runs the stream parser line by line and collects [text, style] pairs.
  function tokens(src: string): [string, string | null][] {
    const out: [string, string | null][] = [];
    const state = asciidocMode.startState!(2);
    for (const line of src.split("\n")) {
      const s = new StringStream(line, 2, 2);
      if (line === "") { asciidocMode.blankLine?.(state, 2); continue; }
      while (!s.eol()) {
        const style = asciidocMode.token(s, state);
        out.push([s.current(), style]);
        s.start = s.pos;
      }
    }
    return out.filter(([t]) => t.trim() !== "");
  }

  it("marks titles, attributes, admonitions and inline styles", () => {
    const t = tokens("= Title\n:toc: left\nNOTE: x\nA *b* and `c` https://x.test/y[link]");
    expect(t).toContainEqual(["= Title", "heading"]);
    expect(t).toContainEqual([":toc:", "attributeName"]);
    expect(t).toContainEqual(["NOTE: ", "keyword"]);
    expect(t).toContainEqual(["*b*", "strong"]);
    expect(t).toContainEqual(["`c`", "string"]);
    expect(t).toContainEqual(["https://x.test/y", "link"]);
  });

  it("leaves listing blocks plain until their delimiter", () => {
    const t = tokens("----\n*not bold*\n----\n*bold*");
    expect(t).toEqual([
      ["----", "processingInstruction"],
      ["*not bold*", "monospace"],
      ["----", "processingInstruction"],
      ["*bold*", "strong"],
    ]);
  });
  it("marks anchors, table cells, callouts, breaks and conditionals", () => {
    const t = tokens("[[top]]\n|a |b\n<1> First\n+\n'''\nifdef::env-github[]\nx #hi# ^2^ +lit+");
    expect(t).toContainEqual(["[[top]]", "meta"]);
    expect(t).toContainEqual(["|", "processingInstruction"]);
    expect(t).toContainEqual(["<1>", "atom"]);
    expect(t).toContainEqual(["+", "processingInstruction"]);
    expect(t).toContainEqual(["'''", "processingInstruction"]);
    expect(t).toContainEqual(["ifdef::env-github[]", "keyword"]);
    expect(t).toContainEqual(["#hi#", "emphasis"]);
    expect(t).toContainEqual(["^2^", "atom"]);
    expect(t).toContainEqual(["+lit+", "string"]);
  });

  it("keeps [mermaid] and [graphviz] blocks as source for the preview to draw", async () => {
    expect(diagramsAsSource("[mermaid,flow,svg]\n----\ngraph TD\n----\n[mermaid] x")).toBe("[source,mermaid]\n----\ngraph TD\n----\n[mermaid] x");
    expect(diagramsAsSource("[graphviz, deps, svg]\n----\ndigraph {}\n----")).toBe("[source,dot]\n----\ndigraph {}\n----");
    const html = await asciidocToHtml("[mermaid]\n....\npie\n\"a\": 1\n....\n");
    expect(html).toContain('class="language-mermaid"');
  });
});
