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

/** Where the cursor is, and the marks the next typed letter gets there. */
interface Caret {
  pos: number;
  marks: readonly Mark[];
}

function caretOf(state: EditorState): Caret | null {
  const { $from, empty } = state.selection;
  return empty && $from.parent.isTextblock ? { pos: $from.pos, marks: state.storedMarks ?? $from.marks() } : null;
}

// Outer marks open first and close last. At the cursor a symbol goes on the side that matches where
// typing lands; otherwise the browser writes outside the mark and a phone keyboard starts over.
function widget(pos: number, text: string, opening: boolean, mark: Mark, caret: Caret | null): Decoration {
  const rank = Object.keys(mark.type.schema.marks).indexOf(mark.type.name) / 100;
  const typing = caret?.pos === pos && mark.isInSet(caret.marks);
  const side = opening ? (typing ? -5 : 10) + rank : (typing ? 5 : -10) - rank;
  // no position in the key: a symbol that only moved keeps its element
  return Decoration.widget(pos, symbol(text), { side, key: `${opening ? "o" : "c"}${side}${text}`, ignoreSelection: true, marks: [] });
}

function inlineSymbols(block: Node, start: number, caret: Caret | null, out: Decoration[]): void {
  const open = new Map<Mark, number>();
  const close = (mark: Mark, at: number): void => {
    const sym = markSymbols(mark);
    const from = open.get(mark)!;
    open.delete(mark);
    if (!sym || from === at) return;
    out.push(widget(from, sym[0], true, mark, caret));
    out.push(widget(at, sym[1], false, mark, caret));
  };
  let pos = start;
  block.forEach((child) => {
    for (const m of [...open.keys()]) if (!m.isInSet(child.marks)) close(m, pos);
    for (const m of child.marks) if (!open.has(m) && ![...open.keys()].some((o) => o.eq(m))) open.set(m, pos);
    pos += child.nodeSize;
  });
  for (const m of [...open.keys()]) close(m, pos);
}

export function symbolDecorations(doc: Node, caret: Caret | null = null): DecorationSet {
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
    if (lead) out.push(Decoration.widget(pos + 1, symbol(lead), { side: -100, key: `l${lead}`, ignoreSelection: true }));
    inlineSymbols(node, pos + 1, caret, out);
    return false;
  });
  return DecorationSet.create(doc, out);
}

/** Only between two pieces of text can the cursor change the side of a symbol. */
const atMarkEdge = (state: EditorState): boolean => state.selection.empty && state.selection.$from.textOffset === 0;

/** Turns the symbols on or off; the choice travels as transaction meta. */
export const symbolsPlugin = $prose(
  () =>
    new Plugin<{ on: boolean; set: DecorationSet }>({
      key: symbolsKey,
      state: {
        init: () => ({ on: false, set: DecorationSet.empty }),
        apply(tr, prev, old, state: EditorState) {
          const meta = tr.getMeta(symbolsKey) as boolean | undefined;
          const on = meta ?? prev.on;
          if (!on) return { on, set: DecorationSet.empty };
          if (meta === undefined && !tr.docChanged && !atMarkEdge(old) && !atMarkEdge(state)) return prev;
          return { on, set: symbolDecorations(state.doc, caretOf(state)) };
        },
      },
      props: {
        decorations: (state) => symbolsKey.getState(state)?.set,
      },
    }),
);
