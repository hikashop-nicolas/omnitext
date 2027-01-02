import type {
  EditorInstance,
  EditorModule,
  EditorMountContext,
  TreeView,
} from "../core/types";
import { t } from "../i18n";
import { injectStyle } from "./ui/dom";
import { DomTextZoom, iconButton, REDO_ICON, svgIcon, UNDO_ICON } from "./text-zoom";

// Tree editor for structured data (JSON/JSON5/YAML). It asks the format for a "tree"
// view (a parsed value + a stringify fn), renders an editable collapsible tree, and
// edits the value in place. Supports editing leaf values, renaming object keys,
// adding/removing object fields and array items, and turning a leaf into a nested
// object/array (type a JSON value like [] or {} into the field). getText returns the
// original text byte-for-byte until something is edited, then the format's stringify
// (which reformats) - an explicitly-lossy convenience view.

const STYLE_ID = "omnitext-tree-style";
/** Entries shown per object/array before a "Show more" button; the rest stay in the data. */
export const PAGE = 100;
// A single record can have many editable fields. Limit the first screen's
// controls across the tree, not just the number of entries in one container.
const FIRST_PAGE = 20;
const AUTO_ROWS = 60;
const UNDO_DEPTH = 50;
/** Nodes deeper than this start folded and build their entries only when opened. */
export const OPEN_DEPTH = 30;
const LOCK_KEY = "omnitext:treeLocked";
const LOCK_ICON = '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>';
const UNLOCK_ICON = '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>';

function ensureStyles(): void {
  injectStyle(STYLE_ID, `
    .ot-zoom-wrap > .ot-tree { flex: 1 1 auto; min-height: 0; height: auto; }
    .ot-tree {
      height: 100%; overflow: auto; background: var(--canvas); color: var(--text); padding: 14px 18px;
      font: calc(13px * var(--ot-zoom, 1))/1.6 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      /* Borders mixed from the text colour stay visible on both themes; the theme's own
         --border is tuned for panels and all but vanishes against the dark canvas. */
      --ot-line: color-mix(in srgb, var(--text) 24%, transparent);
    }
    .ot-tree .ot-head, .ot-tree .ot-row { display: flex; align-items: flex-start; gap: 0.45em; margin: 0.25em 0; }
    .ot-tree .ot-head > *, .ot-tree .ot-row > * { flex: 0 0 auto; }
    /* No room beside the key: a long value takes a line of its own below it. */
    /* The indent lines leaf keys up with the keys of nested nodes, past their toggle. */
    .ot-tree .ot-row { flex-wrap: wrap; padding-left: 1.85em; }
    .ot-tree .ot-kids { margin-left: 1.7em; padding-left: 0.75em; border-left: 1px solid var(--ot-line); }
    .ot-tree .ot-kids[hidden] { display: none; }
    .ot-tree .ot-toggle {
      width: 1.4em; height: 1.4em; flex: 0 0 1.4em; margin-top: 0.2em; padding: 0; border: 0; border-radius: 4px;
      background: transparent; color: var(--muted); cursor: pointer; font-size: 0.85em; line-height: 1.4em;
    }
    .ot-tree .ot-toggle:hover { background: var(--surface-hover); color: var(--text); }
    .ot-tree .ot-type, .ot-tree .ot-key { color: var(--muted); padding-top: 0.15em; }
    .ot-tree select.ot-kind {
      font: inherit; font-size: 0.92em; padding: 1px 2px; border-radius: 5px; cursor: pointer;
      border: 1px solid var(--ot-line); background: var(--surface); color: var(--muted);
    }
    .ot-tree select.ot-kind:hover { color: var(--text); }
    .ot-tree input, .ot-tree textarea {
      border: 1px solid var(--ot-line); background: var(--surface); color: var(--text);
      font: inherit; padding: 0.15em 0.55em; border-radius: 5px; margin: 0;
    }
    /* A value grows with its text up to the row's width, then wraps onto more lines. */
    .ot-tree .ot-leaf {
      field-sizing: content; min-width: 6em; max-width: 100%; flex: 0 1 auto;
      resize: none; overflow: hidden; white-space: pre-wrap; overflow-wrap: anywhere;
    }
    @supports not (field-sizing: content) { .ot-tree .ot-leaf { flex: 1 1 auto; } }
    .ot-tree input.ot-keyinput { field-sizing: content; min-width: 7em; max-width: 50%; color: var(--accent); }
    .ot-tree input:hover, .ot-tree textarea:hover { border-color: color-mix(in srgb, var(--text) 45%, transparent); }
    .ot-tree input:focus, .ot-tree textarea:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
    .ot-tree .ot-del {
      border: 0; background: transparent; color: var(--muted); cursor: pointer;
      font-size: 1.15em; line-height: 1; padding: 0.15em 0.45em; border-radius: 4px;
    }
    .ot-tree .ot-del:hover { color: #e5484d; background: var(--surface-hover); }
    .ot-tree .ot-add {
      border: 1px dashed var(--ot-line); background: transparent; color: var(--text);
      cursor: pointer; font: inherit; font-size: 0.92em; padding: 0.15em 0.75em; border-radius: 6px;
    }
    .ot-tree .ot-add:hover { border-color: var(--accent); color: var(--accent); }
    /* Locked: values read as text, nothing to add, remove or convert. */
    .ot-tree.ot-locked .ot-add, .ot-tree.ot-locked .ot-del, .ot-tree.ot-locked .ot-kind { display: none; }
    .ot-tree.ot-locked input, .ot-tree.ot-locked textarea { border-color: transparent; background: transparent; cursor: text; }
    .ot-tree.ot-locked input.ot-keyinput { color: var(--accent); }
    .ot-tree-error { padding: 16px; color: var(--muted); }
  `);
}

