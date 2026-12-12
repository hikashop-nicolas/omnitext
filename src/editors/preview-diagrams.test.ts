// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { mermaidBlocks } from "./preview-diagrams";

describe("preview diagrams", () => {
  it("finds Markdown, AsciiDoc and .mmd blocks once each", () => {
    const root = document.createElement("div");
    root.innerHTML = [
      '<pre><code class="language-mermaid">graph TD\nA-->B</code></pre>',
      '<div class="listingblock mermaid"><div class="content"><pre>sequenceDiagram\nA->>B: hi</pre></div></div>',
      '<pre class="mermaid">pie\n"a": 1</pre>',
      '<pre><code class="language-js">let x</code></pre>',
      '<pre class="mermaid">   </pre>',
    ].join("");
    expect(mermaidBlocks(root).map((b) => b.source.split("\n")[0])).toEqual(["graph TD", "sequenceDiagram", "pie"]);
    expect(mermaidBlocks(root)[0].block.localName).toBe("pre");
  });
});
