import { toElement } from "./latex-drawings";

// Draws the diagrams of a rendered preview: Mermaid and Graphviz (DOT), from Markdown code
// blocks, AsciiDoc blocks and .mmd/.gv files. A diagram its engine cannot read stays as code.

export type DiagramEngine = "mermaid" | "graphviz";

const BLOCKS: [DiagramEngine, string][] = [
  ["mermaid", "pre > code.language-mermaid, pre.mermaid, .mermaid > .content > pre"],
  ["graphviz", "pre > code.language-dot, pre > code.language-graphviz, pre > code.language-gv, pre.graphviz"],
];

/** The engine a code block's language names, if any. */
export function diagramEngine(language: string): DiagramEngine | null {
  const l = language.trim().toLowerCase();
  return l === "mermaid" ? "mermaid" : l === "dot" || l === "graphviz" || l === "gv" ? "graphviz" : null;
}

/** Each diagram block under root: the element to replace, its source and its engine. */
export function diagramBlocks(root: ParentNode): { block: Element; source: string; engine: DiagramEngine }[] {
  const seen = new Set<Element>();
  const out: { block: Element; source: string; engine: DiagramEngine }[] = [];
  for (const [engine, selector] of BLOCKS) {
    for (const el of Array.from(root.querySelectorAll(selector))) {
      const block = el.localName === "code" ? el.parentElement! : el;
      if (seen.has(block)) continue;
      seen.add(block);
      const source = (block.textContent ?? "").trim();
      if (source) out.push({ block, source, engine });
    }
  }
  return out;
}

function dark(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

let seq = 0;
let mermaidTheme: string | null = null;
type Viz = { render(src: string, opts: { format: string }): { status: string; output?: string } };
let viz: Promise<Viz> | null = null;

// The diagram as SVG text, or null when its engine cannot read it
async function svgFor(engine: DiagramEngine, source: string, light = false): Promise<string | null> {
  if (engine === "graphviz") {
    viz ??= import("@viz-js/viz").then((m) => m.instance() as Promise<Viz>);
    const r = (await viz).render(source, { format: "svg" });
    return r.status === "success" && r.output ? r.output : null;
  }
  const { default: mermaid } = await import("mermaid");
  const theme = dark() && !light ? "dark" : "default";
  if (mermaidTheme !== theme) {
    // strict: no scripts, no clicks, labels sanitized; nothing is fetched
    mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme, fontFamily: "system-ui, sans-serif" });
    mermaidTheme = theme;
  }
  const id = `ot-mermaid-${++seq}`;
  try {
    return (await mermaid.render(id, source)).svg;
  } catch {
    return null;
  } finally {
    // a failed render can leave its scratch element on the page
    document.getElementById(`d${id}`)?.remove();
  }
}

// Graphviz gives its size in points
const toPx = (v: string | null) => {
  const m = /^([\d.]+)(pt|px)?$/.exec(v ?? "");
  return m ? Number(m[1]) * (m[2] === "pt" ? 4 / 3 : 1) : 0;
};

/** What was drawn, by the number in its wrapper's class. */
const sources: string[] = [];

/** The diagram drawn and cleaned, in a wrapper; null when it cannot be drawn. */
export async function renderDiagram(engine: DiagramEngine, source: string, doc: Document = document, light = false): Promise<HTMLElement | null> {
  let svg: string | null = null;
  try {
    svg = await svgFor(engine, source, light);
  } catch {
    svg = null;
  }
  const el = svg ? toElement(svg, doc) : null;
  if (!el) return null;
  el.setAttribute("role", "img");
  // A wide diagram fitted to the column gets tiny text: it shrinks to 60% at most, then scrolls
  const box = el.getAttribute("viewBox")?.split(/[\s,]+/).map(Number);
  const width = toPx(el.getAttribute("width")) || (box?.length === 4 ? box[2] : 0);
  if (width > 0) {
    el.setAttribute("width", String(Math.ceil(width)));
    el.removeAttribute("height");
    el.style.removeProperty("max-width");
    el.style.minWidth = `${Math.ceil(width * 0.6)}px`;
  }
  const wrap = doc.createElement("div");
  let at = sources.indexOf(source);
  if (at < 0) at = sources.push(source) - 1;
  wrap.className = `ot-diagram is-${engine} ot-source-${at}`; // a class survives the rich view's cleaning
  wrap.append(el);
  return wrap;
}

/** Replaces each diagram block under root with its drawing; stops once alive() turns false. */
export async function drawDiagrams(root: ParentNode, alive: () => boolean = () => true): Promise<void> {
  // checked after each drawing: a preview can call this before it is on the page
  for (const { block, source, engine } of diagramBlocks(root)) {
    const wrap = await renderDiagram(engine, source, block.ownerDocument);
    if (!alive()) return;
    if (wrap && block.isConnected) block.replaceWith(wrap);
  }
}

/** Draws the Mermaid diagrams of a copy made for paper again, in light colours. */
export async function lightDiagrams(root: ParentNode): Promise<void> {
  if (!dark()) return;
  for (const el of Array.from(root.querySelectorAll<HTMLElement>(".ot-diagram.is-mermaid"))) {
    const source = sources[Number(/\bot-source-(\d+)/.exec(el.className)?.[1] ?? -1)];
    const wrap = source ? await renderDiagram("mermaid", source, el.ownerDocument, true) : null;
    if (wrap) el.replaceWith(wrap);
  }
}

// Drawings by source, for the rich Markdown view, which asks again on every keystroke
const memo = new Map<string, Promise<string | null>>();

/** The drawing as markup for a code block preview, from the cache when it was drawn already. */
export function diagramMarkup(engine: DiagramEngine, source: string): Promise<string | null> {
  const key = `${engine}\n${dark() ? 1 : 0}\n${source}`;
  let hit = memo.get(key);
  if (!hit) {
    hit = renderDiagram(engine, source).then((w) => (w ? w.outerHTML : null));
    memo.set(key, hit);
    if (memo.size > 60) memo.delete(memo.keys().next().value!);
  }
  return hit;
}
