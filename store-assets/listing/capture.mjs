// Takes the store screenshots and the banner in every language of strings.mjs.
//   node store-assets/listing/capture.mjs <out dir> [locale ...]   (needs a fresh `npm run build`)
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import strings from "./strings.mjs";
import * as docs from "./demo-docs.mjs";

const puppeteer = createRequire(process.env.PUPPETEER_FROM ?? import.meta.url)("puppeteer-core");
const root = resolve(import.meta.dirname, "../../dist");
const out = resolve(process.argv[2] ?? "store-shots");
const only = process.argv.slice(3);
const RTL = new Set(["ar", "he", "fa"]);
const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".wasm": "application/wasm", ".json": "application/json", ".webmanifest": "application/json" };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  try {
    if (path === "/sw.js") throw 0; // no service worker: its update notice would end up in the pictures
    const body = await readFile(join(root, path === "/" ? "index.html" : path));
    res.writeHead(200, { "content-type": MIME[extname(path) || ".html"] ?? "application/octet-stream" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.on("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const W = 400, H = 690;

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--mute-audio", "--hide-scrollbars"] });

async function appPage(bcp, dark) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }]);
  await page.evaluateOnNewDocument((lang) => {
    Object.defineProperty(navigator, "languages", { get: () => [lang] });
    Object.defineProperty(navigator, "language", { get: () => lang });
  }, bcp);
  await page.goto(base, { waitUntil: "networkidle2" });
  return page;
}

