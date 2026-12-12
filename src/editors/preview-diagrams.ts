import { toElement } from "./latex-drawings";

// Draws the Mermaid diagrams of a rendered preview: Markdown's ```mermaid blocks, AsciiDoc's
// [mermaid] blocks and .mmd files. A diagram Mermaid cannot read stays as its code.

/** Code blocks that hold Mermaid: Markdown, AsciiDoc listing or literal, and .mmd previews. */
const SELECTOR = "pre > code.language-mermaid, pre.mermaid, .mermaid > .content > pre";

let seq = 0;

/** Each Mermaid block under root: the element to replace and its source. */
export function mermaidBlocks(root: ParentNode): { block: Element; source: string }[] {
  const seen = new Set<Element>();
  const out: { block: Element; source: string }[] = [];
  for (const el of Array.from(root.querySelectorAll(SELECTOR))) {
    const block = el.localName === "code" ? el.parentElement! : el;
    if (seen.has(block)) continue;
    seen.add(block);
    const source = (block.textContent ?? "").trim();
    if (source) out.push({ block, source });
  }
  return out;
}

function dark(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/** Replaces each Mermaid block under root with its drawing; stops once alive() turns false. */
export async function drawDiagrams(root: ParentNode, alive: () => boolean = () => true): Promise<void> {
  const blocks = mermaidBlocks(root);
  if (!blocks.length) return;
  const { default: mermaid } = await import("mermaid");
  // strict: no scripts, no clicks, labels sanitized; nothing is fetched
  mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: dark() ? "dark" : "default", fontFamily: "system-ui, sans-serif" });
  for (const { block, source } of blocks) {
    if (!alive()) return;
    const id = `ot-mermaid-${++seq}`;
    try {
      const { svg } = await mermaid.render(id, source);
      const el = alive() && block.isConnected ? toElement(svg, block.ownerDocument) : null;
      if (!el) continue;
      el.setAttribute("role", "img");
      // Mermaid fits the column, which makes a wide diagram's text tiny: it shrinks to 60% at most,
      // then scrolls
      const box = el.getAttribute("viewBox")?.split(/[\s,]+/).map(Number);
      if (box?.length === 4 && box[2] > 0 && box[3] > 0) {
        el.setAttribute("width", String(Math.ceil(box[2])));
        el.removeAttribute("height");
        el.style.removeProperty("max-width");
        el.style.minWidth = `${Math.ceil(box[2] * 0.6)}px`;
      }
      const wrap = block.ownerDocument.createElement("div");
      wrap.className = "ot-diagram";
      wrap.append(el);
      block.replaceWith(wrap);
    } catch {
      // not Mermaid it can read: the code stays
    } finally {
      // a failed render can leave its scratch element on the page
      document.getElementById(`d${id}`)?.remove();
    }
  }
}
