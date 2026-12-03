import { injectStyle } from "../ui/dom";

/** The list-and-form look shared by the contacts, calendar and password editors. */
export function ensureStyles(): void {
  injectStyle("omnitext-pim-style", `
    .ot-pim { height:100%; display:flex; background:var(--canvas); color:var(--text); font:14px/1.45 system-ui, sans-serif;
      container-type:inline-size; position:relative; }
    .ot-pim-side { flex:0 0 280px; min-width:0; display:flex; flex-direction:column; border-right:1px solid var(--border); background:var(--chrome); }
    .ot-pim-tools { display:flex; flex-wrap:wrap; gap:6px; padding:10px; }
    .ot-pim-tools input { flex:1 1 100%; }
    .ot-pim-form label > :is(input:not([type=checkbox]), select) { width:100%; }
    .ot-pim input:not([type=checkbox]):not([type=file]), .ot-pim select, .ot-pim textarea { box-sizing:border-box; min-width:0; min-height:36px;
      padding:6px 9px; border:1px solid color-mix(in srgb, var(--text) 24%, transparent); border-radius:7px; background:var(--canvas); color:var(--text); font:inherit; }
    .ot-pim textarea { min-height:92px; resize:vertical; width:100%; }
    .ot-pim :is(input, select, textarea, button):focus-visible { outline:2px solid var(--accent); outline-offset:1px; }
    .ot-pim button { min-height:36px; padding:5px 11px; border:1px solid var(--border); border-radius:7px; background:var(--surface); color:var(--text); font:inherit; cursor:pointer; }
    .ot-pim button:hover { background:var(--surface-hover); }
    .ot-pim button:disabled { opacity:.45; cursor:default; }
    .ot-pim button.danger { color:#d13438; }
    .ot-pim-list { flex:1; overflow:auto; padding:0 6px 10px; }
    .ot-pim button.ot-pim-item { display:block; width:100%; text-align:left; border:0; background:transparent; padding:8px 10px; }
    .ot-pim button.ot-pim-item:hover { background:var(--surface-hover); }
    .ot-pim button.ot-pim-item[aria-current=true] { background:var(--surface); box-shadow:inset 3px 0 var(--accent); }
    .ot-pim-item b, .ot-pim-item small { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:500; }
    .ot-pim-item small { color:var(--muted); font-weight:400; }
    .ot-pim-main { flex:1; min-width:0; overflow:auto; }
    .ot-pim-form { max-width:680px; margin:0 auto; padding:18px 20px 60px; display:flex; flex-direction:column; gap:14px; }
    .ot-pim-form label, .ot-pim-field { display:flex; flex-direction:column; gap:4px; min-width:0; }
    .ot-pim-form label > span, .ot-pim-field > span { font-size:12px; color:var(--muted); }
    .ot-pim-form label.check { flex-direction:row; align-items:center; gap:8px; min-height:36px; }
    .ot-pim-form label.check > span { font-size:14px; color:var(--text); }
    .ot-pim-grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:10px; }
    .ot-pim-rest { display:flex; flex-direction:column; gap:14px; }
    .ot-pim-row { display:flex; gap:6px; align-items:flex-start; }
    .ot-pim-row > .grow { flex:1; min-width:0; }
    .ot-pim-row select { flex:0 0 112px; }
    .ot-pim-days { display:flex; flex-wrap:wrap; gap:6px; }
    .ot-pim-days button[aria-pressed=true] { background:var(--accent); color:var(--accent-fg); border-color:var(--accent); }
    .ot-pim-note { margin:0; color:var(--muted); font-size:13px; white-space:pre-wrap; overflow-wrap:anywhere; }
    .ot-pim-note.warn { color:var(--amber); }
    .ot-pim-photo { display:flex; gap:12px; align-items:center; flex-wrap:wrap; }
    .ot-pim-photo img, .ot-pim-photo i { width:72px; height:72px; border-radius:50%; object-fit:cover; background:var(--surface); display:grid; place-items:center; font:600 24px system-ui; color:var(--muted); }
    .ot-pim-bar { display:flex; flex-wrap:wrap; gap:6px; }
    .ot-pim-bar .danger { margin-left:auto; }
    .ot-pim-menu { position:absolute; z-index:20; min-width:200px; padding:5px; display:flex; flex-direction:column; border:1px solid var(--border);
      border-radius:9px; background:var(--chrome); box-shadow:0 6px 24px rgba(0,0,0,.22); }
    .ot-pim .ot-pim-menu button { border:0; background:transparent; text-align:left; }
    .ot-pim .ot-pim-menu button:hover { background:var(--surface-hover); }
    .ot-pim-back { display:none; }
    .ot-pim-msg { margin:auto; padding:24px; color:var(--muted); text-align:center; }
    .ot-pim-print section { break-inside:avoid; margin:0 0 16px; }
    .ot-pim-print p { margin:2px 0; white-space:pre-wrap; }
    @container (max-width: 640px) {
      .ot-pim-side { flex:1 1 100%; border:0; }
      .ot-pim-main { display:none; }
      .ot-pim-split.open .ot-pim-side { display:none; }
      .ot-pim-split.open .ot-pim-main { display:block; }
      .ot-pim-back { display:inline-block; }
      .ot-pim :is(input, select, textarea) { font-size:16px !important; }
    }
    .ot-pim-split { display:flex; width:100%; height:100%; }
  `);
}