const isContainer = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object";

/** Parse to a primitive if possible (for live keystroke updates); else keep as string. */
function parsePrimitive(s: string): unknown {
  try {
    const v: unknown = JSON.parse(s);
    if (v === null || ["string", "number", "boolean"].includes(typeof v)) return v;
  } catch {
    /* not a primitive */
  }
  return s;
}

/** Parse any JSON value (incl objects/arrays) on commit; else keep as string. */
function parseAny(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

export type Kind = "value" | "list" | "object";

export function kindOf(v: unknown): Kind {
  return Array.isArray(v) ? "list" : isContainer(v) ? "object" : "value";
}

/** Convert a value to another kind without losing data, or null when that would drop
 *  something (a list or object with several entries cannot become one value, and an
 *  object's keys would be lost as a list). */
export function convertKind(v: unknown, to: Kind): { value: unknown } | null {
  const from = kindOf(v);
  if (from === to) return { value: v };
  if (from === "value") {
    const empty = v === "";
    return { value: to === "list" ? (empty ? [] : [v]) : empty ? {} : { field: v } };
  }
  const entries = Object.values(v as Record<string, unknown>);
  if (to === "value") {
    if (entries.length === 0) return { value: "" };
    if (entries.length === 1 && !isContainer(entries[0])) return { value: entries[0] };
    return null;
  }
  if (to === "object") return { value: { ...(v as unknown[]) } }; // list indexes become keys
  return entries.length === 0 ? { value: [] } : null; // object -> list would drop the keys
}

function canConvertKind(value: unknown, to: Kind): boolean {
  if (!isContainer(value) || kindOf(value) === to || to === "object") return true;
  if (Array.isArray(value)) return value.length === 0 || (value.length === 1 && !isContainer(value[0]));
  const keys = Object.keys(value);
  return keys.length === 0 || (to === "value" && keys.length === 1 && !isContainer(value[keys[0]!]));
}

function readLocked(): boolean {
  try {
    return localStorage.getItem(LOCK_KEY) === "1";
  } catch {
    return false;
  }
}

let sizing: boolean | null = null;
/** Chrome sizes a field to its text with CSS; elsewhere the height follows the text from script. */
const fieldSizing = (): boolean => (sizing ??= typeof CSS !== "undefined" && !!CSS.supports?.("field-sizing", "content"));

function autoHeight(el: HTMLTextAreaElement): void {
  requestAnimationFrame(() => {
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  });
}

class TreeInstance implements EditorInstance {
  private remaining = AUTO_ROWS;
  private serialized: string | null = null;
  get deferTextComparison(): boolean { return this.originalText.length >= 100_000; }
  private appended = new WeakMap<object, number>();
  private value: unknown = null;
  private stringify: (v: unknown) => string = (v) => JSON.stringify(v, null, 2);
  private originalText = "";
  private dirty = false;
  /** How many entries each object/array shows, and whether it is open: kept per value so
   *  an edit (which re-renders) does not fold everything back or hide what was revealed. */
  private shown = new WeakMap<object, number>();
  private opened = new WeakMap<object, boolean>();
  private notifyChange: () => void = () => {};
  private wrap: HTMLElement | null = null;
  private outer: HTMLElement | null = null;
  private zoom: DomTextZoom | null = null;
  /** The host cannot save this document: always locked, no toggle. */
  private hostReadOnly = false;
  private locked = false;
  private lockBtn: HTMLButtonElement | null = null;
  /** Whole values from before each edit; a burst of typing in one field is one step. */
  private undoStack: unknown[] = [];
  private redoStack: unknown[] = [];
  private typing = false;
  private undoBtns: HTMLButtonElement[] = [];

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    ensureStyles();
    this.originalText = ctx.text;
    this.notifyChange = ctx.onChange;
    this.hostReadOnly = !!ctx.readOnly;

    const fmt = ctx.format;
    if (!fmt?.toView) {
      container.textContent = t("tree.unavailable");
      return;
    }
    try {
      const view = fmt.toView(ctx.model, "tree") as TreeView;
      this.value = view.value;
      this.stringify = view.stringify;
    } catch (err) {
      const e = document.createElement("div");
      e.className = "ot-tree-error";
      e.textContent = t("tree.error", { error: err instanceof Error ? err.message : String(err) });
      container.appendChild(e);
      this.wrap = e;
      return;
    }

    const wrap = document.createElement("div");
    wrap.className = "ot-tree";
    const outer = document.createElement("div");
    outer.className = "ot-zoom-wrap";
    outer.appendChild(wrap);
    container.appendChild(outer);
    this.wrap = wrap;
    this.outer = outer;
    const lead: HTMLElement[] = [];
    if (!this.hostReadOnly) {
      this.lockBtn = iconButton(LOCK_ICON, t("tree.lock"), () => this.setLocked(!this.locked, true));
      this.undoBtns = ([[false, UNDO_ICON, "code.undo"], [true, REDO_ICON, "code.redo"]] as const).map(([redo, icon, key]) => {
        const b = iconButton(icon, t(key), () => this.step(redo));
        b.addEventListener("pointerdown", (e) => e.preventDefault()); // the keyboard stays open
        return b;
      });
      lead.push(...this.undoBtns, this.lockBtn);
      wrap.addEventListener("keydown", (e) => {
        if (!(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing) return;
        const k = e.key.toLowerCase();
        const redo = k === "y" || (k === "z" && e.shiftKey);
        if (k !== "z" && k !== "y") return;
        e.preventDefault(); // the tree's history, not one field's
        this.step(redo);
      });
    }
    this.zoom = new DomTextZoom(outer, wrap, lead);
    this.setLocked(this.hostReadOnly || readLocked(), false);
  }

  statusItems(): HTMLElement | null {
    return this.zoom?.bar.el ?? null;
  }

  /** Locked shows the data without letting a stray tap change it; the choice is remembered. */
  private setLocked(on: boolean, remember: boolean): void {
    this.locked = on;
    this.syncUndo();
    this.wrap?.classList.toggle("ot-locked", on);
    const b = this.lockBtn;
    if (b) {
      const label = t(on ? "tree.unlock" : "tree.lock");
      b.innerHTML = svgIcon(on ? LOCK_ICON : UNLOCK_ICON);
      b.title = label;
      b.setAttribute("aria-label", label);
      b.setAttribute("aria-pressed", String(on));
    }
    if (remember) {
      try {
        localStorage.setItem(LOCK_KEY, on ? "1" : "0");
      } catch {
        // storage off: the choice lasts until the editor closes
      }
    }
    this.render();
  }

  private render(): void {
    if (!this.wrap) return;
    this.remaining = AUTO_ROWS;
    this.wrap.textContent = "";
    this.wrap.appendChild(
      isContainer(this.value)
        ? this.buildNode(this.value, [], [], 0)
        : this.buildLeaf(this.value, (v) => {
            this.value = v;
          }),
    );
  }

  /** One object/array: a header line (toggle, key, size, remove) with its entries indented
   *  beneath it, so a nested value reads under its key rather than beside it. Open by default
   *  down to OPEN_DEPTH; a large one shows PAGE entries at a time, so a huge file stays usable. */
  private buildNode(obj: Record<string, unknown>, lead: HTMLElement[], trail: HTMLElement[], depth: number): HTMLElement {
    const isArray = Array.isArray(obj);
    const keys = isArray ? null : Object.keys(obj);
    const n = isArray ? obj.length : keys!.length;
    const limit = this.shown.get(obj) ?? (n > AUTO_ROWS ? FIRST_PAGE : PAGE);
    this.shown.set(obj, limit);
    const node = document.createElement("div");
    const head = document.createElement("div");
    head.className = "ot-head";
    const kids = document.createElement("div");
    kids.className = "ot-kids";

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "ot-toggle";
    let filled = false;
    const setOpen = (open: boolean) => {
      this.opened.set(obj, open);
      if (open && !filled) {
        filled = true;
        this.fillKids(kids, obj, keys, n, limit, depth);
      }
      kids.hidden = !open;
      toggle.textContent = open ? "▼" : "▶";
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? t("tree.collapse") : t("tree.expand"));
    };
    toggle.addEventListener("click", () => setOpen(kids.hidden === true));
    const auto = depth < OPEN_DEPTH && (depth === 0 || Math.min(limit, n) <= this.remaining);
    setOpen(this.opened.get(obj) ?? auto);

    const type = document.createElement("span");
    type.className = "ot-type";

    type.textContent = isArray
      ? n === 1 ? t("tree.itemsOne") : t("tree.items", { n })
      : n === 1 ? t("tree.keysOne") : t("tree.keys", { n });
    head.append(toggle, ...lead, type, ...trail);

    node.append(head, kids);
    return node;
  }

  private fillKids(kids: HTMLElement, obj: Record<string, unknown>, keys: string[] | null, n: number, limit: number, depth: number): void {
    const isArray = keys === null;
    const end = Math.min(n, limit);
    const tail = Math.max(end, n - (this.appended.get(obj) ?? 0));
    this.remaining -= end + (n - tail);
    const append = (i: number) => {
      const key = keys ? keys[i]! : String(i);
      const keyEls: HTMLElement[] = [];
      if (isArray) {
        const idx = document.createElement("span");
        idx.className = "ot-key";
        idx.textContent = `${key}:`;
        keyEls.push(idx);
      } else {
        const keyInput = document.createElement("input");
        keyInput.className = "ot-keyinput";
        keyInput.value = key;
        keyInput.readOnly = this.locked;
        keyInput.addEventListener("change", () => this.renameKey(obj, key, keyInput.value));
        const colon = document.createElement("span");
        colon.className = "ot-key";
        colon.textContent = ":";
        keyEls.push(keyInput, colon);
      }
      const del = document.createElement("button");
      del.type = "button";
      del.className = "ot-del";
      del.textContent = "×";
      del.title = t("tree.remove");
      del.setAttribute("aria-label", t("tree.remove"));
      del.addEventListener("click", () => this.removeEntry(obj, key, isArray));

      const child = obj[key];
      if (isContainer(child)) {
        kids.appendChild(this.buildNode(child, [...keyEls, this.buildKind(obj, key)], [del], depth + 1));
      } else {
        const row = document.createElement("div");
        row.className = "ot-row";
        row.append(...keyEls, this.buildKind(obj, key), del, this.buildLeaf(child, (v) => (obj[key] = v)));
        kids.appendChild(row);
      }
    };
    for (let i = 0; i < end; i++) append(i);

    if (tail > end) {
      const moreRow = document.createElement("div");
      moreRow.className = "ot-row";
      const more = document.createElement("button");
      more.type = "button";
      more.className = "ot-add";
      const hidden = tail - end;
      more.textContent = t("tree.showMore", { n: Math.min(PAGE, hidden), hidden });
      more.addEventListener("click", () => {
        this.shown.set(obj, limit + PAGE);
        this.render();
      });
      moreRow.append(more);
      kids.appendChild(moreRow);
    }

    // Adding to a long list must not materialize every hidden row.
    for (let i = tail; i < n; i++) append(i);
    const addRow = document.createElement("div");
    addRow.className = "ot-row";
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "ot-add";
    addBtn.textContent = isArray ? t("tree.addItem") : t("tree.addField");
    addBtn.addEventListener("click", () => this.addEntry(obj, isArray));
    addRow.append(addBtn);
    kids.appendChild(addRow);

  }

  /** Value / list / object picker for one entry; converts it in place. */
  private buildKind(parent: Record<string, unknown>, key: string): HTMLSelectElement {
    const current = parent[key];
    const sel = document.createElement("select");
    sel.className = "ot-kind";
    sel.title = t("tree.kind");
    sel.setAttribute("aria-label", t("tree.kind"));
    const labels: Record<Kind, string> = { value: t("tree.kindValue"), list: t("tree.kindList"), object: t("tree.kindObject") };
    for (const kind of ["value", "list", "object"] as Kind[]) {
      const opt = document.createElement("option");
      opt.value = kind;
      opt.textContent = labels[kind];
      opt.selected = kind === kindOf(current);
      // Converting an array to an object would copy the entire array just
      // to enable this option. Do that work only when actually selected.
      if (!canConvertKind(current, kind)) {
        opt.disabled = true;
        opt.title = t("tree.kindLocked");
      }
      sel.appendChild(opt);
    }
    sel.addEventListener("change", () => {
      const next = convertKind(parent[key], sel.value as Kind);
      if (!next) return this.render();
      this.checkpoint();
      parent[key] = next.value;
      this.markDirty();
      this.render();
    });
    return sel;
  }

  private buildLeaf(value: unknown, set: (v: unknown) => void): HTMLElement {
    const input = document.createElement("textarea");
    input.className = "ot-leaf";
    input.rows = 1;
    input.spellcheck = false;
    input.readOnly = this.locked;
    input.value = value === null ? "null" : String(value);
    if (!fieldSizing()) autoHeight(input);
    // Enter commits as it did in a one-line field; Shift+Enter starts a new line in the text.
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.shiftKey || e.isComposing || input.readOnly) return;
      e.preventDefault();
      input.dispatchEvent(new Event("change"));
    });
    input.addEventListener("focus", () => (this.typing = false));
    input.addEventListener("input", () => {
      if (!fieldSizing()) autoHeight(input);
      if (!this.typing) this.checkpoint();
      this.typing = true;
      set(parsePrimitive(input.value));
      this.markDirty();
    });
    // On commit, allow turning a leaf into a nested object/array (type [] or {}).
    input.addEventListener("change", () => {
      this.typing = false;
      const parsed = parseAny(input.value);
      set(parsed);
      this.markDirty();
      if (isContainer(parsed)) this.render();
    });
    return input;
  }

  private renameKey(obj: Record<string, unknown>, oldKey: string, newKey: string): void {
    if (newKey === oldKey || newKey === "") {
      this.render();
      return;
    }
    this.checkpoint();
    const entries = Object.entries(obj);
    for (const k of Object.keys(obj)) delete obj[k];
    for (const [k, v] of entries) obj[k === oldKey ? newKey : k] = v;
    this.markDirty();
    this.render();
  }

  private removeEntry(obj: Record<string, unknown>, key: string, isArray: boolean): void {
    this.checkpoint();
    if (isArray) (obj as unknown as unknown[]).splice(Number(key), 1);
    else delete obj[key];
    this.markDirty();
    this.render();
  }

  private addEntry(obj: Record<string, unknown>, isArray: boolean): void {
    this.checkpoint();
    this.appended.set(obj, (this.appended.get(obj) ?? 0) + 1);
    if (isArray) {
      (obj as unknown as unknown[]).push("");
    } else {
      let key = "field";
      let n = 1;
      while (key in obj) key = `field${n++}`;
      obj[key] = "";
    }
    this.markDirty();
    this.render();
  }

  /** Called before an edit: keeps the value as it was, for Undo. */
  private checkpoint(): void {
    let copy: unknown;
    try {
      copy = structuredClone(this.value);
    } catch {
      return; // a value that cannot be copied is edited without history
    }
    this.undoStack.push(copy);
    if (this.undoStack.length > UNDO_DEPTH) this.undoStack.shift();
    this.redoStack = [];
    this.syncUndo();
  }

  private step(redo: boolean): void {
    if (this.locked) return;
    const from = redo ? this.redoStack : this.undoStack;
    const to = redo ? this.undoStack : this.redoStack;
    if (!from.length) return;
    const view = this.viewState();
    to.push(this.value);
    this.value = from.pop();
    this.applyViewState(view);
    this.typing = false;
    this.markDirty();
    this.render();
    this.syncUndo();
  }

  private syncUndo(): void {
    const [u, r] = this.undoBtns;
    if (u) u.disabled = this.locked || !this.undoStack.length;
    if (r) r.disabled = this.locked || !this.redoStack.length;
  }

  /** Which branches are open and how far each list is shown, by path, to survive Undo. */
  private viewState(): Map<string, [boolean | undefined, number | undefined, number | undefined]> {
    const out = new Map<string, [boolean | undefined, number | undefined, number | undefined]>();
    const walk = (v: unknown, path: string): void => {
      if (!isContainer(v)) return;
      const o = v as object;
      if (this.opened.has(o) || this.shown.has(o) || this.appended.has(o)) out.set(path, [this.opened.get(o), this.shown.get(o), this.appended.get(o)]);
      if (this.opened.get(o) === false) return;
      for (const [k, c] of Object.entries(v)) walk(c, `${path}\u0000${k}`);
    };
    walk(this.value, "");
    return out;
  }

  private applyViewState(view: Map<string, [boolean | undefined, number | undefined, number | undefined]>): void {
    const walk = (v: unknown, path: string): void => {
      if (!isContainer(v)) return;
      const o = v as object;
      const s = view.get(path);
      if (s) {
        if (s[0] !== undefined) this.opened.set(o, s[0]);
        if (s[1] !== undefined) this.shown.set(o, s[1]);
        if (s[2] !== undefined) this.appended.set(o, s[2]);
      }
      if (s?.[0] === false) return;
      for (const [k, c] of Object.entries(v)) walk(c, `${path}\u0000${k}`);
    };
    walk(this.value, "");
  }

  private markDirty(): void {
    this.serialized = null;
    this.dirty = true;
    this.notifyChange();
  }

  getText(): string {
    return this.dirty ? (this.serialized ??= this.stringify(this.value)) : this.originalText;
  }

  /** The whole tree as text: on screen long lists show their first entries only. */
  printable(): HTMLElement | null {
    if (!this.zoom) return null;
    const sheet = document.createElement("div");
    sheet.className = "ot-paper-tree";
    const add = (parent: HTMLElement, key: string | null, value: unknown): void => {
      const row = parent.appendChild(document.createElement("div"));
      if (key !== null) row.appendChild(document.createElement("b")).textContent = `${key}: `;
      if (!isContainer(value)) {
        row.append(value === null ? "null" : String(value));
        return;
      }
      const entries = Object.entries(value);
      if (!entries.length) row.append(Array.isArray(value) ? "[]" : "{}");
      const kids = entries.length ? parent.appendChild(document.createElement("div")) : null;
      if (kids && key !== null) kids.className = "ot-paper-kids";
      for (const [k, v] of entries) add(kids!, k, v);
    };
    add(sheet, null, this.value);
    return sheet;
  }

  selection(): unknown {
    return null;
  }

  focus(): void {
    this.wrap?.querySelector<HTMLElement>("input, textarea")?.focus();
  }

  dispose(): void {
    this.zoom?.dispose();
    this.zoom = null;
    (this.outer ?? this.wrap)?.remove();
    this.wrap = null;
    this.outer = null;
  }
}

export const treeEditor: EditorModule = {
  create: () => new TreeInstance(),
};
