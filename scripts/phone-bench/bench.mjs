// Phone benchmark of the debug app (app.omnitext.dev) over adb and the WebView's DevTools socket:
// cold and warm opens, typing, scrolling, saving, and memory kept after 90 opened documents.
// Usage: node scripts/phone-bench/files.mjs <dir>; adb push <dir>/. /sdcard/Download/ and scan them;
// then node scripts/phone-bench/bench.mjs [open|work|retain]. Delete omnitext-bench-* afterwards.
import { execSync } from "node:child_process";
import fs from "node:fs";
import { connect, sleep } from "./cdp.mjs";
const A = `${process.env.HOME}/Library/Android/sdk/platform-tools/adb`;
const sh = (c) => execSync(`${A} ${c}`, { stdio: ["ignore", "pipe", "ignore"] }).toString();
const only = process.argv[2] ?? "all";
const MIME = { txt: "text/plain", md: "text/markdown", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", odt: "application/vnd.oasis.opendocument.text", pdf: "application/pdf", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", html: "text/html", srt: "application/x-subrip", json: "application/json", vcf: "text/vcard", ics: "text/calendar", yaml: "application/yaml", json5: "application/json5", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", csv: "text/csv" };
const READY = { txt: ".cm-content", docx: ".docxedit-pagecard", odt: ".docxedit-pagecard", xlsx: '.sheetedit-table input[aria-label="A1"]', csv: '.sheetedit-table input[aria-label="A1"]', pdf: ".ot-pc-slot canvas", html: ".ql-editor", srt: "textarea", vcf: "textarea", json: ".ot-tree input" };
const ext = (n) => n.slice(n.lastIndexOf(".") + 1);
const ids = {};
for (const m of sh(`shell content query --uri content://media/external/file --projection _id:_display_name --where "\\"_display_name LIKE 'omnitext-bench-%'\\""`).matchAll(/_id=(\d+), _display_name=(\S+)/g)) ids[m[2]] = m[1];
const open = (n) => sh(`shell am start -a android.intent.action.VIEW -d content://media/external/file/${ids[n]} -t ${MIME[ext(n)]} --grant-read-uri-permission --grant-write-uri-permission -n app.omnitext.dev/app.omnitext.MainActivity`);
const readyExpr = (n) => {
  const e = ext(n);
  const fmt = e === "pptx" ? `/\\d+\\D+\\d+/.test(document.querySelector(".ot-px-count")?.textContent ?? "")` : READY[e] ? `!!document.querySelector(${JSON.stringify(READY[e])})` : "true";
  return `(document.getElementById("filename")?.textContent ?? "").includes(${JSON.stringify(n)}) && ${fmt} ? performance.now() : null`;
};
let c;
async function attach(deadline = 30000) {
  const t = Date.now();
  while (Date.now() - t < deadline) {
    try {
      const pid = sh("shell pidof app.omnitext.dev").trim();
      if (pid) {
        sh("forward --remove tcp:9334");
        sh(`forward tcp:9334 localabstract:webview_devtools_remote_${pid}`);
        c = await connect();
        await c.send("Performance.enable");
        return;
      }
    } catch {}
    await sleep(40);
  }
  throw new Error("no WebView");
}
async function waitReady(n, t0, limit = 30000) {
  for (;;) {
    let v = null;
    try { v = await c.evaluate(readyExpr(n)); } catch {}
    if (v != null) return { host: Date.now() - t0, page: Math.round(v) };
    if (Date.now() - t0 > limit) throw new Error(`${n} not ready`);
    await sleep(25);
  }
}
async function close() {
  await c.evaluate(`window.confirm = () => true; document.getElementById("btn-close").click()`);
  await sleep(600);
}
async function sample() {
  await c.send("Runtime.discardConsoleEntries").catch(() => {});
  await c.send("HeapProfiler.collectGarbage");
  await sleep(500);
  const m = Object.fromEntries((await c.send("Performance.getMetrics")).result.metrics.map((x) => [x.name, x.value]));
  const pss = +(sh("shell dumpsys meminfo app.omnitext.dev").match(/TOTAL PSS:\s+(\d+)/)?.[1] ?? 0);
  return { heapMB: +(m.JSHeapUsedSize / 1048576).toFixed(1), nodes: m.Nodes, listeners: m.JSEventListeners, appPssMB: Math.round(pss / 1024) };
}
const heapNow = async () => +(((await c.send("Performance.getMetrics")).result.metrics.find((x) => x.name === "JSHeapUsedSize").value) / 1048576).toFixed(1);
const stats = (xs) => { const s = [...xs].sort((a, b) => a - b); return { median: s[Math.floor(s.length / 2)], min: s[0], max: s.at(-1), runs: xs }; };
const keyboardShown = () => /mInputShown=true/.test(sh("shell dumpsys input_method"));
const dev = (x, y) => [Math.round(x * 2.5), Math.round(y * 2.5 + 108)];
const R = { device: `${sh("shell getprop ro.product.model").trim()}, Android ${sh("shell getprop ro.build.version.release").trim()}`, webview: "", at: new Date().toISOString() };
const out = `bench-results-${only}.json`;
const save = () => fs.writeFileSync(out, JSON.stringify(R, null, 1));

if (only === "all" || only === "open") {
  R.cold = {}; R.warm = {};
  for (const e of ["txt", "docx", "xlsx", "pdf", "pptx"]) {
    const cold = [], coldPage = [], warm = [];
    for (let i = 0; i < 5; i++) {
      sh("shell am force-stop app.omnitext.dev"); await sleep(2000);
      const t0 = Date.now();
      open(`omnitext-bench-${e}${i}.${e}`);
      await attach();
      const r = await waitReady(`omnitext-bench-${e}${i}.${e}`, t0);
      cold.push(r.host); coldPage.push(r.page);
      await sleep(1500); await close();
    }
    for (let i = 5; i < 10; i++) {
      await sleep(1000);
      const t0 = Date.now();
      open(`omnitext-bench-${e}${i}.${e}`);
      warm.push((await waitReady(`omnitext-bench-${e}${i}.${e}`, t0)).host);
      await sleep(1000); await close();
    }
    R.cold[e] = { ...stats(cold), pageClock: stats(coldPage).median };
    R.warm[e] = stats(warm);
    console.log(e, "cold", R.cold[e].median, cold.join(","), "page", coldPage.join(","), "| warm", R.warm[e].median, warm.join(","));
    save();
  }
}

if (only === "all" || only === "work") {
  if (!c) await attach();
  R.webview = (await c.evaluate("navigator.userAgent")).match(/Chrome\/[\d.]+/)?.[0];
  R.work = {};
  for (const n of ["omnitext-bench-long.txt", "omnitext-bench-long.docx", "omnitext-bench-xlsx0.xlsx"]) {
    const e = ext(n), w = (R.work[n] = {});
    const t0 = Date.now(); open(n); w.open = (await waitReady(n, t0)).host;
    await sleep(2500);
    let peak = await heapNow();
    // scrolling: four flings, frame gaps from requestAnimationFrame
    if (keyboardShown()) sh("shell input keyevent 4");
    await c.evaluate(`window.__f = []; (function loop(t) { window.__f.push(t); if (window.__f.length < 2000) requestAnimationFrame(loop); })(performance.now()); 0`);
    for (let k = 0; k < 4; k++) { sh(`shell input swipe 540 1700 540 700 120`); await sleep(700); }
    const gaps = await c.evaluate(`(() => { const f = window.__f; window.__f = new Array(5000); return f.slice(1).map((t, i) => t - f[i]); })()`);
    const g = gaps.filter((x) => x > 0).sort((a, b) => a - b);
    const frame = g[Math.floor(g.length / 2)];
    w.scroll = { frames: g.length, medianFrameMs: +frame.toFixed(1), p95FrameMs: +g[Math.floor(g.length * 0.95)].toFixed(1), longFrames: g.filter((x) => x > frame * 1.5 + 2).length };
    peak = Math.max(peak, await heapNow());
    // typing: tap into the text, then 20 keys 150 ms apart; key to the frame after it
    const vis = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => { const r = x.getBoundingClientRect(); return !x.children.length && /\\S/.test(x.textContent) && r.top > 250 && r.bottom < 700; })`;
    const target = e === "txt" ? vis(".cm-line") : e === "docx" ? vis(".docxedit-pagecard *") : `[...document.querySelectorAll('.sheetedit-table input[aria-label^="B"]')].find((x) => { const r = x.getBoundingClientRect(); return r.top > 300 && r.bottom < 700; })`;
    const rect = e === "xlsx" ? await c.evaluate(`(() => { const r = (${target}).getBoundingClientRect(); return [r.left + Math.min(40, r.width / 2), r.top + r.height / 2]; })()`) : [150, 400];
    w.tapped = await c.evaluate(`document.elementFromPoint(${rect[0]}, ${rect[1]})?.textContent.slice(0, 20)`);
    sh(`shell input tap ${dev(...rect).join(" ")}`);
    await sleep(1200);
    await c.evaluate(`window.__lat = []; window.__ko = (ev) => { const s = ev.timeStamp; requestAnimationFrame(() => setTimeout(() => window.__lat.push(performance.now() - s))); }; document.addEventListener("keydown", window.__ko, true); 0`);
    sh(`shell 'for k in a b c d e f g h i j k l m n o p q r s t; do input text $k; sleep 0.15; done'`);
    await sleep(800);
    const lat = await c.evaluate(`(() => { document.removeEventListener("keydown", window.__ko, true); return window.__lat; })()`);
    w.typing = { keys: lat.length, ...stats(lat.map((x) => Math.round(x))), runs: undefined, p90: Math.round([...lat].sort((a, b) => a - b)[Math.floor(lat.length * 0.9)] ?? 0) };
    peak = Math.max(peak, await heapNow());
    // saving in place
    await c.evaluate("document.activeElement?.blur?.()");
    const dirty = await c.evaluate(`document.getElementById("dirty").classList.contains("is-modified")`);
    const ts = Date.now();
    await c.send("Input.dispatchKeyEvent", { type: "keyDown", modifiers: 2, key: "s", code: "KeyS", windowsVirtualKeyCode: 83 });
    await c.send("Input.dispatchKeyEvent", { type: "keyUp", modifiers: 2, key: "s", code: "KeyS", windowsVirtualKeyCode: 83 });
    while (await c.evaluate(`document.getElementById("dirty").classList.contains("is-modified")`)) { if (Date.now() - ts > 30000) break; await sleep(20); }
    w.save = dirty ? Date.now() - ts : "not dirty";
    w.peakHeapMB = Math.max(peak, await heapNow());
    console.log(n, JSON.stringify(w));
    if (keyboardShown()) sh("shell input keyevent 4");
    await close();
    save();
  }
}

if (only === "all" || only === "retain") {
  if (!c) await attach();
  const mix = Object.keys(ids).filter((n) => n.includes("-mix")).sort();
  R.retained = [{ round: 0, ...(await sample()) }];
  console.log(JSON.stringify(R.retained[0]));
  let peak = 0;
  for (let r = 1; r <= 3; r++) {
    for (const n of mix) {
      const t0 = Date.now(); open(n);
      try { await waitReady(n, t0, 20000); } catch (e) { console.log("slow:", e.message); }
      await sleep(1200);
      peak = Math.max(peak, await heapNow());
      await close();
    }
    R.retained.push({ round: r, docs: r * mix.length, ...(await sample()), peakHeapMB: peak });
    console.log(JSON.stringify(R.retained.at(-1)));
    save();
  }
}
c?.close();
console.log("written", out);
