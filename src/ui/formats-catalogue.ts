// Supported formats: a read-only, searchable list of what the app opens, edits and creates.
// Built from the registered manifests only, so no editor is loaded to draw it.
import type { EditorManifest, FormatDescriptor } from "../core/types";
import { trapModalTab } from "./modal";
import { formatWords } from "./format-words";

/** What a format allows, from the most to the least. */
export type FormatCap = "create" | "edit" | "view";

export interface FormatRow {
  id: string;
  exts: string[];
  /** The view that opens it, already translated. */
  view: string;
  cap: FormatCap;
  search: string;
}

export interface CatalogueSources {
  formats: readonly FormatDescriptor[];
  /** The editor a format opens in by default. */
  editorOf(f: FormatDescriptor): EditorManifest;
  /** Some view of its own (not a last-resort fallback such as hex) can edit it. */
  editable(f: FormatDescriptor): boolean;
  /** Format ids the New dialog can start blank. Opening is never taken to mean creating. */
  creatable: ReadonlySet<string>;
  viewLabel(editorId: string): string;
}

export function buildFormatRows(src: CatalogueSources): FormatRow[] {
  const rows: FormatRow[] = [];
  const seen = new Set<string>();
  for (const f of src.formats) {
    const m = f.manifest;
    const exts = (m.extensions ?? []).map((e) => (e.startsWith(".") ? e : `.${e}`).toLowerCase());
    if (!exts.length || seen.has(m.id)) continue;
    seen.add(m.id);
    const editor = src.editorOf(f);
    const cap: FormatCap = m.readOnly || !src.editable(f) ? "view" : src.creatable.has(m.id) ? "create" : "edit";
    const view = src.viewLabel(editor.id);
    rows.push({ id: m.id, exts, view, cap, search: [m.id, ...exts, ...exts.map((e) => e.slice(1)), view, formatWords(m.id, editor.id)].join(" ").toLowerCase() });
  }
  return rows.sort((a, b) => a.exts[0]!.localeCompare(b.exts[0]!));
}

/**
 * Rows where every word of the query starts a word of the row: its name, a product, an
 * extension (with or without its dot) or its view. "word" finds Word, not passwords.
 */
export function matchFormatRows(rows: readonly FormatRow[], query: string): readonly FormatRow[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter((r) => {
    const tokens = r.search.split(/[\s/]+/);
    return words.every((w) => tokens.some((t) => t.startsWith(w)));
  });
}

export interface CatalogueText {
  title: string;
  search: string;
  none: (q: string) => string;
  count: (n: number) => string;
  opensIn: (view: string) => string;
  cap: Record<FormatCap, string>;
  close: string;
}

let seq = 0;

/** Show the catalogue as a modal; Escape, the close button or a tap outside closes it. */
export function openFormatsCatalogue(rows: readonly FormatRow[], tx: CatalogueText): void {
  const returnFocus = document.activeElement as HTMLElement | null;
  const id = `formats-title-${++seq}`;
  const back = document.createElement("div");
  back.className = "modal ot-formats";
  const card = document.createElement("div");
  card.className = "modal-card";
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  card.setAttribute("aria-labelledby", id);
  const head = document.createElement("div");
  head.className = "ot-formats-head";
  const h = document.createElement("h2");
  h.className = "modal-title";
  h.id = id;
  h.textContent = tx.title;
  const close = document.createElement("button");
  close.type = "button";
  close.className = "btn icon";
  close.textContent = "×";
  close.title = tx.close;
  close.setAttribute("aria-label", tx.close);
  head.append(h, close);
  const input = document.createElement("input");
  input.type = "search";
  input.className = "ot-formats-search";
  input.placeholder = tx.search;
  input.setAttribute("aria-label", tx.search);
  input.autocomplete = "off";
  input.spellcheck = false;
  const count = document.createElement("p");
  count.className = "ot-formats-count";
  count.setAttribute("aria-live", "polite");
  const list = document.createElement("ul");
  list.className = "ot-formats-list";
  card.append(head, input, count, list);
  back.append(card);

  const draw = (): void => {
    const shown = matchFormatRows(rows, input.value);
    list.textContent = "";
    for (const r of shown) {
      const li = document.createElement("li");
      li.className = `ot-formats-row cap-${r.cap}`;
      const exts = document.createElement("bdi");
      exts.className = "ot-formats-exts";
      exts.dir = "ltr";
      exts.textContent = r.exts.join(" ");
      const meta = document.createElement("span");
      meta.className = "ot-formats-meta";
      meta.textContent = `${tx.cap[r.cap]} · ${tx.opensIn(r.view)}`;
      li.append(exts, meta);
      list.appendChild(li);
    }
    count.textContent = shown.length ? tx.count(shown.length) : tx.none(input.value.trim());
  };
  const finish = (): void => {
    back.remove();
    document.removeEventListener("keydown", onKey, true);
    returnFocus?.focus?.();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      finish();
    } else trapModalTab(card, e);
  };
  input.addEventListener("input", draw);
  close.addEventListener("click", finish);
  back.addEventListener("click", (e) => {
    if (e.target === back) finish();
  });
  document.addEventListener("keydown", onKey, true);
  draw();
  document.body.append(back);
  input.focus();
}
