// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { diagramBlocks, diagramEngine, drawDiagrams, renderDiagram } from "./preview-diagrams";

describe("preview diagrams", () => {
  it("finds Mermaid and Graphviz blocks from Markdown, AsciiDoc and files, once each", () => {
    const root = document.createElement("div");
    root.innerHTML = [
      '<pre><code class="language-mermaid">graph TD\nA-->B</code></pre>',
      '<div class="listingblock mermaid"><div class="content"><pre>sequenceDiagram\nA->>B: hi</pre></div></div>',
      '<pre class="mermaid">pie\n"a": 1</pre>',
      '<pre><code class="language-dot">digraph { a -> b }</code></pre>',
      '<pre class="highlight"><code class="language-graphviz" data-lang="graphviz">graph { x -- y }</code></pre>',
      '<pre class="graphviz">digraph G {}</pre>',
      '<pre><code class="language-js">let x</code></pre>',
      '<pre class="mermaid">   </pre>',
    ].join("");
    expect(diagramBlocks(root).map((b) => `${b.engine}:${b.source.split(/\s/)[0]}`)).toEqual([
      "mermaid:graph", "mermaid:sequenceDiagram", "mermaid:pie", "graphviz:digraph", "graphviz:graph", "graphviz:digraph",
    ]);
    expect(diagramBlocks(root)[0].block.localName).toBe("pre");
  });

  it("names the engine of a code block's language", () => {
    expect(diagramEngine("Mermaid")).toBe("mermaid");
    expect(diagramEngine("dot")).toBe("graphviz");
    expect(diagramEngine("gv")).toBe("graphviz");
    expect(diagramEngine("python")).toBeNull();
  });

  it("draws a Graphviz graph as a cleaned SVG that keeps its size", async () => {
    const wrap = await renderDiagram("graphviz", 'digraph { a -> b [URL="javascript:alert(1)"] }');
    expect(wrap?.className).toMatch(/^ot-diagram is-graphviz\b/);
    const svg = wrap!.querySelector("svg")!;
    expect(Number(svg.getAttribute("width"))).toBeGreaterThan(40);
    expect(svg.style.minWidth).toMatch(/px$/);
    expect(wrap!.innerHTML).not.toContain("javascript:");
    expect(wrap!.textContent).toContain("a");
  });

  it("leaves a block its engine cannot read as code", async () => {
    const root = document.createElement("div");
    root.innerHTML = '<pre class="graphviz">digraph { a -> </pre><pre class="graphviz">graph { x -- y }</pre>';
    document.body.append(root);
    await drawDiagrams(root);
    root.remove();
    expect(root.querySelectorAll("pre.graphviz")).toHaveLength(1);
    expect(root.querySelectorAll(".ot-diagram svg")).toHaveLength(1);
  });
});
