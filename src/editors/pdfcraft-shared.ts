import { pdfFontFaces, type PdfFontFace, type FieldAction, type AnnotationInfo, type Box, type FieldInfo, type FieldType, type StampInfo, type LinkInfo, type PageObject } from "craftbridge/pdf";
import type { DrawnSignature } from "./ui/dialogs";
import { injectStyle } from "./ui/dom";
import { SCRUBBER_CSS } from "./pdfcraft-scrubber";

// What the PDF editor's modules share: its stylesheet, icons, types and small helpers.
let fontFaces: Promise<PdfFontFace[]> | undefined;

/** The faces the PDF module is built without, fetched once: Japanese, Simplified Chinese and Korean. */
export function pdfFonts(): Promise<PdfFontFace[]> {
  fontFaces ??= Promise.all(
    pdfFontFaces.map(async (f) => {
      const r = await fetch(f.url);
      if (!r.ok) throw new Error(`font ${f.family}: ${r.status}`);
      return { bytes: new Uint8Array(await r.arrayBuffer()), family: f.family, style: f.style, scripts: f.scripts };
    }),
  ).catch(() => {
    fontFaces = undefined;
    return [];
  });
  return fontFaces;
}

export const STYLE_ID = "omnitext-pdfcraft-style";
export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 6;
export const GAP = 12;

