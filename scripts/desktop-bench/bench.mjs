// Desktop benchmark of a built app in Chrome: cold and warm opens, typing, scrolling, saving, peak heap.
// Usage: node scripts/phone-bench/files.mjs <dir>; node scripts/desktop-bench/bench.mjs <dist> <dir> [--cpu=4]
// Uses the phone bench's files, so the two sets of numbers describe the same documents.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execSync } from "node:child_process";
import { chromium } from "playwright-core";

const [distArg, filesArg] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const dist = path.resolve(distArg), files = path.resolve(filesArg);
const cpu = +(process.argv.find((a) => a.startsWith("--cpu="))?.slice(6) ?? 1);
const chrome = process.env.CHROME_PATH ?? (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "/usr/bin/google-chrome");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const server = http.createServer((req, res) => {
  let file = path.join(dist, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!file.startsWith(dist)) return res.writeHead(403).end();
  if (file.endsWith("/")) file += "index.html";
  fs.readFile(file, (err, body) => (err ? res.writeHead(404).end() : res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" }).end(body)));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: chrome });
const work = fs.mkdtempSync(path.join(os.tmpdir(), "omnitext-dbench-"));

const READY = { txt: ".cm-content", docx: ".docxedit-pagecard", odt: ".docxedit-pagecard", xlsx: '.sheetedit-table input[aria-label="A1"]', csv: '.sheetedit-table input[aria-label="A1"]', pdf: ".ot-pc-slot canvas" };
const ext = (n) => n.slice(n.lastIndexOf(".") + 1);
const ready = (page, n) =>
  page.waitForFunction(
    ([n, sel, pptx]) => (document.getElementById("filename")?.textContent ?? "") === n && (pptx ? /\d+\D+\d+/.test(document.querySelector(".ot-px-count")?.textContent ?? "") : sel ? !!document.querySelector(sel) : true),
    [n, READY[ext(n)] ?? null, ext(n) === "pptx"],
    { timeout: 60_000, polling: 10 },
  );
const stats = (xs) => { const s = [...xs].sort((a, b) => a - b); return { median: Math.round(s[Math.floor(s.length / 2)]), min: Math.round(s[0]), max: Math.round(s.at(-1)) }; };

async function openPage() {
  const ctx = await browser.newContext({ acceptDownloads: true, serviceWorkers: "block", viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => {
    Object.defineProperty(window, "showSaveFilePicker", { value: undefined, configurable: true });
    Object.defineProperty(window, "showOpenFilePicker", { value: undefined, configurable: true });
  });
  const page = await ctx.newPage();
  page.on("dialog", (d) => void d.accept());
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Performance.enable");
  if (cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
  return { ctx, page, cdp };
}
const heapMB = async (cdp) => +(((await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === "JSHeapUsedSize").value) / 1048576).toFixed(1);
const open = (page, n) => page.setInputFiles("#file-input", path.join(files, n));

const R = { machine: `${os.cpus()[0].model}, ${os.cpus().length} threads, ${Math.round(os.totalmem() / 2 ** 30)} GB`, chrome: execSync(`"${chrome}" --version`).toString().trim(), cpuSlowdown: cpu, at: new Date().toISOString(), cold: {}, warm: {}, work: {} };

// Cold: a fresh profile loads the app and opens one file. Warm: the next five files in the same page.
for (const e of ["txt", "docx", "xlsx", "pdf", "pptx"]) {
  const cold = [], warm = [];
  for (let i = 0; i < 5; i++) {
    const { ctx, page } = await openPage();
    const t0 = Date.now();
    await page.goto(origin);
    await page.waitForSelector("#file-input", { state: "attached" });
    await open(page, `omnitext-bench-${e}${i}.${e}`);
    await ready(page, `omnitext-bench-${e}${i}.${e}`);
    cold.push(Date.now() - t0);
    if (i === 0) {
      for (let k = 5; k < 10; k++) {
        const n = `omnitext-bench-${e}${k}.${e}`;
        const t = Date.now();
        await open(page, n);
        await ready(page, n);
        warm.push(Date.now() - t);
        await page.waitForTimeout(300);
      }
    }
    await ctx.close();
  }
  R.cold[e] = stats(cold); R.warm[e] = stats(warm);
  console.log(e.padEnd(5), "cold", cold.join(","), "| warm", warm.join(","));
}

for (const n of ["omnitext-bench-long.txt", "omnitext-bench-long.docx", "omnitext-bench-xlsx0.xlsx"]) {
  const { ctx, page, cdp } = await openPage();
  const w = (R.work[n] = {});
  await page.goto(origin);
  await page.waitForSelector("#file-input", { state: "attached" });
  await open(page, n);
  await ready(page, n);
  await page.waitForTimeout(1500);
  let peak = await heapMB(cdp);
  // Scrolling: twelve wheel bursts over the document, frame gaps from requestAnimationFrame.
  await page.mouse.move(640, 500);
  await page.evaluate(() => { window.__f = []; (function loop(t) { window.__f.push(t); if (window.__f.length < 3000) requestAnimationFrame(loop); })(performance.now()); });
  for (let k = 0; k < 12; k++) { for (let j = 0; j < 8; j++) await page.mouse.wheel(0, 120); await page.waitForTimeout(150); }
  const gaps = await page.evaluate(() => { const f = window.__f; window.__f = new Array(5000); return f.slice(1).map((t, i) => t - f[i]).filter((x) => x > 0); });
  const g = [...gaps].sort((a, b) => a - b), frame = g[Math.floor(g.length / 2)];
  w.scroll = { frames: g.length, medianFrameMs: +frame.toFixed(1), p95FrameMs: +g[Math.floor(g.length * 0.95)].toFixed(1), longFrames: g.filter((x) => x > frame * 1.5 + 2).length };
  peak = Math.max(peak, await heapMB(cdp));
  // Typing: click into the text (a cell for the sheet), 20 keys 120 ms apart, key to the frame after it.
  const target = ext(n) === "txt" ? ".cm-line" : ext(n) === "docx" ? ".docxedit-doc > p" : '.sheetedit-table input[aria-label^="B"]';
  const box = await page.evaluate((sel) => { const el = [...document.querySelectorAll(sel)].find((x) => { const r = x.getBoundingClientRect(); return r.top > 200 && r.bottom < 800 && r.width > 20; }); const r = el?.getBoundingClientRect(); return r ? [r.left + Math.min(30, r.width / 2), r.top + r.height / 2] : null; }, target);
  if (box) await page.mouse.click(...box);
  await page.waitForTimeout(600);
  await page.evaluate(() => { window.__lat = []; window.__ko = (ev) => { const s = ev.timeStamp; requestAnimationFrame(() => setTimeout(() => window.__lat.push(performance.now() - s))); }; document.addEventListener("keydown", window.__ko, true); });
  for (const k of "abcdefghijklmnopqrst") { await page.keyboard.press(k); await page.waitForTimeout(120); }
  await page.waitForTimeout(500);
  const lat = await page.evaluate(() => { document.removeEventListener("keydown", window.__ko, true); return window.__lat; });
  w.typing = { keys: lat.length, ...stats(lat), p90: Math.round([...lat].sort((a, b) => a - b)[Math.floor(lat.length * 0.9)] ?? 0) };
  peak = Math.max(peak, await heapMB(cdp));
  // Saving: Ctrl+S to the finished download (no file picker in the test browser).
  if (ext(n) === "xlsx") await page.keyboard.press("Enter");
  await page.evaluate(() => document.activeElement?.blur?.());
  if (!(await page.evaluate(() => document.getElementById("dirty")?.classList.contains("is-modified")))) throw new Error(`${n}: the typing did not reach the document`);
  const ts = Date.now();
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), page.keyboard.press("Control+s")]);
  await dl.saveAs(path.join(work, `saved-${n}`));
  w.saveMs = Date.now() - ts;
  w.peakHeapMB = Math.max(peak, await heapMB(cdp));
  console.log(n, JSON.stringify(w));
  await ctx.close();
}

const out = `desktop-bench-results${cpu > 1 ? `-cpu${cpu}` : ""}.json`;
fs.writeFileSync(out, JSON.stringify(R, null, 1));
console.log("written", out);
await browser.close();
server.close();
fs.rmSync(work, { recursive: true, force: true });