async function openDoc(page, name, bytes, ms = 5000) {
  await page.evaluate((n, b64) => {
    const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const input = document.querySelector("#file-input");
    const d = new DataTransfer();
    d.items.add(new File([raw], n));
    input.files = d.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, name, Buffer.from(bytes).toString("base64"));
  await wait(ms);
}

const uri = (buf) => `data:image/png;base64,${Buffer.from(buf).toString("base64")}`;
const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const WHERE = (d) => [d.status.inThisBrowser, d.status.onThisDevice];
const PHRASES = (s) => ({ ja: "auto-phrase", ko: "keep-all" })[s.ui] ?? "normal"; // no line break inside a word
const FONT = "font-family:'Helvetica Neue',Arial,sans-serif";
const BG = [["#4f46e5", "#22b8cf"], ["#dc2626", "#f97316"], ["#1d4ed8", "#38bdf8"], ["#047857", "#34d399"], ["#c2410c", "#fbbf24"], ["#7c3aed", "#c084fc"], ["#0f766e", "#2dd4bf"], ["#111827", "#4338ca"]];

async function frame(page, shot, caption, i, s, rtl) {
  await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><html lang="${s.tag_bcp}" dir="${rtl ? "rtl" : "ltr"}"><body style="margin:0;width:1080px;height:1920px;overflow:hidden;background:linear-gradient(160deg,${BG[i].join()});${FONT}"><div style="height:290px;display:flex;align-items:center;justify-content:center;padding:0 70px;box-sizing:border-box"><h1 id="c" style="margin:0;color:#fff;font-size:88px;line-height:1.12;font-weight:700;text-align:center;text-wrap:balance;word-break:${PHRASES(s)}">${esc(caption)}</h1></div><img src="${uri(shot)}" style="display:block;margin:0 auto;width:920px;border-radius:44px 44px 0 0;box-shadow:0 10px 60px rgba(0,0,0,.35)"></body></html>`);
  await page.evaluate(async () => {
    const c = document.getElementById("c");
    for (let f = 88; f > 44 && (c.offsetHeight > 210 || c.scrollWidth > 940); f -= 4) c.style.fontSize = `${f}px`;
    await Promise.all([...document.images].map((im) => im.decode()));
  });
  return page.screenshot({ type: "jpeg", quality: 90 });
}

for (const [loc, s] of Object.entries(strings)) {
  if (only.length && !only.includes(loc)) continue;
  const rtl = RTL.has(s.ui);
  s.tag_bcp = loc === "iw-IL" ? "he-IL" : loc === "no-NO" ? "nb-NO" : loc;
  const dict = (await import(pathToFileURL(resolve(import.meta.dirname, `../../src/i18n/${s.ui}.ts`)).href)).default;
  const dir = join(out, loc);
  await mkdir(dir, { recursive: true });
  const n = docs.names(s);
  const tool = await (await browser.createBrowserContext()).newPage();
  await tool.setContent(docs.posterHtml(s, rtl));
  const files = { [n.pdf]: await tool.pdf({ preferCSSPageSize: true, printBackground: true }), [n.docx]: docs.docx(s, rtl), [n.xlsx]: docs.xlsx(s, rtl), [n.pptx]: docs.pptx(s, rtl), [n.md]: Buffer.from(docs.markdown(s)) };
  const shots = [];

  // the start screen, with recent files and the hint the Android app shows
  const home = async (dark) => {
    const page = await appPage(s.tag_bcp, dark);
    await page.evaluate(async (list) => {
      const dir = await navigator.storage.getDirectory();
      const db = await new Promise((ok, no) => { const r = indexedDB.open("omnitext-recent", 1); r.onupgradeneeded = () => r.result.createObjectStore("files", { keyPath: "id" }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
      const handles = await Promise.all(list.map((f) => dir.getFileHandle(f, { create: true })));
      const tx = db.transaction("files", "readwrite");
      handles.forEach((handle, i) => tx.objectStore("files").put({ id: String(i), name: list[i], openedAt: Date.now() - i * 1500000 - 60000, kind: "handle", handle }));
      await new Promise((r) => (tx.oncomplete = r));
      db.close();
    }, [n.pdf, n.docx, n.xlsx, n.pptx]);
    await page.reload({ waitUntil: "networkidle2" });
    await wait(1500);
    await page.evaluate((hint) => { const h = document.querySelector(".ot-welcome-action.primary .ot-welcome-action-hint"); if (h) h.textContent = hint; }, dict.welcome.openHintNative);
    return page;
  };
  const shoot = async (page) => {
    // the Android app says "on this device" where the web version says "in this browser"
    await page.evaluate((web, app) => {
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let t; (t = w.nextNode()); ) t.data = t.data.replace(web, app);
    }, WHERE(dict)[0], WHERE(dict)[1]);
    shots.push(await page.screenshot({ type: "png" })); await page.browserContext().close(); };

  await shoot(await home(false));
  for (const [name, dark] of [[n.pdf, false], [n.docx, false], [n.xlsx, false], [n.pptx, false], [n.md, false]]) {
    const page = await appPage(s.tag_bcp, dark);
    await openDoc(page, name, files[name], name === n.md ? 4000 : 7000);
    if (name === n.pdf) {
      // the pencil in the bottom bar shows the editing tools
      await page.evaluate(() => [...document.querySelectorAll("button")].filter((b) => b.offsetParent && b.getBoundingClientRect().top > innerHeight - 50).sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left).at(document.dir === "rtl" ? -1 : 0)?.click());
      await wait(1500);
    }
    await shoot(page);
  }
  const p7 = await home(false); // the end of the start screen, with the privacy line
  await p7.evaluate(() => {
    document.querySelector(".ot-welcome-links")?.remove(); // keyboard shortcuts, nothing for a phone
    document.querySelector(".ot-welcome-foot").scrollIntoView({ block: "end" });
  });
  await wait(600);
  await shoot(p7);
  const p8 = await appPage(s.tag_bcp, true);
  await openDoc(p8, n.md, files[n.md], 4000);
  await shoot(p8);

  for (const [i, shot] of shots.entries()) {
    if (process.env.RAW) await writeFile(join(dir, `raw${i + 1}.png`), shot);
    await writeFile(join(dir, `${i + 1}.jpg`), await frame(tool, shot, s.cap[i], i, s, rtl));
  }
  await tool.setViewport({ width: 1024, height: 500, deviceScaleFactor: 1 });
  await tool.setContent(`<!doctype html><html lang="${s.tag_bcp}" dir="${rtl ? "rtl" : "ltr"}"><body style="margin:0;width:1024px;height:500px;background:linear-gradient(135deg,#4f46e5,#22d3ee);${FONT};color:#fff;display:flex;align-items:center;gap:64px;padding:0 70px;box-sizing:border-box"><svg width="230" height="304" viewBox="0 0 238 314" style="flex:none"><rect width="238" height="314" rx="28" fill="#fff"/><rect x="38" y="69" width="162" height="29" rx="14" fill="#4f46e5"/><rect x="38" y="133" width="162" height="29" rx="14" fill="#6366f1"/><rect x="38" y="197" width="101" height="29" rx="14" fill="#22d3ee"/></svg><div><div style="font-size:92px;font-weight:700;line-height:1.1">Omnitext</div><div style="font-size:38px;line-height:1.25;margin-top:14px;text-wrap:balance">${esc(s.banner)}</div></div></body></html>`);
  await writeFile(join(dir, "featureGraphic.jpg"), await tool.screenshot({ type: "jpeg", quality: 93 }));
  await tool.browserContext().close();
  console.log(loc, "done");
}
await browser.close();
server.close();