export function ensureStyles(): void {
  injectStyle(STYLE_ID, `
    .ot-pc { position:relative; height:100%; display:flex; flex-direction:column; background:var(--canvas); color:var(--text); }
    .ot-pc-bar, .ot-pc-sub, .ot-pc-bottom { flex:0 0 auto; display:flex; align-items:center; gap:6px; padding:6px 8px; overflow-x:auto;
      border-bottom:1px solid var(--border); background:var(--surface); }
    .ot-pc-sub { background:var(--canvas); }
    .ot-pc-bar { flex-wrap:nowrap; overflow:hidden; }
    .ot-pc-bottom { border-bottom:0; border-top:1px solid var(--border); gap:4px; overflow-x:hidden; }
    .ot-pc-bar .btn, .ot-pc-sub .btn, .ot-pc-bottom .btn, .ot-pc-float .btn { flex:0 0 auto; position:relative; }
    .ot-pc .btn.on { background:var(--accent); border-color:var(--accent); color:var(--accent-fg); }
    .ot-pc .btn:disabled { opacity:.45; cursor:default; }
    .ot-pc-bar .sep, .ot-pc-sub .sep { flex:0 0 1px; width:1px; align-self:stretch; background:var(--border); margin:0 2px; }
    .ot-pc-sub[hidden], .ot-pc-sub [hidden], .ot-pc-pill[hidden] { display:none; }
    .ot-pc-bottom input[type=range] { flex:0 1 96px; width:96px; min-width:48px; accent-color:var(--accent); }
    .ot-pc-bottom input[type=number] { flex:0 0 auto; width:48px; min-width:0; font:inherit; padding:4px 6px; color:var(--text);
      background:var(--canvas); border:1px solid var(--border); border-radius:7px; }
    .ot-pc-bottom span { color:var(--muted); font:13px system-ui, sans-serif; }
    .ot-pc-bottom .grow { flex:1 1 auto; }
    @media (max-width:600px) { .ot-pc-bottom input[type=range] { flex-basis:64px; width:64px; } }
    /* Fullscreen reading: only the pages and the way out, in the corner the button came from. */
    .ot-pc.reading .ot-pc-bar, .ot-pc.reading .ot-pc-sub { display:none !important; }
    .ot-pc.fs .ot-pc-bar, .ot-pc.fs .ot-pc-sub, .ot-pc.fs .ot-pc-find, .ot-pc.fs .ot-pc-float, .ot-pc.fs .ot-pc-sel { display:none !important; }
    .ot-pc.fs .ot-pc-bottom { position:absolute; right:12px; bottom:12px; z-index:20; padding:0; border:0; background:transparent; }
    .ot-pc.fs .ot-pc-bottom > :not(.ot-pc-fs) { display:none; }
    .ot-pc.fs .ot-pc-scroll { -webkit-user-select:none; user-select:none; -webkit-touch-callout:none; }
    .ot-pc.fs .ot-pc-fs { display:flex; align-items:center; justify-content:center; padding:0; width:44px; height:44px; opacity:.7; background:var(--surface); }
    .ot-pc.fs .ot-pc-fs svg { width:24px; height:24px; }
    .ot-pc-fs[hidden] { display:none; }
    .ot-pc-float { position:absolute; z-index:8; display:flex; flex-direction:column; white-space:nowrap; gap:4px; padding:4px; background:var(--surface); color:var(--text);
      border:1px solid var(--border); border-radius:10px; box-shadow:0 2px 10px rgba(0,0,0,.35); touch-action:none; }
    .ot-pc-float .btn { padding:6px 8px; }
    .ot-pc-row { display:flex; flex-wrap:wrap; gap:4px; }
    .ot-pc-float { max-width:calc(100vw - 16px); } /* wraps its rows on small phones instead of running off screen */
    .ot-pc-row[hidden] { display:none; }
    .ot-pc-pos { display:flex; gap:12px; justify-content:center; }
    .ot-pc-pos > div { display:grid; grid-template-columns:repeat(3, 36px); grid-auto-rows:36px; gap:2px; }
    .ot-pc-float .ot-pc-pos .btn { padding:0; display:flex; align-items:center; justify-content:center; touch-action:none; }
    .ot-pc-float input[type=color] { position:absolute; inset:0; width:100%; height:100%; opacity:0; cursor:pointer; border:0; padding:0; }
    .ot-pc-stripe { position:absolute; left:8px; right:8px; bottom:4px; height:4px; border-radius:2px; border:1px solid var(--border); }
    .ot-pc-float select { flex:0 0 auto; height:36px; max-width:112px; font:13px system-ui, sans-serif; color:var(--text); background:var(--canvas);
      border:1px solid var(--border); border-radius:7px; padding:0 6px; cursor:pointer; }
    .ot-pc-float select:hover { border-color:var(--accent); }
    .ot-pc-pill { flex:0 0 auto; padding:4px 8px; color:var(--text); font:13px system-ui, sans-serif; white-space:nowrap; cursor:pointer;
      background:var(--canvas); border:1px solid var(--border); border-radius:7px; font-variant-numeric:tabular-nums; }
    .ot-pc-pill:hover { border-color:var(--accent); }
    ${SCRUBBER_CSS}
    .ot-pc-body { flex:1 1 auto; min-height:0; position:relative; display:flex; }
    .ot-pc-scroll { flex:1 1 auto; min-height:0; overflow:auto; position:relative; touch-action:pan-x pan-y; }
    .ot-pc-scroll.tool { touch-action:none; cursor:crosshair; }
    .ot-pc-content { position:relative; transform-origin:0 0; }
    .ot-pc-slot { position:absolute; background:#fff; box-shadow:0 1px 4px rgba(0,0,0,.35); }
    .ot-pc-media { position:absolute; z-index:3; transform:translate(-50%,-50%); width:48px; height:48px; padding:0; border:0; border-radius:50%;
      display:grid; place-items:center; color:var(--accent,#2f6fdd); background:none; cursor:pointer; filter:drop-shadow(0 1px 3px rgba(0,0,0,.45)); }
    .ot-pc-media:hover svg, .ot-pc-media:focus-visible svg { transform:scale(1.12); }
    .ot-pc-slot canvas { display:block; width:100%; height:100%; }
    .ot-pc-sel { position:absolute; z-index:4; box-sizing:border-box; outline:2px solid #2a6df4; touch-action:none; cursor:move; }
    .ot-pc-handle { position:absolute; width:24px; height:24px; margin:-12px 0 0 -12px; box-sizing:border-box; z-index:5;
      background:#fff; border:2px solid #2a6df4; border-radius:50%; touch-action:none; }
    .ot-pc-ov { position:absolute; inset:0; pointer-events:none; z-index:2; }
    .ot-pc-ov > div { position:absolute; box-sizing:border-box; }
    .ot-pc-field { background:rgba(42,109,244,.10); outline:1px solid rgba(42,109,244,.45); }
    .ot-pc-field.radio { border-radius:50%; background:rgba(255,255,255,.92); outline:1.5px solid rgba(42,109,244,.85); }
    .ot-pc-field.radio.on::after { content:""; position:absolute; inset:24%; border-radius:50%; background:#2a6df4; }
    .ot-pc-field.check { background:rgba(255,255,255,.92); outline:1.5px solid rgba(42,109,244,.85); display:flex; align-items:center; justify-content:center; color:#2a6df4; font-weight:700; line-height:1; }
    .ot-pc-field.combo::after { content:"\\25BE"; position:absolute; top:0; right:0; bottom:0; aspect-ratio:1; display:flex; align-items:center; justify-content:center;
      background:rgba(42,109,244,.28); color:#1b4fc4; font-size:inherit; line-height:1; }
    .ot-pc-field.list::after { content:""; position:absolute; top:0; right:0; bottom:0; width:10px; background:rgba(42,109,244,.25); }
    .ot-pc-hit { background:rgba(255,213,0,.45); }
    .ot-pc-hit.cur { background:rgba(255,140,0,.55); outline:2px solid rgba(255,140,0,.9); }
    .ot-pc-tsel { background:rgba(42,109,244,.28); }
    .ot-pc-sel.ann { pointer-events:none; cursor:default; }
    .ot-pc-find { flex:0 0 auto; display:flex; align-items:center; gap:6px; padding:6px 8px; border-bottom:1px solid var(--border); background:var(--canvas); }
    .ot-pc-find[hidden] { display:none; }
    .ot-pc-find input { flex:1 1 auto; min-width:0; font:inherit; padding:5px 8px; color:var(--text); background:var(--surface);
      border:1px solid var(--border); border-radius:7px; }
    .ot-pc-find span { color:var(--muted); font:13px system-ui, sans-serif; white-space:nowrap; }
    .ot-pc-link-entry { display:flex; gap:4px; align-items:center; }
    .ot-pc-link-entry input { width:210px; max-width:60vw; font:inherit; padding:5px 8px; color:var(--text); background:var(--canvas);
      border:1px solid var(--border); border-radius:7px; }
    .ot-pc-menu { position:absolute; z-index:20; display:flex; flex-direction:column; min-width:200px; padding:4px; border-radius:10px;
      background:var(--surface); color:var(--text); border:1px solid var(--border); box-shadow:0 6px 20px rgba(0,0,0,.4); }
    .ot-pc-menu button .keys { margin-inline-start:auto; padding-inline-start:18px; color:var(--muted); font-size:12px; }
    .ot-pc-menu button { display:flex; align-items:center; text-align:left; padding:9px 12px; border:0; border-radius:7px; background:none; color:inherit; font:14px system-ui, sans-serif; cursor:pointer; }
    .ot-pc-menu button:hover, .ot-pc-menu button:focus-visible { background:var(--canvas); }
    .ot-pc-menu .sep { height:1px; margin:4px 2px; background:var(--border); }
    .ot-pc-banner { position:absolute; left:8px; right:8px; top:8px; margin:0 auto; width:fit-content; z-index:15; display:flex; align-items:center; gap:10px; padding:6px 8px 6px 12px; border-radius:999px; background:var(--surface); color:var(--text); border:1px solid var(--border);
      box-shadow:0 2px 10px rgba(0,0,0,.35); font:13px system-ui, sans-serif; }
    .ot-pc-banner .btn { padding:3px 12px; border-radius:999px; }
    .ot-pc-stroke { position:absolute; inset:0; width:100%; height:100%; z-index:5; pointer-events:none; overflow:visible; }
    .ot-pc-rubber { position:absolute; z-index:4; box-sizing:border-box; border:1.5px dashed #2a6df4; background:rgba(42,109,244,.12); pointer-events:none; }
    .ot-pc-edit { position:absolute; z-index:6; box-sizing:border-box; resize:none; margin:0; padding:1px 2px;
      font-family:system-ui, sans-serif; line-height:1.15; color:#000; background:rgba(255,255,230,.97);
      border:1.5px solid #2a6df4; border-radius:2px; }
    .ot-pc-edit-bar { position:absolute; z-index:7; display:flex; gap:6px; }
    .ot-pc-msg { margin:32px auto; max-width:420px; padding:16px; text-align:center; font:14px system-ui, sans-serif; }
    .ot-pc-msg form { display:flex; flex-direction:column; gap:8px; }
    .ot-pc-msg input { font:inherit; padding:6px 8px; border:1px solid var(--border); border-radius:6px;
      background:var(--surface); color:var(--text); min-width:0; flex:1 1 auto; }
    .ot-pc-msg button { font:inherit; padding:6px 12px; border-radius:6px; border:1px solid var(--border);
      background:var(--surface); color:var(--text); cursor:pointer; }
    .ot-pc-err { color:#d33; margin-top:8px; }
  `);
}

