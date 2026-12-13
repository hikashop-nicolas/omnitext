// Shows the Markdown symbols (**, #, >, `...) around formatted text in the rich view, on demand.
// They are drawn beside the text, not part of it: editing still works on the formatted text.
import { $prose } from "@milkdown/kit/utils";
import { Plugin, PluginKey, type EditorState } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import type { Mark, Node } from "@milkdown/kit/prose/model";

export const symbolsKey = new PluginKey<{ on: boolean; set: DecorationSet }>("ot-md-symbols");

/** What each mark is written as, before and after the text it covers. */
function markSymbols(mark: Mark): [string, string] | null {
  switch (mark.type.name) {
    case "strong": {
      const m = String(mark.attrs.marker ?? "*").repeat(2);
      return [m, m];
    }
    case "emphasis": {
      const m = String(mark.attrs.marker ?? "*");
      return [m, m];
    }
    case "strike_through":
      return ["~~", "~~"];
    case "inlineCode":
      return ["`", "`"];
    case "link":
      return ["[", `](${String(mark.attrs.href ?? "")})`];
    default:
      return null;
  }
}

function symbol(text: string, cls = "ot-md-sym"): () => HTMLElement {
  return () => {
    const s = document.createElement("span");
    s.className = cls;
    s.textContent = text;
    return s;
  };
}

// Opening symbols of outer marks come first, closing ones last; `rank` keeps that order at one spot.
function widget(pos: number, text: string, opening: boolean, rank: number, key: string): Decoration {
  return Decoration.widget(pos, symbol(text), { side: opening ? 10 + rank : -10 - rank, key, ignoreSelection: true, marks: [] });
}

function inlineSymbols(block: Node, start: number, out: Decoration[]): void {
  const open = new Map<Mark, number>();
  const close = (mark: Mark, at: number): void => {
    const sym = markSymbols(mark);
    const from = open.get(mark)!;
    open.delete(mark);
    if (!sym || from === at) return;
    const rank = Object.keys(mark.type.schema.marks).indexOf(mark.type.name);
    out.push(widget(from, sym[0], true, rank, `o${from}${mark.type.name}`));
    out.push(widget(at, sym[1], false, rank, `c${at}${mark.type.name}${sym[1]}`));
  };
  let pos = start;
  block.forEach((child) => {
    for (const m of [...open.keys()]) if (!m.isInSet(child.marks)) close(m, pos);
    for (const m of child.marks) if (!open.has(m) && ![...open.keys()].some((o) => o.eq(m))) open.set(m, pos);
    pos += child.nodeSize;
  });
  for (const m of [...open.keys()]) close(m, pos);
}

export function symbolDecorations(doc: Node): DecorationSet {
  const out: Decoration[] = [];
  doc.descendants((node, pos, parent) => {
    if (node.type.name === "code_block") {
      const fence = "```" + String(node.attrs.language ?? "");
      out.push(Decoration.widget(pos, symbol(fence, "ot-md-sym ot-md-fence"), { side: -1, key: `f${pos}${fence}` }));
      out.push(Decoration.widget(pos + node.nodeSize, symbol("```", "ot-md-sym ot-md-fence"), { side: -1, key: `e${pos + node.nodeSize}` }));
      return false;
    }
    if (!node.isTextblock) return true;
    let lead = "";
    if (node.type.name === "heading") lead = "#".repeat(Number(node.attrs.level) || 1) + " ";
    if (parent?.type.name === "blockquote") lead = "> " + lead;
    // a list's marker on its first line; a checkbox keeps its own box, which can be clicked
    if (parent?.type.name === "list_item" && parent.firstChild === node && parent.attrs.checked == null)
      lead = (parent.attrs.listType === "ordered" ? String(parent.attrs.label ?? "1.") : "-") + " ";
    if (lead) out.push(Decoration.widget(pos + 1, symbol(lead), { side: -1, key: `l${pos}${lead}`, ignoreSelection: true }));
    inlineSymbols(node, pos + 1, out);
    return false;
  });
  return DecorationSet.create(doc, out);
}

/** Turns the symbols on or off; the choice travels as transaction meta. */
export const symbolsPlugin = $prose(
  () =>
    new Plugin<{ on: boolean; set: DecorationSet }>({
      key: symbolsKey,
      state: {
        init: () => ({ on: false, set: DecorationSet.empty }),
        apply(tr, prev, _old, state: EditorState) {
          const meta = tr.getMeta(symbolsKey) as boolean | undefined;
          const on = meta ?? prev.on;
          if (!on) return { on, set: DecorationSet.empty };
          if (meta === undefined && !tr.docChanged) return prev;
          return { on, set: symbolDecorations(state.doc) };
        },
      },
      props: {
        decorations: (state) => symbolsKey.getState(state)?.set,
      },
    }),
);
