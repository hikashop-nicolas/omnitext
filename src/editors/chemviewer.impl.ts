import type { EditorInstance, EditorModule, EditorMountContext } from "../core/types";
import { chemKind, drawChem, type ChemEntry } from "../formats/chem-draw";
import { injectStyle } from "./ui/dom";
import { t } from "../i18n";

// Read-only structure viewer: a molfile or a reaction as one large drawing, an SDF or a SMILES
// list as cards with each record's formula, molar mass and data fields, a page at a time.

const STYLE_ID = "omnitext-chem-style";
const PAGE = 60;

function ensureStyles(): void {
  injectStyle(STYLE_ID, `
    .ot-chem { height:100%; overflow:auto; background:var(--canvas); color:var(--text); font:13px/1.45 system-ui, sans-serif; }
    .ot-chem-head { position:sticky; top:0; z-index:1; padding:8px 14px; border-bottom:1px solid var(--border);
      background:var(--chrome); color:var(--muted); font-size:12px; }
    .ot-chem-grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(260px, 1fr)); gap:14px; padding:14px; }
    .ot-chem-grid.is-single { grid-template-columns:minmax(0, 760px); justify-content:center; }
    .ot-chem-card { display:flex; flex-direction:column; gap:6px; min-width:0; }
    .ot-chem-art { display:flex; align-items:center; justify-content:center; flex-wrap:wrap; gap:4px; padding:8px;
      border:1px solid var(--border); border-radius:8px; background:#fff; color:#111; min-height:120px; }
    .ot-chem-art svg { max-width:100%; height:auto; }
    .ot-chem-grid:not(.is-single) .ot-chem-art { height:180px; }
    .ot-chem-grid:not(.is-single) .ot-chem-art svg { max-height:100%; width:auto; }
    .ot-chem-art .ot-chem-op { font:22px system-ui, sans-serif; color:#444; padding:0 6px; }
    .ot-chem-title { font-weight:600; overflow-wrap:anywhere; }
    .ot-chem-facts { color:var(--muted); font-variant-numeric:tabular-nums; }
    .ot-chem-fields { display:grid; grid-template-columns:auto 1fr; gap:2px 10px; margin:0; font-size:12px; }
    .ot-chem-fields dt { color:var(--muted); }
    .ot-chem-fields dd { margin:0; overflow-wrap:anywhere; white-space:pre-wrap; }
    .ot-chem-error { color:var(--danger, #b00); white-space:pre-wrap; font-size:12px; }
    .ot-chem-more { margin:0 14px 18px; padding:6px 14px; border:1px solid var(--border); border-radius:6px;
      background:var(--chrome); color:var(--text); font:inherit; cursor:pointer; }
    .ot-chem-more:focus-visible { outline:2px solid var(--accent, #2563eb); outline-offset:2px; }
    .ot-chem-msg { padding:24px; color:var(--muted); text-align:center; white-space:pre-wrap; }
  `);
}

// C9H8O4 with its counts as subscripts
function formula(f: string): DocumentFragment {
  const out = document.createDocumentFragment();
  for (const m of f.matchAll(/(\d+)|(\D+)/g)) {
    if (m[1]) { const s = document.createElement("sub"); s.textContent = m[1]; out.append(s); }
    else out.append(m[2]);
  }
  return out;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function card(entry: ChemEntry): HTMLElement {
  const c = el("div", "ot-chem-card");
  const art = el("div", "ot-chem-art");
  entry.svgs.forEach((svg, i) => {
    if (i > 0) art.append(el("span", "ot-chem-op", i === entry.reactants ? "→" : "+"));
    // OpenChemLib's own SVG, made from the file's atoms and bonds
    const holder = document.createElement("span");
    holder.innerHTML = svg;
    art.append(holder);
  });
  if (entry.svgs.length) c.append(art);
  if (entry.title) c.append(el("div", "ot-chem-title", entry.title));
  if (entry.formula) {
    const f = el("div", "ot-chem-facts");
    f.append(formula(entry.formula));
    if (entry.weight) f.append(` · ${entry.weight.toFixed(2)} g/mol`);
    c.append(f);
  }
  if (entry.error) c.append(el("div", "ot-chem-error", t("viewers.chem.entryFailed", { message: entry.error })));
  if (entry.fields.length) {
    const dl = el("dl", "ot-chem-fields");
    for (const [k, v] of entry.fields) dl.append(el("dt", "", k), el("dd", "", v));
    c.append(dl);
  }
  return c;
}

class ChemInstance implements EditorInstance {
  private root: HTMLElement | null = null;
  private alive = true;
  private text = "";

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    ensureStyles();
    this.text = ctx.text;
    const root = el("div", "ot-chem");
    root.append(el("div", "ot-chem-msg", t("viewers.loading")));
    container.append(root);
    this.root = root;
    void this.render(root, ctx.text, ctx.filename ?? "");
  }

  private async render(root: HTMLElement, text: string, filename: string): Promise<void> {
    const kind = chemKind(text, filename);
    try {
      const single = kind === "mol" || kind === "rxn";
      const size = single ? { width: 720, height: 480, bond: kind === "rxn" ? 30 : 44 } : { width: 300, height: 220, bond: 26 };
      const first = await drawChem(text, kind, { limit: single ? 1 : PAGE, ...size });
      if (!this.alive) return;
      root.textContent = "";
      if (!first.total) {
        root.append(el("div", "ot-chem-msg", t("viewers.chem.empty")));
        return;
      }
      if (!single) root.append(el("div", "ot-chem-head", t("viewers.chem.count", { count: first.total, n: first.total })));
      const grid = el("div", `ot-chem-grid${single || first.total === 1 ? " is-single" : ""}`);
      grid.append(...first.entries.map(card));
      root.append(grid);
      let shown = first.entries.length;
      if (shown < first.total) {
        const more = el("button", "ot-chem-more", t("viewers.chem.more"));
        more.type = "button";
        more.addEventListener("click", async () => {
          more.disabled = true;
          const next = await drawChem(text, kind, { start: shown, limit: PAGE, ...size });
          if (!this.alive) return;
          grid.append(...next.entries.map(card));
          shown += next.entries.length;
          more.disabled = false;
          if (shown >= first.total) more.remove();
        });
        root.append(more);
      }
    } catch (e) {
      if (!this.alive) return;
      root.textContent = "";
      root.append(el("div", "ot-chem-msg", t("viewers.chem.failed", { message: (e as Error)?.message ?? String(e) })));
    }
  }

  // the source as it is: this view never changes it
  getText(): string {
    return this.text;
  }
  selection(): unknown {
    return null;
  }
  focus(): void {}
  dispose(): void {
    this.alive = false;
    this.root?.remove();
    this.root = null;
  }
}

export const chemViewer: EditorModule = {
  create: () => new ChemInstance(),
};