// Lucide-style outline icons (24 px grid, 2 px stroke), the same look as the app's own toolbar.
export const ICONS = {
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13"/>',
  select: '<path d="M4.037 4.688a.495.495 0 0 1 .651-.651l16 6.5a.5.5 0 0 1-.063.947l-6.124 1.58a2 2 0 0 0-1.438 1.435l-1.579 6.126a.5.5 0 0 1-.947.063z"/>',
  text: '<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" x2="15" y1="20" y2="20"/><line x1="12" x2="12" y1="4" y2="20"/>',
  image: '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  cover: '<path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/>',
  zoomOut: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/><path d="M8 11h6"/>',
  zoomIn: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/><path d="M8 11h6"/><path d="M11 8v6"/>',
  fullscreen: '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/>',
  fullscreenExit: '<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" x2="21" y1="10" y2="3"/><line x1="3" x2="10" y1="21" y2="14"/>',
  fit: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
  fitWidth: '<path d="m18 8 4 4-4 4"/><path d="M2 12h20"/><path d="m6 8-4 4 4 4"/>',
  pages: '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
  rotateLeft: '<path d="M3 12a9 9 0 1 0 9-9c-2.52 0-4.93 1-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  textColor: '<path d="m6 16 6-12 6 12"/><path d="M8.5 12h7"/>',
  comment: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  form: '<path d="M5 4h1a3 3 0 0 1 3 3 3 3 0 0 1 3-3h1"/><path d="M13 20h-1a3 3 0 0 1-3-3 3 3 0 0 1-3 3H5"/><path d="M5 16H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h1"/><path d="M13 8h7a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-7"/><path d="M9 7v10"/>',
  signPen: '<path d="M12 20h9"/><path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  layers: '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
  badge: '<path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z"/><path d="m9 12 2 2 4-4"/>',
  droplet: '<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"/>',
  panelTop: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/>',
  bucket: '<path d="m19 11-8-8-8.6 8.6a2 2 0 0 0 0 2.8l5.2 5.2c.8.8 2 .8 2.8 0L19 11Z"/><path d="m5 2 5 5"/><path d="M2 13h15"/><path d="M22 20a2 2 0 1 1-4 0c0-1.6 1.7-2.4 2-4 .3 1.6 2 2.4 2 4Z"/>',
  bookmark: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
  clip: '<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
  keyboard: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"/>',
  redact: '<rect x="3" y="9" width="18" height="6" rx="1" fill="currentColor"/><path d="M3 4h18"/><path d="M3 20h13"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  sliders: '<line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/>',
  more: '<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  rotate: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  up: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
  down: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  blank: '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><path d="M14 2v6h6"/><path d="M12 18v-6"/><path d="M9 15h6"/>',
  delete: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/>',
  edit: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
  bold: '<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/>',
  italic: '<line x1="19" x2="10" y1="4" y2="4"/><line x1="14" x2="5" y1="20" y2="20"/><line x1="15" x2="9" y1="4" y2="20"/>',
  smaller: '<path d="M3.5 13h6"/><path d="m2 16 4.5-9 4.5 9"/><path d="M18 7v9"/><path d="m14 12 4 4 4-4"/>',
  larger: '<path d="M3.5 13h6"/><path d="m2 16 4.5-9 4.5 9"/><path d="M18 16V7"/><path d="m14 11 4-4 4 4"/>',
  color:
    '<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>',
  alignLeft: '<path d="M21 6H3"/><path d="M15 12H3"/><path d="M17 18H3"/>',
  alignCenter: '<path d="M21 6H3"/><path d="M17 12H7"/><path d="M19 18H5"/>',
  alignJustify: '<path d="M21 6H3"/><path d="M21 12H3"/><path d="M21 18H3"/>',
  alignRight: '<path d="M21 6H3"/><path d="M21 12H9"/><path d="M21 18H7"/>',
  textSelect:
    '<path d="M5 3a2 2 0 0 0-2 2"/><path d="M19 3a2 2 0 0 1 2 2"/><path d="M21 19a2 2 0 0 1-2 2"/><path d="M5 21a2 2 0 0 1-2-2"/><path d="M9 3h1"/><path d="M9 21h1"/><path d="M14 3h1"/><path d="M14 21h1"/><path d="M3 9v1"/><path d="M21 9v1"/><path d="M3 14v1"/><path d="M21 14v1"/><line x1="7" x2="15" y1="8" y2="8"/><line x1="7" x2="17" y1="12" y2="12"/><line x1="7" x2="13" y1="16" y2="16"/>',
  highlight: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
  underline: '<path d="M6 4v6a6 6 0 0 0 12 0V4"/><line x1="4" x2="20" y1="20" y2="20"/>',
  strike: '<path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><line x1="4" x2="20" y1="12" y2="12"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  chevUp: '<path d="m18 15-6-6-6 6"/>',
  chevDown: '<path d="m6 9 6 6 6-6"/>',
  family: '<path d="m3 15 4-8 4 8"/><path d="M4 13h6"/><circle cx="18" cy="12" r="3"/><path d="M21 9v6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  move: '<path d="M12 2v20"/><path d="m15 19-3 3-3-3"/><path d="m19 9 3 3-3 3"/><path d="M2 12h20"/><path d="m5 9-3 3 3 3"/><path d="m9 5 3-3 3 3"/>',
  chevLeft: '<path d="m15 18-6-6 6-6"/>',
  chevRight: '<path d="m9 18 6-6-6-6"/>',
} as const;

