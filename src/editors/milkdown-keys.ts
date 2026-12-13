// Typing fixes for the rich Markdown editor, mostly for phone keyboards.
import { $inputRule, $prose, $useKeymap } from "@milkdown/kit/utils";
import { InputRule } from "@milkdown/kit/prose/inputrules";
import { liftListItem } from "@milkdown/kit/prose/schema-list";
import { Plugin, PluginKey, type Command, type EditorState, type Transaction } from "@milkdown/kit/prose/state";
import type { Step } from "@milkdown/kit/prose/transform";
import type { Node } from "@milkdown/kit/prose/model";

// What it takes to put back the text a shortcut like "- " or "# " turned into a block.
interface Shortcut {
  steps: { step: Step; doc: Node }[];
  from: number;
  to: number;
  text: string;
  /** Where the cursor was left, so only a Backspace right there undoes the shortcut. */
  at: number;
}

const shortcutKey = new PluginKey<Shortcut | null>("ot-undo-shortcut");

function inputRulesMeta(state: EditorState, tr: Transaction): { transform: Transaction; from: number; to: number; text: string } | null {
  for (const p of state.plugins) {
    if (!(p.spec as { isInputRules?: boolean }).isInputRules) continue;
    const m = tr.getMeta(p);
    if (m?.transform) return m;
  }
  return null;
}

/**
 * Backspace right after a shortcut gives its text back, like on a desktop keyboard. The editor's
 * own undo forgets the shortcut at the next selection change or appended step, which a phone
 * keyboard and the editor's trailing paragraph both make.
 */
const undoShortcutPlugin = $prose(
  () =>
    new Plugin<Shortcut | null>({
      key: shortcutKey,
      state: {
        init: () => null,
        apply(tr, prev, _old, state) {
          const m = inputRulesMeta(state, tr);
          if (m) {
            const steps = m.transform.steps.map((step, i) => ({ step, doc: m.transform.docs[i]! }));
            return { steps, from: m.from, to: m.to, text: m.text, at: state.selection.from };
          }
          if (!prev) return null;
          if (tr.docChanged && !tr.getMeta("appendedTransaction")) return null;
          if (!tr.docChanged) return prev;
          const steps = [...prev.steps, ...tr.steps.map((step, i) => ({ step, doc: tr.docs[i]! }))];
          return { ...prev, steps, at: tr.mapping.map(prev.at) };
        },
      },
    }),
);

const undoShortcut: Command = (state, dispatch) => {
  const s = shortcutKey.getState(state);
  if (!s || !state.selection.empty || state.selection.from !== s.at) return false;
  if (dispatch) {
    const tr = state.tr;
    for (let i = s.steps.length - 1; i >= 0; i--) tr.step(s.steps[i]!.step.invert(s.steps[i]!.doc));
    tr.insertText(s.text, s.from, s.to);
    dispatch(tr.scrollIntoView());
  }
  return true;
};

/** Backspace at the start of a list item turns it into plain text instead of joining it upward. */
const liftAtItemStart: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  const item = state.schema.nodes.list_item;
  if (!empty || !item || $from.parentOffset > 0 || $from.depth < 2) return false;
  const parent = $from.node(-1);
  if (parent.type !== item || $from.index(-1) !== 0) return false;
  return liftListItem(item)(state, dispatch);
};

// one $useKeymap keeps a single command per key, so each Backspace rule has its own
const undoShortcutKeymap = $useKeymap("otUndoShortcut", {
  UndoShortcut: { shortcuts: "Backspace", priority: 120, command: () => undoShortcut },
});
const liftListItemKeymap = $useKeymap("otLiftListItem", {
  LiftListItem: { shortcuts: "Backspace", priority: 110, command: () => liftAtItemStart },
});

/** "[ ] " or "[x] " at the start of a line makes a checkbox, not only after "- ". */
const checkboxRule = $inputRule(
  () =>
    new InputRule(/^\[([ xX])\]\s$/, (state, match, start, end) => {
      const { list_item: item, bullet_list: list, paragraph } = state.schema.nodes;
      const $start = state.doc.resolve(start);
      if (!item || !list || $start.parent.type !== paragraph || $start.node(-1).type === item) return null;
      const tr = state.tr.delete(start, end);
      const range = tr.doc.resolve(start).blockRange();
      if (!range) return null;
      return tr.wrap(range, [{ type: list }, { type: item, attrs: { checked: match[1] !== " " } }]);
    }),
);

export const milkdownTypingFixes = [undoShortcutPlugin, undoShortcutKeymap, liftListItemKeymap, checkboxRule].flat();
