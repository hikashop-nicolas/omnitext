import { injectStyle } from "./ui/dom";

// What the deck editor's modules share: its stylesheet, types and small helpers.
export const STYLE_ID = "omnitext-pptxcraft-style";
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;
export const THUMB_W = 152;

export function ensureStyles(): void {
  injectStyle(STYLE_ID, `
    .ot-px { height:100%; display:flex; flex-direction:column; background:var(--canvas); color:var(--text); position:relative; outline:none;
      --fontshelf-bg:var(--surface); --fontshelf-fg:var(--text); --fontshelf-border:var(--border); --fontshelf-accent:var(--accent); --fontshelf-accent-fg:var(--accent-fg);
      --fontshelf-hover:var(--surface-hover); --fontshelf-hover-strong:var(--border); --fontshelf-input-bg:var(--canvas); }
    .ot-px-bar, .ot-px-bottom { flex:0 0 auto; display:flex; align-items:center; gap:6px; padding:6px 8px; overflow:hidden;
      border-bottom:1px solid var(--border); background:var(--surface); scrollbar-width:none; }
    .ot-px-bottom { border-bottom:0; border-top:1px solid var(--border); }
    .ot-px-morepanel { position:absolute; z-index:20; display:flex; flex-wrap:wrap; gap:4px; max-width:min(300px, 92vw); padding:4px; background:var(--surface);
      color:var(--text); border:1px solid var(--border); border-radius:10px; box-shadow:0 2px 10px rgba(0,0,0,.35); }
    .ot-px-morepanel .sep { display:none; }
    .ot-px-morepanel .btn { padding:6px 8px; }
    .ot-px-bar .btn, .ot-px-bottom .btn, .ot-px-float .btn, .ot-px-slidebar .btn { flex:0 0 auto; position:relative; }
    .ot-px .btn.on { background:var(--accent); border-color:var(--accent); color:var(--accent-fg); }
    .ot-px .btn:disabled { opacity:.45; cursor:default; }
    .ot-px .sep { flex:0 0 1px; width:1px; align-self:stretch; background:var(--border); margin:0 2px; }
    .ot-px [hidden] { display:none !important; }
    .ot-px-body { flex:1 1 auto; min-height:0; display:flex; position:relative; }
    .ot-px-side { flex:0 0 ${THUMB_W + 28}px; overflow-y:auto; padding:10px 8px; border-right:1px solid var(--border); background:var(--surface);
      display:flex; flex-direction:column; gap:10px; }
    @media (max-width:720px) { .ot-px-side { position:absolute; z-index:9; top:0; bottom:0; left:0; box-shadow:4px 0 16px rgba(0,0,0,.35); } .ot-px-side.closed { display:none; } }
    @media (min-width:721px) { .ot-px-side.closed { display:none; } }
    .ot-px-thumb { position:relative; display:flex; gap:6px; align-items:flex-start; cursor:pointer; }
    .ot-px-thumb > span { flex:0 0 16px; font:12px system-ui, sans-serif; color:var(--muted); text-align:right; padding-top:2px; }
    .ot-px-thumb .frame { border:2px solid transparent; border-radius:4px; line-height:0; background:#fff; overflow:hidden; }
    .ot-px-thumb.on .frame { border-color:var(--accent); }
    .ot-px-thumb canvas { width:${THUMB_W}px; display:block; }
    .ot-px-thumb.drop { outline:2px dashed var(--accent); }
    .ot-px-addslide { flex:0 0 auto; align-self:stretch; margin-left:22px; height:44px; box-sizing:border-box; display:flex; align-items:center; justify-content:center;
      border:2px dashed var(--border); border-radius:6px; background:none; color:var(--muted); cursor:pointer; }
    .ot-px-addslide:hover, .ot-px-addslide:focus-visible { border-color:var(--accent); color:var(--accent); outline:none; }
    .ot-px-addslide svg { width:22px; height:22px; }
    .ot-px-ins { position:absolute; left:22px; right:0; top:-12px; height:14px; padding:0; border:0; background:none; cursor:pointer; opacity:0; z-index:1; }
    .ot-px-ins::before { content:""; position:absolute; left:0; right:0; top:6px; height:2px; border-radius:1px; background:var(--accent); }
    .ot-px-ins svg { position:relative; width:16px; height:16px; margin:-1px auto 0; display:block; padding:1px; border-radius:50%; background:var(--accent); color:var(--accent-fg, #fff); }
    .ot-px-ins:hover { opacity:1; }
    .ot-px-thumb.sec-start .ot-px-ins { display:none; }
    @media (hover:none) { .ot-px-ins { display:none; } }
    .ot-px-main { flex:1 1 auto; min-width:0; display:flex; flex-direction:column; }
    .ot-px-stage { flex:1 1 auto; min-height:0; overflow:auto; display:flex; padding:16px; touch-action:pan-x pan-y; }
    .ot-px-slide { position:relative; margin:auto; flex:0 0 auto; background:#fff; box-shadow:0 1px 6px rgba(0,0,0,.4); user-select:none; }
    .ot-px-slide canvas { position:absolute; inset:0; width:100%; height:100%; display:block; }
    .ot-px-ov { position:absolute; inset:0; width:100%; height:100%; overflow:visible; touch-action:none; }
    .ot-px-caret { animation:ot-px-blink 1.1s steps(1) infinite; }
    @keyframes ot-px-blink { 50% { opacity:0; } }
    @media (prefers-reduced-motion:reduce) { .ot-px-caret { animation:none; } }
    .ot-px-insp { flex:0 0 288px; overflow-y:auto; border-left:1px solid var(--border); background:var(--surface); padding:6px 10px 40px; font:13px system-ui, sans-serif; }
    @media (max-width:720px) { .ot-px-insp { position:absolute; z-index:9; top:0; bottom:0; right:0; width:min(320px, 92vw); box-shadow:-4px 0 16px rgba(0,0,0,.35); } }
    .ot-px-sec { border-bottom:1px solid var(--border); padding:4px 0 8px; }
    .ot-px-sec > summary { cursor:pointer; padding:6px 0; font-weight:600; list-style-position:inside; }
    .ot-px-field { display:flex; align-items:center; gap:8px; margin:5px 0; }
    .ot-px-field > label { flex:0 0 84px; color:var(--muted); font-size:12px; }
    .ot-px-ctl { flex:1 1 auto; display:flex; flex-wrap:wrap; gap:4px; align-items:center; min-width:0; }
    .ot-px-ctl input[type=number] { width:72px; min-width:0; font:inherit; padding:4px 6px; color:var(--text); background:var(--canvas); border:1px solid var(--border); border-radius:6px; }
    .ot-px-ctl input[type=text] { flex:1 1 100px; min-width:0; font:inherit; padding:4px 6px; color:var(--text); background:var(--canvas); border:1px solid var(--border); border-radius:6px; }
    .ot-px-ctl select { flex:1 1 90px; min-width:0; font:inherit; padding:4px 6px; color:var(--text); background:var(--canvas); border:1px solid var(--border); border-radius:6px; }
    .ot-px-check { display:flex; align-items:center; gap:5px; }
    .ot-px-sbtn { padding:4px 8px; min-width:30px; font:inherit; }
    .ot-px-sw { width:30px; height:26px; padding:0; border:1px solid var(--border); }
    .ot-px-anim { display:flex; flex-wrap:wrap; gap:4px; align-items:center; margin:4px 0; }
    .ot-px-anim > span { flex:1 1 100%; }
    .ot-px-hint { color:var(--muted); margin:4px 0; }
    .ot-px-banner { flex:0 0 auto; display:flex; align-items:center; gap:10px; padding:6px 10px; background:var(--accent); color:var(--accent-fg); font:600 13px system-ui, sans-serif; }
    .ot-px-banner .btn { padding:4px 10px; }
    .ot-px-mh { font:600 12px system-ui, sans-serif; color:var(--muted); padding:4px 2px 0; }
    .ot-px-thumb.picked .frame { border-color:var(--accent); }
    .ot-px-thumb.hidden .frame { opacity:.4; }
    .ot-px-sechead { display:flex; align-items:center; gap:6px; margin:8px 0 -4px; font:600 12px system-ui, sans-serif; color:var(--muted); }
    .ot-px-sechead span { flex:1 1 auto; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .ot-px-sechead button { padding:0 6px; border:0; background:none; color:inherit; cursor:pointer; font-size:16px; }
    .ot-px-notes { flex:0 0 auto; border-top:1px solid var(--border); background:var(--surface); display:flex; }
    .ot-px-notes textarea { flex:1; height:84px; resize:vertical; margin:6px; padding:6px 8px; font:13px system-ui, sans-serif; color:var(--text);
      background:var(--canvas); border:1px solid var(--border); border-radius:7px; }
    .ot-px-bottom .grow { flex:1 1 auto; }
    .ot-px-bottom input[type=range] { flex:0 1 96px; width:96px; min-width:48px; accent-color:var(--accent); }
    .ot-px-bottom input[type=number] { flex:0 0 auto; width:56px; min-width:0; font:inherit; padding:4px 6px; color:var(--text);
      background:var(--canvas); border:1px solid var(--border); border-radius:6px; }
    @media (max-width:480px) { .ot-px-pct { display:none; } .ot-px-bottom input[type=number] { width:48px; } }
    @media (max-width:600px) { .ot-px-bottom input[type=range] { flex-basis:64px; width:64px; } }
    /* Phones: the zoom box and Fit stay, the slider goes; tiny phones get a "3/25" counter. */
    @media (max-width:480px) { .ot-px-bottom input[type=range] { display:none; } }
    @media (max-width:360px) { .ot-px-bottom { gap:4px; } .ot-px-count { font-size:0 !important; }
      .ot-px-count::after { content:attr(data-short); font-size:13px; } }
    .ot-px-float { position:absolute; z-index:8; display:flex; white-space:nowrap; gap:4px; padding:4px; background:var(--surface);
      color:var(--text); border:1px solid var(--border); border-radius:10px; box-shadow:0 2px 10px rgba(0,0,0,.35); touch-action:none; }
    .ot-px-float .btn { padding:6px 8px; }
    .ot-px-row { display:flex; gap:4px; min-width:0; overflow:hidden; }
    .ot-px-float > .ot-px-row > .ot-px-row { display:contents; }
    .ot-px-row[hidden] { display:none; }
    .ot-px-slidebar { position:sticky; top:-10px; z-index:2; display:flex; flex-wrap:wrap; gap:4px; padding:2px 0 6px; background:var(--surface); }
    .ot-px-slidebar .btn { padding:6px 8px; }
    .ot-px-bottom span { color:var(--muted); font:13px system-ui, sans-serif; white-space:nowrap; }
    .ot-px-input { position:absolute; left:-9999px; top:0; width:1px; height:1px; opacity:0; resize:none; border:0; padding:0; }
    .ot-px-menu { position:absolute; z-index:20; display:flex; flex-direction:column; min-width:170px; padding:4px; border-radius:10px;
      background:var(--surface); color:var(--text); border:1px solid var(--border); box-shadow:0 6px 20px rgba(0,0,0,.4); }
    .ot-px-menu button { display:flex; align-items:center; text-align:left; padding:9px 12px; border:0; border-radius:7px; background:none; color:inherit;
      font:14px system-ui, sans-serif; cursor:pointer; }
    .ot-px-menu button:hover, .ot-px-menu button:focus-visible, .ot-px-menu button.on { background:var(--canvas); }
    .ot-px-menu button[aria-checked="true"]::after { content:"\\2713"; float:right; margin-left:16px; color:var(--accent); }
    .ot-px-menu { max-height:min(70vh, 640px); overflow-y:auto; }
    .ot-px-swatches { display:grid; grid-template-columns:repeat(6, 28px); gap:6px; padding:6px; }
    .ot-px-swatch { width:28px; height:28px; border-radius:6px; border:1px solid var(--border); padding:0; cursor:pointer; }
    .ot-px-custom { position:relative; padding:8px 12px; font:14px system-ui, sans-serif; cursor:pointer; }
    .ot-px-custom input { position:absolute; inset:0; width:100%; height:100%; opacity:0; cursor:pointer; border:0; padding:0; }
    .ot-px-stripe { position:absolute; left:8px; right:8px; bottom:4px; height:4px; border-radius:2px; border:1px solid var(--border); }
    .ot-px-show { position:fixed; inset:0; z-index:60; background:#000; display:flex; align-items:center; justify-content:center; cursor:none; }
    .ot-px-show canvas { max-width:100%; max-height:100%; }
    .ot-px-show .ot-px-close { position:absolute; top:max(10px, env(safe-area-inset-top)); right:10px; z-index:2; width:44px; height:44px; border-radius:50%; border:0; background:rgba(0,0,0,.55); color:#fff; font-size:22px; line-height:44px; cursor:pointer; opacity:.7; }
    .ot-px-show .ot-px-close:hover, .ot-px-show .ot-px-close:focus-visible { opacity:1; }
    .ot-pv { position:fixed; inset:0; z-index:60; background:var(--canvas); color:var(--text); display:grid; grid-template-columns:3fr 2fr; grid-template-rows:1fr auto;
      gap:12px; padding:12px; font:14px system-ui, sans-serif; }
    @media (max-width:800px) { .ot-pv { grid-template-columns:1fr; grid-template-rows:auto 1fr auto; } }
    .ot-pv-main { display:flex; align-items:center; justify-content:center; min-height:0; background:#000; border-radius:8px; overflow:hidden; }
    .ot-pv-main canvas, .ot-pv-next canvas { max-width:100%; max-height:100%; }
    .ot-pv-side { display:flex; flex-direction:column; gap:12px; min-height:0; }
    .ot-pv-next { flex:0 0 34%; display:flex; align-items:center; justify-content:center; min-height:0; background:#000; border-radius:8px; overflow:hidden; }
    .ot-pv-notes { flex:1 1 auto; overflow:auto; white-space:pre-wrap; padding:10px 12px; background:var(--surface); border:1px solid var(--border); border-radius:8px;
      font-size:20px; line-height:1.4; }
    .ot-pv-notes.none { color:var(--muted); font-size:14px; }
    .ot-pv-bar { grid-column:1 / -1; display:flex; align-items:center; gap:8px; }
    .ot-pv-bar .grow { flex:1 1 auto; }
    .ot-pv-clock { font:600 20px ui-monospace, monospace; font-variant-numeric:tabular-nums; }
    .ot-pv-label { color:var(--muted); font-size:12px; margin-bottom:4px; }
    .ot-px-msg { margin:32px auto; max-width:420px; padding:16px; text-align:center; font:14px system-ui, sans-serif; }
  `);
}

