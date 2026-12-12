import { describe, expect, it } from "vitest";
import { looksLikeMermaid, mermaidFormat } from "./mermaid";
import { mermaidImpl } from "./mermaid.impl";
import type { PreviewView } from "../core/types";

describe("mermaid format", () => {
  it("recognises diagrams after front matter and comments", () => {
    expect(looksLikeMermaid("graph TD\n  A-->B")).toBe(true);
    expect(looksLikeMermaid("---\ntitle: Flow\n---\n%% note\nflowchart LR\n  a --> b")).toBe(true);
    expect(looksLikeMermaid("sequenceDiagram\n  Alice->>Bob: Hi")).toBe(true);
    expect(looksLikeMermaid("pie title Pets\n  \"Dogs\" : 3")).toBe(true);
  });

  it("leaves ordinary text alone", () => {
    expect(looksLikeMermaid("pie crust, then the filling")).toBe(false);
    expect(looksLikeMermaid("graph theory notes")).toBe(false);
    expect(looksLikeMermaid("")).toBe(false);
    expect(mermaidFormat.detect({ sample: "Shopping list\n- eggs", filename: "notes" })).toBe(0);
  });

  it("previews the source as an escaped Mermaid block", () => {
    const view = mermaidImpl.toView!("graph TD\n  A-->B<br/>", "preview") as PreviewView;
    expect(view.html).toBe('<pre class="mermaid">graph TD\n  A--&gt;B&lt;br/&gt;</pre>');
  });
});
