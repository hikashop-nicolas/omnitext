// Shows the Markdown symbols (**, #, >, `...) around formatted text in the rich view, on demand.
// CSS draws them from attributes: an uneditable element beside the cursor makes Android close the keyboard.
import { $prose } from "@milkdown/kit/utils";
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet, type EditorView } from "@milkdown/kit/prose/view";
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

function fenceLine(text: string): () => HTMLElement {
  return () => {
    const s = document.createElement("span");
    s.className = "ot-md-fence";
    s.textContent = text;
    return s;
  };
}

/** The first and last child of `block` that the mark on child `i` covers without a gap. */
function reach(block: Node, i: number, mark: Mark): [number, number] {
  let [first, last] = [i, i];
  while (first > 0 && mark.isInSet(block.child(first - 1).marks)) first--;
  while (last < block.childCount - 1 && mark.isInSet(block.child(last + 1).marks)) last++;
  return [first, last];
}

/** The marks that start (`side` 0) or end (1) at child `i`, outermost first. */
function edgeMarks(block: Node, i: number, side: 0 | 1): Mark[] {
  const at = block.child(i).marks.map((m) => ({ m, span: reach(block, i, m) })).filter(({ m, span }) => span[side] === i && markSymbols(m));
  return at.sort((a, b) => b.span[1] - b.span[0] - (a.span[1] - a.span[0])).map(({ m }) => m);
}

// Each piece of text carries the symbols that open before it and close after it.
function inlineSymbols(block: Node, start: number, out: Decoration[]): void {
  block.forEach((child, offset, i) => {
    const open = edgeMarks(block, i, 0).map((m) => markSymbols(m)![0]).join("");
    const close = edgeMarks(block, i, 1).reverse().map((m) => markSymbols(m)![1]).join("");
    if (!open && !close) return;
    const from = start + offset;
    out.push(Decoration.inline(from, from + child.nodeSize, { nodeName: "span", class: "ot-md-marked", "data-md-open": open, "data-md-close": close }));
  });
}

export function symbolDecorations(doc: Node): DecorationSet {
  const out: Decoration[] = [];
  doc.descendants((node, pos, parent) => {
    if (node.type.name === "code_block") {
      const fence = "```" + String(node.attrs.language ?? "");
      out.push(Decoration.widget(pos, fenceLine(fence), { side: -1, key: `f${pos}${fence}` }));
      out.push(Decoration.widget(pos + node.nodeSize, fenceLine("```"), { side: -1, key: `e${pos + node.nodeSize}` }));
      return false;
    }
    if (!node.isTextblock) return true;
    let lead = "";
    if (node.type.name === "heading") lead = "#".repeat(Number(node.attrs.level) || 1) + " ";
    if (parent?.type.name === "blockquote") lead = "> " + lead;
    // a list's marker on its first line; a checkbox keeps its own box, which can be clicked
    if (parent?.type.name === "list_item" && parent.firstChild === node && parent.attrs.checked == null)
      lead = (parent.attrs.listType === "ordered" ? String(parent.attrs.label ?? "1.") : "-") + " ";
    if (lead) out.push(Decoration.node(pos, pos + node.nodeSize, { class: "ot-md-led", "data-md-lead": lead }));
    inlineSymbols(node, pos + 1, out);
    return false;
  });
  return DecorationSet.create(doc, out);
}

/** Moves the drawn cursor past the closing symbols when the next letter goes outside the formatting. */
function placeCursor(view: EditorView): void {
  let shift = 0;
  const { $from, empty } = view.state.selection;
  const before = $from.textOffset ? null : $from.nodeBefore;
  const marks = view.state.storedMarks ?? $from.marks();
  if (symbolsKey.getState(view.state)?.on && empty && before?.marks.some((m) => !m.isInSet(marks))) {
    const { node } = view.domAtPos($from.pos, -1);
    const el = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>(".ot-md-marked");
    if (el) {
      const text = document.createRange();
      text.selectNodeContents(el);
      const [end, inner] = [[...el.getClientRects()].pop(), [...text.getClientRects()].pop()];
      if (end && inner) shift = getComputedStyle(el).direction === "rtl" ? end.left - inner.left : end.right - inner.right;
    }
  }
  if ((parseFloat(view.dom.style.getPropertyValue("--ot-md-caret")) || 0) !== shift) view.dom.style.setProperty("--ot-md-caret", `${shift}px`);
}

/** Backspace after a closing symbol deletes its last character: the formatting goes and the rest is plain text again. */
export function backspaceSymbol(state: EditorState): Transaction | null {
  const { $from, empty } = state.selection;
  const before = $from.textOffset ? null : $from.nodeBefore;
  if (!symbolsKey.getState(state)?.on || !empty || !before) return null;
  const marks = state.storedMarks ?? $from.marks();
  const block = $from.parent;
  const mark = edgeMarks(block, $from.index() - 1, 1).find((m) => !m.isInSet(marks)); // its symbol is the last one written
  if (!mark) return null;
  let from = $from.pos;
  for (let i = $from.index() - 1; i >= reach(block, $from.index() - 1, mark)[0]; i--) from -= block.child(i).nodeSize;
  const [open, close] = markSymbols(mark)!;
  const { schema } = state;
  const tr = state.tr.removeMark(from, $from.pos, mark);
  if (close.length > 1) tr.insert($from.pos, schema.text(close.slice(0, -1), marks));
  return tr.insert(from, schema.text(open, marks)).setStoredMarks(marks).scrollIntoView();
}

/** A phone keyboard deletes the letter before the symbol without sending a key: puts it back and deletes the symbol. */
export function phoneBackspace(old: EditorState, state: EditorState): Transaction | null {
  const at = old.selection.from;
  if (!state.selection.empty || state.selection.from !== at - 1 || state.doc.content.size !== old.doc.content.size - 1) return null;
  const wanted = backspaceSymbol(old);
  if (!wanted) return null;
  const tr = state.tr.replace(at - 1, at - 1, old.doc.slice(at - 1, at));
  if (!tr.doc.eq(old.doc)) return null;
  for (const step of wanted.steps) tr.step(step);
  return tr.setSelection(TextSelection.create(tr.doc, wanted.selection.from)).setStoredMarks(wanted.storedMarks);
}

/** Turns the symbols on or off; the choice travels as transaction meta. */
export const symbolsPlugin = $prose(
  () => {
    let typedAt = 0; // only the user's own typing counts as a Backspace, not an edit shared live
    return new Plugin<{ on: boolean; set: DecorationSet }>({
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
      view: () => ({ update: placeCursor }),
      appendTransaction: (trs, old, state) =>
        Date.now() - typedAt < 500 && trs.some((tr) => tr.docChanged) ? phoneBackspace(old, state) : null,
      props: {
        handleDOMEvents: {
          beforeinput: () => {
            typedAt = Date.now();
            return false;
          },
        },
        handleKeyDown(view, event) {
          if (event.key !== "Backspace" || event.altKey || event.ctrlKey || event.metaKey) return false;
          const tr = backspaceSymbol(view.state);
          if (tr) view.dispatch(tr);
          return !!tr;
        },
        decorations: (state) => symbolsKey.getState(state)?.set,
      },
    });
  },
);
