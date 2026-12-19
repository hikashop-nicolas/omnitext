// Copies svgedit's editor (the full default toolset) into public/svgedit/ so it can run
// from a same-origin iframe with its own relative asset/locale resolution intact (no
// bundler/asset-path fights). Skips tests, sourcemaps, the iife duplicate and the stock
// HTML. Also writes omni.html: a tiny boot page that inits svgedit and bridges load/get/
// change over postMessage. Generated (gitignored); run via predev/prebuild or manually:
//   node scripts/copy-svgedit-assets.mjs
import { cpSync, writeFileSync, rmSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
// Vite's own bundler; its oxc minifier halves svgedit's unminified 2.8 MB Editor.js.
import { minifySync } from "rolldown/utils";

const SRC = "node_modules/svgedit/dist/editor";
const OUT = "public/svgedit";

rmSync(OUT, { recursive: true, force: true });
cpSync(SRC, OUT, {
  recursive: true,
  filter: (src) => {
    const p = src.replace(/\\/g, "/");
    if (p.includes("/tests")) return false;
    if (p.endsWith(".map")) return false;
    if (/\/iife-/.test(p)) return false;
    if (/\/(browser-not-supported|index)\./.test(p)) return false;
    return true;
  },
});

// svgedit's dist is not minified: minify every module in place.
let before = 0, after = 0;
const minifyDir = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { minifyDir(p); continue; }
    if (!name.endsWith(".js")) continue;
    const src = readFileSync(p, "utf8");
    const { code, errors } = minifySync(name, src, { compress: true, mangle: true, module: true });
    if (errors?.length) throw new Error(`minifying ${p}: ${errors[0].message}`);
    before += src.length;
    after += code.length;
    writeFileSync(p, code);
  }
};
minifyDir(OUT);
console.log(`svgedit modules minified: ${(before / 1048576).toFixed(1)} MB -> ${(after / 1048576).toFixed(1)} MB`);

// Boot page: init svgedit with the full default toolset and bridge to the host via
// postMessage. The host posts {type:'load', svg}; this posts {type:'inited'} when ready
// and {type:'changed', svg} on every edit; {type:'get'} replies {type:'svg', svg}.
const OMNI = `<!doctype html>
<html><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, user-scalable=no" />
<link rel="stylesheet" href="./svgedit.css" />
<style>html,body{margin:0;height:100%;background:#fff} #container{height:100%;width:100%}
/* The file name is in Omnitext's header; svgedit's own one only ever said untitled.svg. */
#title_panel{display:none}</style>
</head><body>
<div id="container"></div>
<script type="module">
import Editor from './Editor.js'
const ed = new Editor(document.getElementById('container'))
// svgedit's default extensions minus opensave: Omnitext opens and saves the file, not svgedit.
const extensions = ['ext-connector', 'ext-eyedropper', 'ext-grid', 'ext-markers', 'ext-panning', 'ext-shapes', 'ext-polystar', 'ext-storage', 'ext-layer_view']
ed.setConfig({ extensions, noDefaultExtensions: true, showRulers: false, dimensions: [800, 600], forceStorage: true, noStorageOnLoad: true })
ed.init()
const post = (m) => parent.postMessage(m, '*')
const ready = (cb) => ed.svgCanvas ? cb() : setTimeout(() => ready(cb), 40)
let bound = false
ready(() => {
  if (!bound) { bound = true; try { ed.svgCanvas.bind('changed', () => post({ type: 'changed', svg: ed.svgCanvas.getSvgString() })) } catch (e) {} }
  post({ type: 'inited' })
})
// The app's own shortcuts (Save, Open, the command palette) go up; svgedit keeps the rest.
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase()
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || !['s', 'o', 'k'].includes(k)) return
  e.preventDefault()
  e.stopPropagation()
  post({ type: 'key', key: e.key, code: e.code, ctrlKey: e.ctrlKey, metaKey: e.metaKey })
}, true)
window.addEventListener('message', (e) => {
  const m = e.data || {}
  if (m.type === 'load') ready(() => { try { ed.svgCanvas.setSvgString(m.svg || '') } catch (err) { post({ type: 'error', message: String(err) }) } })
  else if (m.type === 'get') post({ type: 'svg', svg: ed.svgCanvas ? ed.svgCanvas.getSvgString() : '' })
})
</script>
</body></html>
`;
writeFileSync(`${OUT}/omni.html`, OMNI);
console.log(`svgedit assets -> ${OUT} (+ omni.html boot page)`);