export function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** A hex colour (#rrggbb) from the slide's pixels under a CSS colour name or value, for the colour stripes. */
export const SHAPE_PRESETS: [string, string][] = [
  ["rect", "shapeRect"],
  ["roundRect", "shapeRound"],
  ["ellipse", "shapeEllipse"],
  ["triangle", "shapeTriangle"],
  ["diamond", "shapeDiamond"],
  ["rightArrow", "shapeArrow"],
  ["star5", "shapeStar"],
];

export const LAYOUTS: [string, string][] = [
  ["titleAndContent", "layoutContent"],
  ["title", "layoutTitle"],
  ["sectionHeader", "layoutSection"],
  ["twoContent", "layoutTwo"],
  ["titleOnly", "layoutTitleOnly"],
  ["blank", "layoutBlank"],
];

export type Tool = "select" | "textBox" | { shape: string };

export interface MediaShape {
  id: number;
  box: number[];
  video: boolean;
  autoplay: boolean;
  loop: boolean;
  file?: { name?: string; contentType?: string; bytes?: number };
}

/** What the format a document saves to can keep (the engine's file.formatCaps); a null list is no limit. */
export interface FormatCaps {
  format: string;
  transitions: { id: string; options: string[] }[] | null;
  animations: string[] | null;
  presets: string[] | null;
  commands: string[];
}

/** Whether the save format keeps what command `id` makes. */
export function keeps(caps: FormatCaps | null, id: string): boolean {
  return !caps?.commands.includes(id);
}

/** `list` narrowed to the transitions (and their options) the save format keeps. */
export function keptTransitions<T extends { id: string; options?: string[] }>(list: T[], caps: FormatCaps | null): T[] {
  if (!caps?.transitions) return list;
  const kept = new Map(caps.transitions.map((x) => [x.id, x.options]));
  return list.filter((x) => kept.has(x.id)).map((x) => ({ ...x, options: kept.get(x.id) }));
}

/** `list` narrowed to the animation effects the save format keeps. */
export function keptAnimations<T extends { id: string }>(list: T[], caps: FormatCaps | null): T[] {
  return caps?.animations ? list.filter((x) => caps.animations!.includes(x.id)) : list;
}