/** The page drawn as a frame with a block where "place" puts the object: column and row 0..2. */
export function placeIcon(col: number, row: number): string {
  return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><rect x="${6 + col * 4.5}" y="${6 + row * 4.5}" width="3" height="3" fill="currentColor" stroke-width="1.5"/></svg>`;
}

/** Room kept between a placed object and the page edge, in points (half an inch), less on small pages. */
export const PLACE_MARGIN = 36;
export const PLACES = ["TopLeft", "Top", "TopRight", "Left", "Center", "Right", "BottomLeft", "Bottom", "BottomRight"] as const;

export type IconName = keyof typeof ICONS;

export function icon(name: IconName): string {
  return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}

export const hex = (c: [number, number, number]): string => "#" + c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("");
export const rgb = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
/** What a click can do, as the properties dialog lists it: the choice id and the string key of its name. */
export const ACTION_CHOICES: [string, string][] = [
  ["none", "actNone"], ["javascript", "actJs"], ["uri", "actUri"], ["reset", "actReset"], ["show", "actShow"], ["hide", "actHide"], ["goto", "actPage"],
  ["Print", "actPrint"], ["NextPage", "actNext"], ["PrevPage", "actPrev"], ["FirstPage", "actFirst"], ["LastPage", "actLast"], ["submit", "actSubmit"], ["keep", "actKeep"],
];
export const MENU_ITEMS = ["Print", "NextPage", "PrevPage", "FirstPage", "LastPage"];

export function actionChoice(a: FieldAction): string {
  if (a.kind === "named") return MENU_ITEMS.includes(a.name) ? a.name : "keep";
  if (a.kind === "showhide") return a.hide ? "hide" : "show";
  if (a.kind === "other") return "keep";
  return a.kind;
}

export function actionDetails(a: FieldAction): string {
  if (a.kind === "javascript") return a.script;
  if (a.kind === "uri" || a.kind === "submit") return a.url;
  if (a.kind === "reset" || a.kind === "showhide") return a.fields.join(", ");
  if (a.kind === "goto") return String(a.page + 1);
  return "";
}

export function actionFrom(choice: string, details: string): FieldAction | null {
  const names = details.split(",").map((x) => x.trim()).filter(Boolean);
  if (choice === "javascript") return { kind: "javascript", script: details };
  if (choice === "uri") return { kind: "uri", url: details.trim() };
  if (choice === "submit") return { kind: "submit", url: details.trim() };
  if (choice === "reset") return { kind: "reset", fields: names };
  if (choice === "show" || choice === "hide") return { kind: "showhide", fields: names, hide: choice === "hide" };
  if (choice === "goto") return { kind: "goto", page: Math.max(0, (parseInt(details, 10) || 1) - 1) };
  if (MENU_ITEMS.includes(choice)) return { kind: "named", name: choice };
  return null;
}

export const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export type Tool = "select" | "text" | "cover" | "textsel" | "place";

/** What the next gesture on a page puts there. */
export interface Placing {
  kind: "note" | "rect" | "oval" | "line" | "arrow" | "ink" | "textbox" | "typewriter" | "mark" | "stamp" | "picture" | "drawn" | "typed" | "field" | "signbox" | "redact";
  /** Which top bar button it belongs to, so that one shows as on. */
  group: "comment" | "form" | "sign" | "redact";
  stamp?: StampInfo;
  mark?: "check" | "cross";
  field?: FieldType;
  picture?: { name: string; bytes: Uint8Array; ratio: number; stamp: boolean };
  drawn?: DrawnSignature;
  text?: string;
  /** Kept after one use (the pen), instead of going back to Select. */
  sticky?: boolean;
  /** For "signbox": the signing to do once the box is drawn. */
  sign?: { p12: Uint8Array; password: string; reason: string; location: string; certify: boolean };
}

export const EDIT_BUTTONS = ["text", "image", "cover", "textsel", "pages", "comment", "form", "sign", "redact", "protect", "watermark", "headerFooter", "background", "bookmarks", "attachments"];

export interface Slot {
  box: HTMLElement;
  canvas: HTMLCanvasElement | null;
  /** Zoom and edit generation the canvas was drawn at, whether dark; `tile` is the part of the page it covers (CSS px), when only a part was drawn. */
  drawn: { zoom: number; gen: number; dark?: boolean; tile?: Box } | null;
}

export interface Selection {
  page: number;
  obj: PageObject;
  /** Set when the selection is a mark or comment, which can only be deleted. */
  ann?: AnnotationInfo;
  /** Set when the selection is a form field: it can be moved, resized, changed or deleted. */
  field?: FieldInfo;
}

export interface Extras {
  annotations: AnnotationInfo[];
  links: LinkInfo[];
  fields: FieldInfo[];
}

export interface TextSel {
  page: number;
  text: string;
  rects: Box[];
}

export const SIZES = [6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72];

/** The box around a list of boxes. */
export const bounds = (rects: Box[]): Box => [Math.min(...rects.map((r) => r[0])), Math.min(...rects.map((r) => r[1])), Math.max(...rects.map((r) => r[2])), Math.max(...rects.map((r) => r[3]))];

/** Ligature code points (fi, fl...) back to plain letters: the engine's fallback face has no glyph for them. */
export const plainLetters = (s: string): string => s.replace(/[\uFB00-\uFB06]/g, (c) => c.normalize("NFKC"));
