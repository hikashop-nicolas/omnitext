import { describe, expect, it } from "vitest";
import { graphvizFormat, looksLikeDot } from "./graphviz";
import { graphvizImpl } from "./graphviz.impl";
import type { PreviewView } from "../core/types";

describe("graphviz format", () => {
  it("recognises DOT graphs after comments", () => {
    expect(looksLikeDot("digraph G {\n a -> b\n}")).toBe(true);
    expect(looksLikeDot("/* made by a tool */\n// deps\nstrict graph \"my deps\" { x -- y }")).toBe(true);
    expect(looksLikeDot("# comment\ngraph{a--b}")).toBe(true);
  });

  it("leaves other text alone", () => {
    expect(looksLikeDot("graph theory is fun {really}")).toBe(false);
    expect(looksLikeDot("ÐÏ\u0011à binary")).toBe(false);
    expect(graphvizFormat.detect({ sample: "Dear Sir", filename: "letter.dot" })).toBe(0);
  });

  it("previews the source as an escaped Graphviz block", () => {
    const view = graphvizImpl.toView!("digraph { a -> b [label=\"<x>\"] }", "preview") as PreviewView;
    expect(view.html).toBe('<pre class="graphviz">digraph { a -&gt; b [label="&lt;x&gt;"] }</pre>');
  });
});
