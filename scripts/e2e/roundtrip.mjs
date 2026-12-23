// Open, edit, save and reopen documents in the built web app, in a real Chrome.
// Usage: node scripts/e2e/roundtrip.mjs [dist] [--only=docx,md] [--headed]
// CHROME_PATH overrides the browser; the default is the installed Google Chrome.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { chromium } from "playwright-core";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { cases } from "./cases.mjs";
import { pristine } from "./pristine.mjs";

// The app's own TypeScript modules (the lock code) load straight from src.
register("../ts-resolve-hook.mjs", import.meta.url);

const args = process.argv.slice(2);
const dist = path.resolve(args.find((a) => !a.startsWith("--")) ?? "dist");
const only = args.find((a) => a.startsWith("--only="))?.slice(7).split(",");
const headed = args.includes("--headed");
const chrome =
  process.env.CHROME_PATH ??
  (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "/usr/bin/google-chrome");

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const server = http.createServer((req, res) => {
  let file = path.join(dist, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!file.startsWith(dist)) return res.writeHead(403).end();
  if (file.endsWith("/")) file += "index.html";
  fs.readFile(file, (err, body) => {
    if (err) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" }).end(body);
  });
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}/`;

const work = fs.mkdtempSync(path.join(os.tmpdir(), "omnitext-e2e-"));
const browser = await chromium.launch({ executablePath: chrome, headless: !headed, args: ["--mute-audio"] });
const zip = { strFromU8, strToU8, unzipSync, zipSync };

/** A fresh app page; a browser save falls back to a download, and dialogs are answered yes. */
async function openApp() {
  const ctx = await browser.newContext({ acceptDownloads: true, serviceWorkers: "block", viewport: { width: 1200, height: 900 } });
  await ctx.addInitScript(() => {
    Object.defineProperty(window, "showSaveFilePicker", { value: undefined, configurable: true });
    Object.defineProperty(window, "showOpenFilePicker", { value: undefined, configurable: true });
  });
  const page = await ctx.newPage();
  const problems = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource/.test(m.text())) problems.push(`console: ${m.text()}`);
  });
  page.on("dialog", (d) => {
    problems.push(`dialog: ${d.message().slice(0, 120)}`);
    void d.accept();
  });
  await page.goto(origin);
  await page.waitForSelector("#file-input", { state: "attached" });
  return { ctx, page, problems };
}

async function load(page, file) {
  await page.setInputFiles("#file-input", file);
}

async function save(page, out) {
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 30_000 }), page.keyboard.press("Control+s")]);
  await download.saveAs(out);
  return new Uint8Array(fs.readFileSync(out));
}

/** A recovery snapshot is in the browser's storage: a busy machine can take longer than the usual delay. */
const snapshotStored = (page) => page.waitForFunction((key) => !!localStorage.getItem(key), "omnitext:lastSessionId", { timeout: 30_000 });

let failed = 0;
for (const c of cases) {
  if (only && !only.includes(c.name)) continue;
  const started = Date.now();
  const src = path.join(work, c.file);
  fs.writeFileSync(src, await c.make(zip));
  const marker = `MARK${Math.random().toString(36).slice(2, 8)}`;
  const notes = [];
  const pages = [];
  try {
    // Open, edit, save.
    const a = await openApp();
    pages.push(a);
    await load(a.page, src);
    await c.ready(a.page);
    await c.edit(a.page, marker);
    await a.page.waitForTimeout(300);
    const saved = await save(a.page, path.join(work, `saved-${c.file}`));
    const content = await c.read(saved, zip);
    if (!content.includes(marker)) throw new Error(`the saved file lacks the edit (${content.length} chars read)`);
    for (const keep of c.keeps) if (!content.includes(keep)) throw new Error(`the saved file lost "${keep}"`);
    const wrong = c.check?.(content);
    if (wrong) throw new Error(wrong);
    await a.ctx.close();
    // Reopen the saved file: the edit and the untouched content are on screen.
    const b = await openApp();
    pages.push(b);
    await load(b.page, path.join(work, `saved-${c.file}`));
    await c.ready(b.page);
    const shown = await c.shown(b.page, [marker, ...c.keeps]);
    if (!shown.includes(marker)) throw new Error("the reopened file does not show the edit");
    for (const keep of c.keeps) if (!shown.includes(keep)) throw new Error(`the reopened file does not show "${keep}"`);
    await b.ctx.close();
    notes.push(...pages.flatMap((p) => p.problems));
    console.log(`ok   ${c.name.padEnd(6)} ${Date.now() - started} ms${notes.length ? `\n     ${notes.join("\n     ")}` : ""}`);
  } catch (e) {
    failed++;
    notes.push(...pages.flatMap((p) => p.problems));
    for (const p of pages) await p.ctx.close().catch(() => undefined);
    console.log(`FAIL ${c.name.padEnd(6)} ${e.message}${notes.length ? `\n     ${notes.join("\n     ")}` : ""}`);
  }
}

// Undo takes the edit back out, and the saved file then lacks it.
for (const c of cases) {
  if (only && !only.includes(c.name)) continue;
  const src = path.join(work, `undo-${c.file}`);
  fs.writeFileSync(src, await c.make(zip));
  const marker = `MARK${Math.random().toString(36).slice(2, 8)}`;
  const a = await openApp();
  try {
    await load(a.page, src);
    await c.ready(a.page);
    await c.edit(a.page, marker, { finish: true });
    await a.page.waitForTimeout(300);
    let presses = 0;
    for (; presses < 40 && (await c.shown(a.page, [marker, ...c.keeps])).includes(marker); presses++) {
      await a.page.keyboard.press("ControlOrMeta+z");
      await a.page.waitForTimeout(60);
    }
    if ((await c.shown(a.page, [marker, ...c.keeps])).includes(marker)) throw new Error("40 undos left the edit on screen");
    const content = await c.read(await save(a.page, path.join(work, `undo-saved-${c.file}`)), zip);
    if (content.includes(marker)) throw new Error("the saved file still has the undone edit");
    for (const keep of c.keeps) if (!content.includes(keep)) throw new Error(`the saved file lost "${keep}"`);
    console.log(`ok   ${c.name.padEnd(6)} undo (${presses} presses) then save`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${c.name.padEnd(6)} undo: ${e.message.split("\n")[0]}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
  }
  await a.ctx.close();
}

// An edited document opened over by another one is kept, and comes back with its edit.
const other = cases.find((c) => c.name === "txt");
for (const c of cases) {
  if ((only && !only.includes(c.name)) || c === other) continue;
  const src = path.join(work, `switch-${c.file}`);
  const otherSrc = path.join(work, `other-${other.file}`);
  fs.writeFileSync(src, await c.make(zip));
  fs.writeFileSync(otherSrc, await other.make(zip));
  const marker = `MARK${Math.random().toString(36).slice(2, 8)}`;
  const a = await openApp();
  try {
    await load(a.page, src);
    await c.ready(a.page);
    await c.edit(a.page, marker);
    await a.page.waitForTimeout(300);
    await load(a.page, otherSrc);
    await a.page.waitForFunction((name) => document.getElementById("filename")?.textContent === name, path.basename(otherSrc));
    await other.ready(a.page);
    await a.page.click("#btn-docs");
    const pick = a.page.locator(".doc-pop .doc-pick", { hasText: path.basename(src) });
    if (!(await pick.getAttribute("aria-label"))?.match(/modif|unsaved/i)) a.problems.push(`kept entry label: ${await pick.getAttribute("aria-label")}`);
    await pick.click();
    await a.page.waitForFunction((name) => document.getElementById("filename")?.textContent === name, path.basename(src));
    await c.ready(a.page);
    if (!(await c.shown(a.page, [marker, ...c.keeps])).includes(marker)) throw new Error("the edit is gone after switching back");
    const content = await c.read(await save(a.page, path.join(work, `switch-saved-${c.file}`)), zip);
    if (!content.includes(marker)) throw new Error("the saved file lacks the edit");
    const wrong = c.check?.(content);
    if (wrong) throw new Error(wrong);
    console.log(`ok   ${c.name.padEnd(6)} kept while another file was open, then saved${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${c.name.padEnd(6)} switch: ${e.message.split("\n")[0]}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
  }
  await a.ctx.close();
}

// A kept document comes back where the reader left it, not at the top.
for (const [ext, pane] of [["txt", ".cm-scroller"], ["md", ".ot-milkdown"]]) {
  if (only && !only.includes(ext)) continue;
  const src = path.join(work, `place-long.${ext}`);
  fs.writeFileSync(src, Array.from({ length: 300 }, (_, i) => `Line ${i} of a long file, there to be scrolled through.`).join(ext === "md" ? "\n\n" : "\n") + "\n");
  const otherSrc = path.join(work, `place-other-${other.file}`);
  fs.writeFileSync(otherSrc, await other.make(zip));
  const a = await openApp();
  const topLine = () => a.page.evaluate((sel) => {
    const r = document.querySelector(sel).getBoundingClientRect();
    return document.elementFromPoint(r.left + r.width / 2, r.top + 30)?.textContent?.match(/Line (\d+)/)?.[1] ?? null;
  }, pane);
  try {
    await load(a.page, src);
    await a.page.waitForSelector(pane);
    await a.page.waitForTimeout(500);
    await a.page.evaluate((sel) => { document.querySelector(sel).scrollTop = 3000; }, pane);
    await a.page.waitForTimeout(500);
    const left = await topLine();
    await load(a.page, otherSrc);
    await a.page.waitForFunction((name) => document.getElementById("filename")?.textContent === name, path.basename(otherSrc));
    await a.page.click("#btn-docs");
    await a.page.locator(".doc-pop .doc-pick", { hasText: path.basename(src) }).click();
    await a.page.waitForFunction((name) => document.getElementById("filename")?.textContent === name, path.basename(src));
    await a.page.waitForTimeout(1000);
    const back = await topLine();
    if (!left || left === "0") throw new Error(`the test did not scroll (top line ${left})`);
    if (Math.abs(Number(back) - Number(left)) > 2) throw new Error(`came back at line ${back}, left at line ${left}`);
    console.log(`ok   ${ext.padEnd(6)} a kept document comes back at line ${back}, where it was left`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${ext.padEnd(6)} place on switch: ${e.message.split("\n")[0]}`);
  }
  await a.ctx.close();
}

// Structured editors: an edit survives a trip to the Text view and back, and so does one made there.
for (const c of cases.filter((c) => ["json", "yaml", "csv", "tsv", "html", "srt", "vcf", "ics"].includes(c.name))) {
  if (only && !only.includes(c.name)) continue;
  const src = path.join(work, `textview-${c.file}`);
  fs.writeFileSync(src, await c.make(zip));
  const marker = `MARK${Math.random().toString(36).slice(2, 8)}`;
  const second = `CODE${Math.random().toString(36).slice(2, 8)}`;
  const a = await openApp();
  const label = async () => (await a.page.locator("#view-label").innerText()).trim();
  // Two views toggle on the button; more open a menu.
  const switchTo = async (name) => {
    if ((await label()) === name) return;
    await a.page.click("#view-btn");
    const item = a.page.locator(".view-pop [role=menuitem]").filter({ hasText: new RegExp(`^${name}$`) });
    if (await item.first().waitFor({ timeout: 800 }).then(() => true, () => false)) await item.first().click();
    await a.page.waitForFunction((n) => document.getElementById("view-label")?.textContent?.trim() === n, name, { timeout: 10_000 });
  };
  try {
    await load(a.page, src);
    await c.ready(a.page);
    const own = await label();
    await c.edit(a.page, marker, { finish: true });
    await a.page.waitForTimeout(300);
    await switchTo("Text");
    const code = a.page.locator(".cm-content:visible");
    // The token holding the edit: double-click selects it, and typing at its end keeps the syntax valid.
    const token = code.locator(`text=${marker}`).first();
    await token.waitFor({ timeout: 10_000 });
    const box = await code.evaluate((el, m) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const at = n.textContent.indexOf(m);
        if (at < 0) continue;
        const r = document.createRange();
        r.setStart(n, at + m.length - 1);
        r.setEnd(n, at + m.length);
        const b = r.getBoundingClientRect();
        return { x: b.right, y: b.top + b.height / 2 };
      }
      return null;
    }, marker);
    if (!box) throw new Error("the Text view does not show the edit");
    await a.page.mouse.click(box.x, box.y);
    await a.page.keyboard.type(second);
    await a.page.waitForTimeout(300);
    await switchTo(own);
    await c.ready(a.page);
    await a.page.waitForTimeout(500);
    const shown = await c.shown(a.page, [marker + second, ...c.keeps]);
    if (!shown.includes(marker + second)) throw new Error(`back in ${own}, the Text view's edit is missing`);
    const content = await c.read(await save(a.page, path.join(work, `textview-saved-${c.file}`)), zip);
    if (!content.includes(marker + second)) throw new Error("the saved file lacks an edit");
    for (const keep of c.keeps) if (!content.includes(keep)) throw new Error(`the saved file lost "${keep}"`);
    const wrong = c.check?.(content);
    if (wrong) throw new Error(wrong);
    console.log(`ok   ${c.name.padEnd(6)} edits in ${own} and Text survive switching, and save`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${c.name.padEnd(6)} text view: ${e.message.split("\n")[0]}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
  }
  await a.ctx.close();
}

// Markdown: an edit survives switching to the code view and back, and so does one made there.
for (const c of cases.filter((c) => c.name.startsWith("md"))) {
  if (only && !only.includes(c.name)) continue;
  const src = path.join(work, `views-${c.file}`);
  fs.writeFileSync(src, await c.make(zip));
  const marker = `MARK${Math.random().toString(36).slice(2, 8)}`;
  const second = `CODE${Math.random().toString(36).slice(2, 8)}`;
  const a = await openApp();
  const pickView = async (selector) => {
    await a.page.click("#view-btn");
    const items = a.page.locator(".view-pop [role=menuitem]:not(.is-current)");
    for (let i = 0; i < (await items.count()); i++) {
      await items.nth(i).click();
      if (await a.page.locator(`${selector}:visible`).first().waitFor({ timeout: 5000 }).then(() => true, () => false)) return;
      await a.page.click("#view-btn");
    }
    throw new Error(`no view shows ${selector}`);
  };
  try {
    await load(a.page, src);
    await c.ready(a.page);
    await c.edit(a.page, marker);
    await a.page.waitForTimeout(300);
    await pickView(".cm-content");
    const code = a.page.locator(".cm-content:visible");
    await code.filter({ hasText: marker }).waitFor({ timeout: 10_000 });
    await code.click();
    await a.page.keyboard.press("ControlOrMeta+End");
    await a.page.keyboard.type(`\n${second}\n`);
    await pickView(".ProseMirror");
    const shown = await c.shown(a.page, [marker, second]);
    if (!shown.includes(marker) || !shown.includes(second)) throw new Error("an edit is missing after switching views");
    const content = await c.read(await save(a.page, path.join(work, `views-saved-${c.file}`)), zip);
    if (!content.includes(marker) || !content.includes(second)) throw new Error("the saved file lacks an edit");
    const wrong = c.check?.(content);
    if (wrong) throw new Error(wrong);
    console.log(`ok   ${c.name.padEnd(6)} edits in both views survive switching, and save`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${c.name.padEnd(6)} views: ${e.message.split("\n")[0]}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
  }
  await a.ctx.close();
}

// Unsaved edits come back when the page is reloaded, as after the app was killed.
for (const c of cases) {
  if (only && !only.includes(c.name)) continue;
  const src = path.join(work, `recover-${c.file}`);
  fs.writeFileSync(src, await c.make(zip));
  const marker = `MARK${Math.random().toString(36).slice(2, 8)}`;
  const a = await openApp();
  try {
    await load(a.page, src);
    await c.ready(a.page);
    await c.edit(a.page, marker, { finish: true });
    await a.page.waitForTimeout(4500); // binary snapshots wait 3 s, then export
    await snapshotStored(a.page);
    await a.page.reload();
    await c.ready(a.page);
    const shown = await c.shown(a.page, [marker, ...c.keeps]);
    if (!shown.includes(marker)) throw new Error("the edit did not come back");
    for (const keep of c.keeps) if (!shown.includes(keep)) throw new Error(`"${keep}" did not come back`);
    // What came back saves like the document it was.
    const content = await c.read(await save(a.page, path.join(work, `recover-saved-${c.file}`)), zip);
    if (!content.includes(marker)) throw new Error("saving the recovered document lost the edit");
    const wrong = c.check?.(content);
    if (wrong) throw new Error(`saving the recovered document: ${wrong}`);
    console.log(`ok   ${c.name.padEnd(6)} unsaved edit survives a reload, and saves`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${c.name.padEnd(6)} recovery: ${e.message.split("\n")[0]}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
  }
  await a.ctx.close();
}

/**
 * An app page whose Open picker hands out one in-memory file. A write to it waits at close()
 * until `window.__disk.release()` while `hold` is set, so a test can act during the write.
 */
async function openAppWithDisk(name, bytes) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1200, height: 900 } });
  await ctx.addInitScript(([name, b64]) => {
    /** One in-memory file: its bytes, write count, and switches to hold or fail a write. */
    const store = (bytes) => {
      const held = [];
      const st = {
        bytes,
        // A fixed modification time that moves only when the file is written, as on a real disk.
        modified: 1_700_000_000_000,
        writes: 0,
        hold: false,
        fail: false,
        waiting: 0,
        release: () => { st.hold = false; for (const ok of held.splice(0)) ok(); },
        held,
      };
      return st;
    };
    const fileHandle = (st, fileName) => {
      const handle = {
        kind: "file",
        name: fileName,
        getFile: async () => new File([st.bytes], fileName, { lastModified: st.modified }),
        queryPermission: async () => "granted",
        requestPermission: async () => "granted",
        isSameEntry: async (other) => other === handle,
        createWritable: async () => {
          const parts = [];
          return {
            write: async (data) => {
              if (st.fail) throw new DOMException("The write failed.", st.fail === true ? "QuotaExceededError" : st.fail);
              parts.push(data);
            },
            close: async () => {
              if (st.hold) {
                st.waiting++;
                await new Promise((ok) => st.held.push(ok));
                st.waiting--;
              }
              st.bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
              st.modified += 1000;
              st.writes++;
            },
          };
        },
      };
      return handle;
    };
    const disk = (window.__disk = Object.assign(store(Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0))), { cancelPicker: false, offerCopy: false }));
    // Save-as copies: each pick is a new empty file, listed in window.__copies.
    const copies = (window.__copies = []);
    const handle = fileHandle(disk, name);
    Object.defineProperty(window, "showOpenFilePicker", { value: async () => [handle], configurable: true });
    const cancelled = async () => { disk.pickerCalls = (disk.pickerCalls ?? 0) + 1; throw new DOMException("The user aborted a request.", "AbortError"); };
    const pickCopy = async (opts) => {
      const st = Object.assign(store(new Uint8Array()), { name: opts?.suggestedName ?? "copy", hold: !!disk.holdCopies });
      copies.push(st);
      return fileHandle(st, st.name);
    };
    Object.defineProperty(window, "showSaveFilePicker", { get: () => (disk.cancelPicker ? cancelled : disk.offerCopy ? pickCopy : undefined), configurable: true });
  }, [name, Buffer.from(bytes).toString("base64")]);
  const page = await ctx.newPage();
  const problems = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("dialog", (d) => void d.accept());
  await page.goto(origin);
  await page.waitForSelector("#file-input", { state: "attached" });
  return { ctx, page, problems };
}

async function setCellE2e(page, ref, text) {
  await page.click(`.sheetedit-table input[aria-label="${ref}"]`);
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

const diskBytes = async (page) => new Uint8Array(Buffer.from(await page.evaluate(() => { let s = ""; for (const b of window.__disk.bytes) s += String.fromCharCode(b); return btoa(s); }), "base64"));
const isModified = (page) => page.locator("#dirty").evaluate((el) => el.classList.contains("is-modified"));

// The page goes away while a save is still writing (a closed tab, a killed app): the write never
// finished, so the edit must come back on the next start, as unsaved.
for (const c of cases) {
  if (!["txt", "md", "docx", "xlsx", "json"].includes(c.name) || (only && !only.includes(c.name))) continue;
  const marker = `MARK${Math.random().toString(36).slice(2, 8)}`;
  const a = await openAppWithDisk(c.file, await c.make(zip));
  try {
    await a.page.keyboard.press("ControlOrMeta+o");
    await c.ready(a.page);
    await c.edit(a.page, marker, { finish: true });
    await a.page.waitForTimeout(4500); // the recovery snapshot is written (binary ones wait 3 s)
    await snapshotStored(a.page);
    await a.page.evaluate(() => (window.__disk.hold = true));
    await a.page.keyboard.press("ControlOrMeta+s");
    await a.page.waitForFunction(() => window.__disk.waiting > 0, null, { timeout: 30_000 });
    await a.page.waitForTimeout(1000); // long enough for a snapshot dropped too early to be gone
    await a.page.reload();
    await c.ready(a.page);
    const shown = await c.shown(a.page, [marker, ...c.keeps]);
    if (!shown.includes(marker)) throw new Error("the edit was lost with the unfinished write");
    if (!(await isModified(a.page))) throw new Error("the recovered edit is marked saved");
    console.log(`ok   ${c.name.padEnd(6)} a save cut off by the page closing keeps the edit${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${c.name.padEnd(6)} save cut off: ${e.message.split("\n")[0]}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
  }
  await a.ctx.close();
}

// Hidden right after an edit (the app sent to the background, then killed): the snapshot is
// written on hiding, not 3 s later, so the edit comes back.
for (const c of cases) {
  if (!["docx", "xlsx"].includes(c.name) || (only && !only.includes(c.name))) continue;
  const src = path.join(work, `hidden-${c.file}`);
  fs.writeFileSync(src, await c.make(zip));
  const marker = `MARK${Math.random().toString(36).slice(2, 8)}`;
  const a = await openApp();
  try {
    await load(a.page, src);
    await c.ready(a.page);
    await c.edit(a.page, marker, { finish: true });
    await a.page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await a.page.waitForTimeout(1500); // under the 3 s a binary snapshot otherwise waits
    await a.page.reload();
    await c.ready(a.page);
    const shown = await c.shown(a.page, [marker, ...c.keeps]);
    if (!shown.includes(marker)) throw new Error("the edit made just before hiding was lost");
    console.log(`ok   ${c.name.padEnd(6)} an edit just before the app is hidden survives a kill`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${c.name.padEnd(6)} hidden then killed: ${e.message.split("\n")[0]}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
  }
  await a.ctx.close();
}

// An edit made while a save is still writing stays unsaved, and the next Save writes it.
for (const c of cases) {
  if (only && !only.includes(c.name)) continue;
  const first = `MARK${Math.random().toString(36).slice(2, 8)}`;
  const second = `MARK${Math.random().toString(36).slice(2, 8)}`;
  const a = await openAppWithDisk(c.file, await c.make(zip));
  try {
    await a.page.keyboard.press("ControlOrMeta+o");
    await c.ready(a.page);
    await c.edit(a.page, first, { finish: true });
    await a.page.waitForTimeout(300);
    await a.page.evaluate(() => (window.__disk.hold = true));
    await a.page.keyboard.press("ControlOrMeta+s");
    await a.page.waitForFunction(() => window.__disk.waiting > 0, null, { timeout: 30_000 });
    await c.edit(a.page, second, { finish: true });
    await a.page.waitForTimeout(300);
    await a.page.evaluate(() => window.__disk.release());
    await a.page.waitForFunction(() => window.__disk.writes === 1, null, { timeout: 30_000 });
    await a.page.waitForTimeout(500);
    const written = await c.read(await diskBytes(a.page), zip);
    if (!written.includes(first)) throw new Error("the first save lacks the edit made before it");
    if (!(await isModified(a.page))) throw new Error("the edit made during the write is marked saved");
    await a.page.keyboard.press("ControlOrMeta+s");
    await a.page.waitForFunction(() => window.__disk.writes === 2, null, { timeout: 30_000 });
    await a.page.waitForTimeout(300);
    const again = await c.read(await diskBytes(a.page), zip);
    if (!again.includes(second)) throw new Error("the second save lacks the edit made during the first");
    if (await isModified(a.page)) throw new Error("still marked unsaved after the second save");
    console.log(`ok   ${c.name.padEnd(6)} an edit made during a write stays unsaved, then saves${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${c.name.padEnd(6)} mid-write: ${e.message.split("\n")[0]}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
  }
  await a.ctx.close();
}

// Save pressed again while the first save is still writing: the last edit ends on disk, saved.
for (const c of cases) {
  if (only && !only.includes(c.name)) continue;
  const first = `MARK${Math.random().toString(36).slice(2, 8)}`;
  const second = `MARK${Math.random().toString(36).slice(2, 8)}`;
  const a = await openAppWithDisk(c.file, await c.make(zip));
  try {
    await a.page.keyboard.press("ControlOrMeta+o");
    await c.ready(a.page);
    await c.edit(a.page, first, { finish: true });
    await a.page.waitForTimeout(300);
    await a.page.evaluate(() => (window.__disk.hold = true));
    await a.page.keyboard.press("ControlOrMeta+s");
    await a.page.waitForFunction(() => window.__disk.waiting > 0, null, { timeout: 30_000 });
    await c.edit(a.page, second, { finish: true });
    await a.page.waitForTimeout(300);
    await a.page.keyboard.press("ControlOrMeta+s");
    await a.page.waitForTimeout(1500); // the second save serializes and reaches its own write, or waits
    await a.page.evaluate(() => window.__disk.release());
    await a.page.waitForFunction(() => window.__disk.waiting === 0, null, { timeout: 30_000 });
    // A queued save may still be writing; settle.
    await a.page.waitForTimeout(1500);
    await a.page.evaluate(() => window.__disk.release());
    await a.page.waitForTimeout(1000);
    const final = await c.read(await diskBytes(a.page), zip);
    if (!final.includes(second)) throw new Error(`the file on disk lacks the last edit (${await a.page.evaluate(() => window.__disk.writes)} writes)`);
    if (await isModified(a.page)) throw new Error("still marked unsaved after both saves ended");
    console.log(`ok   ${c.name.padEnd(6)} Save during a save writes the last edit${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${c.name.padEnd(6)} save during a save: ${e.message.split("\n")[0]}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
  }
  await a.ctx.close();
}

// A text entry of a zip, edited and saved back into the zip; an edit during that write stays unsaved.
if (!only || only.includes("zip")) {
  const txt = cases.find((c) => c.name === "txt");
  const info = '{\n  "a": 1\n}\n';
  const bundle = zipSync({ "notes.txt": strToU8(await txt.make(zip)), "data/info.json": strToU8(info) });
  const first = `MARK${Math.random().toString(36).slice(2, 8)}`;
  const second = `MARK${Math.random().toString(36).slice(2, 8)}`;
  const a = await openAppWithDisk("bundle.zip", bundle);
  const entries = async () => unzipSync(await diskBytes(a.page));
  try {
    await a.page.keyboard.press("ControlOrMeta+o");
    await a.page.locator(".ot-arc-row").filter({ has: a.page.locator('.ot-arc-name[title="notes.txt"]') }).getByRole("button", { name: "Open" }).click();
    await txt.ready(a.page);
    await txt.edit(a.page, first, { finish: true });
    await a.page.waitForTimeout(300);
    await a.page.evaluate(() => (window.__disk.hold = true));
    await a.page.keyboard.press("ControlOrMeta+s");
    await a.page.waitForFunction(() => window.__disk.waiting > 0, null, { timeout: 30_000 });
    await txt.edit(a.page, second, { finish: true });
    await a.page.waitForTimeout(300);
    await a.page.evaluate(() => window.__disk.release());
    await a.page.waitForFunction(() => window.__disk.writes === 1, null, { timeout: 30_000 });
    await a.page.waitForTimeout(500);
    let files = await entries();
    if (!strFromU8(files["notes.txt"]).includes(first)) throw new Error("the zip lacks the entry's edit");
    if (strFromU8(files["data/info.json"]) !== info) throw new Error("the other entry changed");
    if (!(await isModified(a.page))) throw new Error("the edit made during the write is marked saved");
    await a.page.keyboard.press("ControlOrMeta+s");
    await a.page.waitForFunction(() => window.__disk.writes === 2, null, { timeout: 30_000 });
    await a.page.waitForTimeout(300);
    files = await entries();
    if (!strFromU8(files["notes.txt"]).includes(second)) throw new Error("the second save lacks the later edit");
    if (await isModified(a.page)) throw new Error("still marked unsaved after the second save");
    await a.page.locator("#btn-back").click();
    await a.page.locator('.ot-arc-name[title="notes.txt"]').waitFor({ timeout: 15_000 });
    if (await a.page.locator("#btn-back").isVisible()) throw new Error("Back is still offered on the archive itself");
    console.log(`ok   zip    an entry saves into its zip, an edit during that write stays unsaved, and Back returns to the archive${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
  } catch (e) {
    failed++;
    console.log(`FAIL zip    entry: ${e.message.split("\n")[0]}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
  }
  await a.ctx.close();
}

// A write that fails says so and leaves the document unsaved and the file as it was; a dismissed
// save picker is no error and leaves the document unsaved too.
for (const c of cases) {
  if (only ? !only.includes(c.name) : !["txt", "docx", "xlsx", "pdf", "pptx"].includes(c.name)) continue;
  const mark = `MARK${Math.random().toString(36).slice(2, 8)}`;
  const original = await c.make(zip);
  const a = await openAppWithDisk(c.file, original);
  const toast = a.page.locator("#toast.error");
  try {
    await a.page.keyboard.press("ControlOrMeta+o");
    await c.ready(a.page);
    await c.edit(a.page, mark, { finish: true });
    await a.page.waitForTimeout(300);
    await a.page.evaluate(() => (window.__disk.fail = true));
    await a.page.keyboard.press("ControlOrMeta+s");
    await toast.waitFor({ timeout: 30_000 }).catch(() => { throw new Error("a failed write showed no error"); });
    if (!/storage space/.test(await toast.innerText())) throw new Error(`a full disk is not named: ${await toast.innerText()}`);
    if (!(await isModified(a.page))) throw new Error("a failed write marked the document saved");
    const untouched = await diskBytes(a.page);
    if (Buffer.compare(Buffer.from(untouched), Buffer.from(original)) !== 0) throw new Error("a failed write changed the file");
    await a.page.evaluate(() => (window.__disk.fail = false));
    await a.page.keyboard.press("ControlOrMeta+s");
    await a.page.waitForFunction(() => window.__disk.writes === 1, null, { timeout: 30_000 });
    await a.page.waitForTimeout(300);
    if (!(await c.read(await diskBytes(a.page), zip)).includes(mark)) throw new Error("the retry lacks the edit");
    if (await isModified(a.page)) throw new Error("still unsaved after the retry");
    console.log(`ok   ${c.name.padEnd(6)} a failed write says so, keeps the file and the edit; a retry saves`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${c.name.padEnd(6)} failed write: ${e.message.split("\n")[0]}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
  }
  await a.ctx.close();

  // The file went away: say so, and the next Save asks where to put it.
  if (c.name === "txt") {
    const g = await openAppWithDisk(c.file, original);
    try {
      await g.page.keyboard.press("ControlOrMeta+o");
      await c.ready(g.page);
      await c.edit(g.page, mark, { finish: true });
      await g.page.waitForTimeout(300);
      await g.page.evaluate(() => { window.__disk.fail = "NotFoundError"; window.__disk.cancelPicker = true; });
      await g.page.keyboard.press("ControlOrMeta+s");
      const gone = g.page.locator("#toast.error");
      await gone.waitFor({ timeout: 30_000 });
      if (!/moved or deleted/.test(await gone.innerText())) throw new Error(`a missing file is not named: ${await gone.innerText()}`);
      if (await g.page.evaluate(() => window.__disk.pickerCalls)) throw new Error("the first Save asked where, though the file had a place");
      await g.page.keyboard.press("ControlOrMeta+s");
      await g.page.waitForTimeout(1000);
      if ((await g.page.evaluate(() => window.__disk.pickerCalls)) !== 1) throw new Error("the next Save did not ask where to save");
      if (!(await isModified(g.page))) throw new Error("the document is marked saved");
      console.log(`ok   ${c.name.padEnd(6)} a missing file is named, and the next Save asks where`);
    } catch (e) {
      failed++;
      console.log(`FAIL ${c.name.padEnd(6)} missing file: ${e.message.split("\n")[0]}`);
    }
    await g.ctx.close();
  }

  // No file handle (an upload): Save asks where, and dismissing that is no error.
  const b = await openAppWithDisk(c.file, original);
  try {
    const src = path.join(work, `cancel-${c.file}`);
    fs.writeFileSync(src, original);
    await load(b.page, src);
    await c.ready(b.page);
    await c.edit(b.page, mark, { finish: true });
    await b.page.waitForTimeout(300);
    await b.page.evaluate(() => (window.__disk.cancelPicker = true));
    await b.page.keyboard.press("ControlOrMeta+s");
    await b.page.waitForTimeout(1500);
    if (await b.page.locator("#toast.error").count()) throw new Error(`dismissing the picker showed an error: ${await b.page.locator("#toast").innerText()}`);
    if (!(await isModified(b.page))) throw new Error("dismissing the picker marked the document saved");
    if (!(await c.shown(b.page, [mark, ...c.keeps])).includes(mark)) throw new Error("dismissing the picker lost the edit");
    console.log(`ok   ${c.name.padEnd(6)} a dismissed save picker is no error and keeps the edit unsaved`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${c.name.padEnd(6)} dismissed picker: ${e.message.split("\n")[0]}${b.problems.length ? `\n     ${b.problems.join("\n     ")}` : ""}`);
  }
  await b.ctx.close();
}

// PDF: typing on a selected text block edits it instead of picking the tool its letter stands for.
if (!only || only.includes("pdf")) {
  const c = cases.find((x) => x.name === "pdf");
  const src = path.join(work, `typing-${c.file}`);
  fs.writeFileSync(src, await c.make(zip));
  const word = `kMARK${Math.random().toString(36).slice(2, 8)}`;
  const a = await openApp();
  try {
    await load(a.page, src);
    await c.ready(a.page);
    await a.page.click('button[aria-label="Edit this PDF"]');
    const canvas = a.page.locator("canvas").first();
    const box = await canvas.boundingBox();
    await a.page.mouse.click(box.x + (150 / 612) * box.width, box.y + ((792 - 698) / 792) * box.height);
    await a.page.locator('button[aria-label="Edit text"]').waitFor(); // selected, not editing
    await a.page.keyboard.type(word);
    const area = a.page.locator("textarea.ot-pc-edit");
    if (!(await area.isVisible())) throw new Error("typing did not open the block");
    if (await a.page.locator(".ot-pcd").count()) throw new Error("typing opened a dialog (a tool shortcut)");
    const value = await area.inputValue();
    if (!value.startsWith("Opening paragraph") || !value.endsWith(word)) throw new Error(`the block reads ${JSON.stringify(value)}`);
    await a.page.click('.ot-pc-edit-bar button[aria-label="Done"]');
    await a.page.waitForTimeout(500);
    const content = await c.read(await save(a.page, path.join(work, `typing-saved-${c.file}`)), zip);
    if (!content.includes(word)) throw new Error("the saved PDF lacks the typed text");
    console.log(`ok   pdf    typing on a selected block edits it`);
  } catch (e) {
    failed++;
    console.log(`FAIL pdf    typing: ${e.message.split("\n")[0]}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
  }
  await a.ctx.close();
}

// A spreadsheet export (Excel 2003 XML) saves as a new .xlsx and leaves the original alone; an
// edit made while that copy is written stays on the original, unsaved, and the next Save carries it.
if (!only || only.includes("convert")) {
  const xlsx = cases.find((c) => c.name === "xlsx");
  const cell = (v) => (typeof v === "number" ? `<Cell><Data ss:Type="Number">${v}</Data></Cell>` : `<Cell><Data ss:Type="String">${v}</Data></Cell>`);
  const ssml = strToU8(
    `<?xml version="1.0"?>\n<?mso-application progid="Excel.Sheet"?>\n<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Budget"><Table>` +
      `<Row>${cell("Item")}${cell("Cost")}</Row><Row>${cell("Paper")}${cell(12)}</Row><Row>${cell("Ink")}${cell(30)}</Row>` +
      `<Row>${cell("Total")}<Cell ss:Formula="=SUM(R[-2]C:R[-1]C)"><Data ss:Type="Number">42</Data></Cell></Row></Table></Worksheet></Workbook>\n`,
  );
  const label = (page) => page.locator("#filename").innerText();
  for (const midWrite of [false, true]) {
    const first = `MARK${Math.random().toString(36).slice(2, 8)}`;
    const second = `MARK${Math.random().toString(36).slice(2, 8)}`;
    const a = await openAppWithDisk("budget.xml", ssml);
    const copy = async (n) => xlsx.read(new Uint8Array(Buffer.from(await a.page.evaluate((k) => { let s = ""; for (const b of window.__copies[k].bytes) s += String.fromCharCode(b); return btoa(s); }, n), "base64")), zip);
    try {
      await a.page.keyboard.press("ControlOrMeta+o");
      await xlsx.ready(a.page);
      await xlsx.edit(a.page, first);
      await a.page.waitForTimeout(300);
      await a.page.evaluate((hold) => { window.__disk.offerCopy = true; window.__disk.holdCopies = hold; }, midWrite);
      await a.page.keyboard.press("ControlOrMeta+s");
      if (midWrite) {
        await a.page.waitForFunction(() => window.__copies[0]?.waiting > 0, null, { timeout: 30_000 });
        await setCellE2e(a.page, "A6", second);
        await a.page.waitForTimeout(300);
        await a.page.evaluate(() => window.__copies[0].release());
      }
      await a.page.waitForFunction(() => window.__copies[0]?.writes === 1, null, { timeout: 30_000 });
      await a.page.waitForTimeout(1500);
      const written = await copy(0);
      if (!written.includes(first) || !/\b50\b/.test(written)) throw new Error(`the .xlsx lacks the edit or the new total: ${written.slice(0, 120)}`);
      if (Buffer.compare(Buffer.from(await diskBytes(a.page)), Buffer.from(ssml)) !== 0) throw new Error("the original export changed");
      if (!midWrite) {
        if (!/budget\.xlsx/.test(await label(a.page))) throw new Error(`the app did not move to the copy: ${await label(a.page)}`);
        if (await isModified(a.page)) throw new Error("the saved copy is marked unsaved");
        console.log(`ok   convert an Excel 2003 XML file saves as a new .xlsx and leaves the original`);
      } else {
        if (written.includes(second)) throw new Error("the copy has an edit made after it was taken");
        if (!/budget\.xml/.test(await label(a.page))) throw new Error(`the newer edit was replaced by the copy: ${await label(a.page)}`);
        if (!(await isModified(a.page))) throw new Error("the edit made during the write is marked saved");
        if (!(await xlsx.shown(a.page)).includes(second)) throw new Error("the edit made during the write is gone");
        await a.page.evaluate(() => (window.__disk.holdCopies = false));
        await a.page.keyboard.press("ControlOrMeta+s");
        await a.page.waitForFunction(() => window.__copies[1]?.writes === 1, null, { timeout: 30_000 });
        await a.page.waitForTimeout(1500);
        if (!(await copy(1)).includes(second)) throw new Error("the next Save lacks the later edit");
        console.log(`ok   convert an edit made while the .xlsx is written stays unsaved, and the next Save carries it`);
      }
    } catch (e) {
      failed++;
      console.log(`FAIL convert ${midWrite ? "mid-write" : "save"}: ${e.message.split("\n")[0]}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
    }
    await a.ctx.close();
  }
}

// A save that would leave part of the document out (a web page saved as .xls is written as a real
// workbook) asks first, and offers a copy: "Save a copy" writes a new file and leaves the original
// alone, "Save anyway" writes over it, and Escape writes nothing.
if (!only || only.includes("lossy")) {
  const xls = Buffer.from("<html><body><table><tr><td>Item</td><td>Cost</td></tr><tr><td>Paper</td><td>12</td></tr></table></body></html>\n");
  const xlsx = cases.find((c) => c.name === "xlsx");
  for (const choice of ["copy", "anyway", "cancel"]) {
    const a = await openAppWithDisk("report.xls", xls);
    try {
      await a.page.keyboard.press("ControlOrMeta+o");
      await xlsx.ready(a.page);
      await setCellE2e(a.page, "A30", `MARK${choice}`);
      await a.page.waitForTimeout(300);
      await a.page.evaluate(() => (window.__disk.offerCopy = true));
      await a.page.keyboard.press("ControlOrMeta+s");
      const card = await a.page.waitForSelector(".choice-dialog .modal-card", { timeout: 30_000 });
      if (!/\.xls/i.test(await card.innerText())) throw new Error(`the warning does not say what is left out: ${(await card.innerText()).slice(0, 160)}`);
      if (choice === "copy") await a.page.click(".choice-dialog .btn-primary");
      else if (choice === "anyway") await a.page.click(".choice-dialog .btn:not(.btn-primary)");
      else await a.page.keyboard.press("Escape");
      await a.page.waitForTimeout(2500);
      const copies = await a.page.evaluate(() => window.__copies.map((c) => c.writes));
      const writes = await a.page.evaluate(() => window.__disk.writes);
      if (choice === "copy") {
        if (copies.join() !== "1" || writes !== 0) throw new Error(`copy: ${copies.join()} copies written, ${writes} writes to the original`);
        if (Buffer.compare(Buffer.from(await diskBytes(a.page)), xls) !== 0) throw new Error("the original changed");
        if (await isModified(a.page)) throw new Error("the saved copy is marked unsaved");
      } else if (choice === "anyway") {
        if (copies.length || writes !== 1) throw new Error(`anyway: ${copies.length} copies, ${writes} writes to the original`);
        if (await isModified(a.page)) throw new Error("marked unsaved after saving");
      } else {
        if (copies.length || writes !== 0) throw new Error(`cancel: ${copies.length} copies, ${writes} writes`);
        if (!(await isModified(a.page))) throw new Error("the edit lost its unsaved mark");
      }
      console.log(`ok   lossy ${choice === "copy" ? "Save a copy writes a new file and leaves the original" : choice === "anyway" ? "Save anyway writes over the original" : "Escape writes nothing and keeps the edit unsaved"}`);
    } catch (e) {
      failed++;
      console.log(`FAIL lossy ${choice}: ${e.message.split("\n")[0]}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
    }
    await a.ctx.close();
  }
}

// Back in the window after another app changed the file: an unedited document is read again in
// place; an edited one is pointed out once and keeps its edits (Save asks before writing over).
if (!only || only.includes("returned")) {
  const txt = cases.find((c) => c.name === "txt");
  const theirs = "Written by another app\nsecond line\n";
  for (const edited of [false, true]) {
    const a = await openAppWithDisk("notes.txt", await txt.make(zip));
    const notices = [];
    a.page.on("console", (m) => { if (/Save will ask/.test(m.text())) notices.push(m.text()); });
    try {
      await a.page.keyboard.press("ControlOrMeta+o");
      await txt.ready(a.page);
      await a.page.waitForTimeout(500); // the stamp taken at open
      if (edited) await txt.edit(a.page, "MARKmine");
      const back = async () => {
        await a.page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await a.page.waitForTimeout(1500);
      };
      await back(); // nothing changed yet: nothing happens
      if (notices.length || (await a.page.$(".choice-dialog"))) throw new Error("a return with nothing changed did something");
      await a.page.evaluate((text) => {
        window.__disk.offerCopy = true;
        window.__disk.bytes = new TextEncoder().encode(text);
        window.__disk.modified += 5000;
      }, theirs);
      await back();
      const shown = await a.page.evaluate(() => document.querySelector(".cm-content")?.innerText ?? "");
      if (!edited) {
        if (!shown.includes("Written by another app")) throw new Error(`not read again: ${shown.slice(0, 80)}`);
        const kept = await a.page.evaluate(() => document.querySelector("#btn-docs .doc-count")?.textContent?.trim() || "0");
        if (kept !== "0") throw new Error(`the old version was kept in Previous documents (${kept})`);
        if (await isModified(a.page)) throw new Error("the document read again is marked unsaved");
        const status = await a.page.evaluate(() => document.getElementById("status-text")?.textContent ?? "");
        if (!/read again/.test(status)) throw new Error(`the status does not say so: ${status}`);
        // Saved after that: no question, the version read is ours now.
        await txt.edit(a.page, "MARKafter");
        await a.page.keyboard.press("ControlOrMeta+s");
        await a.page.waitForFunction(() => window.__disk.writes === 1, null, { timeout: 30_000 });
        if (await a.page.$(".choice-dialog")) throw new Error("Save asked after the document was read again");
      } else {
        if (!shown.includes("MARKmine") || shown.includes("Written by another app")) throw new Error("the edited document was replaced");
        if (notices.length !== 1) throw new Error(`${notices.length} notices instead of one`);
        await back();
        if (notices.length !== 1) throw new Error("the notice came again for the same change");
        await a.page.keyboard.press("ControlOrMeta+s");
        await a.page.waitForSelector(".choice-dialog .modal-card", { timeout: 30_000 });
        await a.page.keyboard.press("Escape");
      }
      console.log(`ok   returned ${edited ? "an edited document is pointed out once, keeps its edits, and Save asks" : "an unedited document is read again in place, and saves without asking"}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
    } catch (e) {
      failed++;
      console.log(`FAIL returned ${edited ? "edited" : "unedited"}: ${e.message.split("\n")[0]}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
    }
    await a.ctx.close();
  }
}

// A file another app changed since it was opened (a sync client, another editor): Save asks
// before writing over it. "Save a copy" leaves it alone, "Overwrite" replaces it, and Cancel or
// Escape write nothing. A file nobody else touched saves without asking.
if (!only || only.includes("changed")) {
  const txt = cases.find((c) => c.name === "txt");
  const theirs = "Changed by another app\n";
  for (const choice of ["copy", "overwrite", "cancel", "escape"]) {
    const a = await openAppWithDisk("notes.txt", await txt.make(zip));
    try {
      await a.page.keyboard.press("ControlOrMeta+o");
      await txt.ready(a.page);
      await a.page.waitForTimeout(500); // the stamp taken at open
      await txt.edit(a.page, `MARK${choice}`);
      await a.page.evaluate((text) => {
        window.__disk.offerCopy = true;
        window.__disk.bytes = new TextEncoder().encode(text);
        window.__disk.modified += 5000;
      }, theirs);
      await a.page.keyboard.press("ControlOrMeta+s");
      const card = await a.page.waitForSelector(".choice-dialog .modal-card", { timeout: 30_000 });
      const said = await card.innerText();
      if (!/notes\.txt/.test(said) || !/another app/i.test(said)) throw new Error(`the question does not name the file: ${said.slice(0, 160)}`);
      if (!(await a.page.evaluate(() => document.activeElement?.classList.contains("btn-primary")))) throw new Error("focus is not on Save a copy");
      if (choice === "copy") await a.page.keyboard.press("Enter");
      else if (choice === "overwrite") await a.page.click(".choice-dialog button:has-text('Overwrite')");
      else if (choice === "cancel") await a.page.click(".choice-dialog button:has-text('Cancel')");
      else await a.page.keyboard.press("Escape");
      await a.page.waitForTimeout(2000);
      if (await a.page.$(".choice-dialog")) throw new Error("the question stayed open");
      const copies = await a.page.evaluate(() => window.__copies.map((c) => new TextDecoder().decode(c.bytes)));
      const writes = await a.page.evaluate(() => window.__disk.writes);
      const onDisk = new TextDecoder().decode(await diskBytes(a.page));
      if (choice === "copy") {
        if (copies.length !== 1 || !copies[0].includes("MARKcopy") || writes !== 0) throw new Error(`copy: ${copies.length} copies, ${writes} writes to the original`);
        if (onDisk !== theirs) throw new Error("the other app's version was written over");
        if (await isModified(a.page)) throw new Error("the saved copy is marked unsaved");
      } else if (choice === "overwrite") {
        if (copies.length || writes !== 1 || !onDisk.includes("MARKoverwrite")) throw new Error(`overwrite: ${copies.length} copies, ${writes} writes`);
        if (await isModified(a.page)) throw new Error("marked unsaved after saving");
        // Our own write is the version compared with now: the next Save does not ask.
        await txt.edit(a.page, "MARKagain");
        await a.page.keyboard.press("ControlOrMeta+s");
        await a.page.waitForFunction(() => window.__disk.writes === 2, null, { timeout: 30_000 });
        if (await a.page.$(".choice-dialog")) throw new Error("asked again after our own save");
      } else {
        if (copies.length || writes !== 0 || onDisk !== theirs) throw new Error(`${choice}: ${copies.length} copies, ${writes} writes`);
        if (!(await isModified(a.page))) throw new Error("the edit lost its unsaved mark");
      }
      console.log(`ok   changed ${{ copy: "Save a copy writes a new file and leaves the other app's version", overwrite: "Overwrite writes over it, and the next Save does not ask", cancel: "Cancel writes nothing and keeps the edit unsaved", escape: "Escape writes nothing and keeps the edit unsaved" }[choice]}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
    } catch (e) {
      failed++;
      console.log(`FAIL changed ${choice}: ${e.message.split("\n")[0]}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
    }
    await a.ctx.close();
  }
}

// Large files. A CSV whose Sheet view would need more memory than the device can spare asks
// first; one that only might is remembered while it opens, and a crash during it is offered
// the Text view at the next start. A log past the old 64 MiB limit opens as text, not hex.
if (!only || only.includes("large")) {
  const rows = (n) => "id;item;price\n" + "12345;Paper;12.50\n".repeat(n);
  const big = path.join(work, "big.csv");
  const mid = path.join(work, "mid.csv");
  fs.writeFileSync(big, rows(260_000)); // 4.7 MB: about 42 MB in Sheet, over a 32 MB budget
  fs.writeFileSync(mid, rows(130_000)); // 2.3 MB: about 21 MB, over half of it
  const MARKER = "omnitext:heavyOpen";
  // A device reporting 0.25 GB gets a 32 MB budget, so small files stand in for huge ones.
  const lowMemory = async () => {
    const a = await openApp();
    await a.ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, "deviceMemory", { get: () => 0.25, configurable: true }));
    await a.page.reload();
    await a.page.waitForSelector("#file-input", { state: "attached" });
    return a;
  };
  const opened = async (page, name) => {
    await page.waitForFunction((n) => document.getElementById("filename")?.textContent === n, name, { timeout: 60_000 });
    await page.waitForTimeout(500);
    return page.locator("#view-label").innerText();
  };
  const dialog = (page) => page.waitForSelector(".choice-dialog .modal-card", { timeout: 30_000 });
  const step = async (label, run) => {
    const a = await lowMemory();
    try {
      await run(a.page);
      console.log(`ok   large ${label}`);
    } catch (e) {
      failed++;
      console.log(`FAIL large ${label}: ${e.message.split("\n")[0]}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
    }
    await a.ctx.close();
  };
  await step("a CSV too big for the Sheet view asks first and opens as text by default", async (page) => {
    await load(page, big);
    const card = await dialog(page);
    if (!(await card.innerText()).includes("big.csv")) throw new Error("the question does not name the file");
    await page.click(".choice-dialog .btn-primary");
    if ((await opened(page, "big.csv")) !== "Text") throw new Error("not opened in the Text view");
  });
  await step("the person can still open it in the Sheet view", async (page) => {
    await load(page, big);
    await dialog(page);
    await page.click(".choice-dialog .btn:not(.btn-primary)");
    if ((await opened(page, "big.csv")) !== "Sheet") throw new Error("not opened in the Sheet view");
  });
  await step("a CSV that only might be too big opens in Sheet, marked until it settles", async (page) => {
    await load(page, mid);
    if ((await opened(page, "mid.csv")) !== "Sheet") throw new Error("not opened in the Sheet view");
    if (await page.locator(".choice-dialog").count()) throw new Error("it asked");
    if (!(await page.evaluate((k) => localStorage.getItem(k), MARKER))) throw new Error("no marker while it opens");
    await page.waitForFunction((k) => !localStorage.getItem(k), MARKER, { timeout: 20_000 });
  });
  await step("after a crash opening it, the next start offers the Text view, used once", async (page) => {
    await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ name: "big.csv", size: 4_680_000, editorId: "sheet" })), MARKER);
    await page.reload();
    const card = await dialog(page);
    const said = await card.innerText();
    if (!said.includes("big.csv") || !said.includes("Sheet")) throw new Error(`the popup does not name the file and view: ${said.slice(0, 120)}`);
    await page.click(".choice-dialog .btn-primary");
    await load(page, big);
    if ((await opened(page, "big.csv")) !== "Text") throw new Error("the choice was not applied");
    if (await page.locator(".choice-dialog").count()) throw new Error("it asked again right after the popup");
    await load(page, big);
    await dialog(page);
  });
  await step("a 70 MiB log opens as text", async (page) => {
    const log = path.join(work, "huge.log");
    const line = "2026-12-19T09:00:00.123Z INFO  [worker-07] request handled status=200\n";
    const fd = fs.openSync(log, "w");
    const chunk = line.repeat(10_000);
    for (let i = 0; i < Math.ceil((70 * 1024 * 1024) / chunk.length); i++) fs.writeSync(fd, chunk);
    fs.closeSync(fd);
    await load(page, log);
    if ((await opened(page, "huge.log")) !== "Text") throw new Error("not opened as text");
    await page.click(".cm-content");
    await page.keyboard.press("ControlOrMeta+End");
    await page.waitForTimeout(500);
    if (!(await page.locator(".cm-content").innerText()).includes("status=200")) throw new Error("the end of the log is not shown");
    fs.rmSync(log);
  });
  await step("a log past 500 MiB is edited in place of its lines, and saved from the file and the edits", async (page) => {
    const log = path.join(work, "giant.log");
    const line = "2026-12-19T09:00:00.123Z INFO  [worker-07] request handled status=200\n";
    const fd = fs.openSync(log, "w");
    const chunk = Buffer.from(line.repeat(20_000));
    const chunks = Math.ceil((510 * 1024 * 1024) / chunk.length);
    for (let i = 0; i < chunks; i++) fs.writeSync(fd, chunk);
    fs.writeSync(fd, "the last line\n");
    fs.closeSync(fd);
    const size = fs.statSync(log).size;
    await load(page, log);
    await page.waitForFunction(() => document.querySelector(".ot-lt-note")?.hidden, null, { timeout: 120_000 });
    // A tap opens the editor with the caret where it landed: here, the start of line 2.
    await page.click(".ot-lt-line[data-line='1'] .ot-lt-text", { position: { x: 1, y: 4 } });
    await page.keyboard.type("XYZ"); // typed straight on: the letters wait for the editor
    await page.waitForSelector(".ot-lt-edit .cm-content");
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+End");
    await page.locator(".ot-lt-line", { hasText: "the last line" }).click();
    await page.waitForSelector(".ot-lt-edit .cm-content");
    await page.keyboard.press("End");
    await page.keyboard.type(" edited");
    await page.keyboard.press("Escape");
    // The standard bar: search opens the find bar, the slider sizes the text.
    await page.click(".cm-statusbar .cm-statusbar-btn");
    if (!(await page.locator(".ot-lt-bar input").isVisible())) throw new Error("search did not open the find bar");
    // Just above the search button, as in the code editor, not at the top.
    const below = await page.evaluate(() => document.querySelector(".ot-lt-bar").getBoundingClientRect().top >= document.querySelector(".ot-lt-scroll").getBoundingClientRect().bottom - 1);
    if (!below) throw new Error("the find bar is not under the text");
    await page.keyboard.press("Escape");
    const rowHeight = () => page.evaluate(() => document.querySelector(".ot-lt-line")?.getBoundingClientRect().height ?? 0);
    const before = await rowHeight();
    const textSize = (v) => page.evaluate((v) => {
      const r = document.querySelector(".cm-statusbar input[type=range]");
      r.value = String(v);
      r.dispatchEvent(new Event("input"));
      r.dispatchEvent(new Event("change"));
    }, v);
    await textSize(200);
    const bigger = await rowHeight();
    await textSize(100);
    if (!(bigger > before * 1.8)) throw new Error(`text size: rows ${before}px, then ${bigger}px at 200%`);
    // Scrolling the editor past its open lines moves on to the next ones.
    await page.keyboard.press("ControlOrMeta+Home");
    await page.click(".ot-lt-line[data-line='4'] .ot-lt-text", { position: { x: 1, y: 4 } });
    await page.waitForSelector(".ot-lt-edit .cm-content");
    for (let i = 0; i < 4; i++) {
      await page.evaluate(() => { const sc = document.querySelector(".ot-lt-edit .cm-scroller"); sc.scrollTop = sc.scrollHeight; });
      await page.waitForTimeout(400);
    }
    const last = await page.evaluate(() => Math.max(...[...document.querySelectorAll(".ot-lt-edit .cm-lineNumbers .cm-gutterElement")].map((e) => Number(e.textContent) || 0)));
    if (last < 1500) throw new Error(`the editor stopped at line ${last}`);
    await page.keyboard.press("Escape");
    // Kept while another file is open, it comes back with its edits.
    const small = path.join(work, "small.txt");
    fs.writeFileSync(small, "a small file\n");
    await load(page, small);
    await opened(page, "small.txt");
    await page.click("#btn-docs");
    await page.locator(".doc-pop .doc-pick", { hasText: "giant.log" }).click();
    await page.waitForFunction(() => document.getElementById("filename")?.textContent === "giant.log" && document.querySelector(".ot-lt-note")?.hidden && document.querySelector(".ot-lt-line"), null, { timeout: 120_000 });
    await page.click(".ot-lt-scroll");
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.keyboard.press("ControlOrMeta+s")]);
    const saved = path.join(work, "giant.saved.log");
    await dl.saveAs(saved);
    const got = fs.statSync(saved).size;
    if (got !== size + 10) throw new Error(`saved ${got} bytes, not ${size + 10}`);
    const head = Buffer.alloc(line.length * 2 + 3);
    const sfd = fs.openSync(saved, "r");
    fs.readSync(sfd, head, 0, head.length, 0);
    const tail = Buffer.alloc(40);
    fs.readSync(sfd, tail, 0, 40, got - 40);
    fs.closeSync(sfd);
    if (head.toString() !== line + "XYZ" + line) throw new Error(`the first lines are wrong: ${JSON.stringify(head.toString().slice(0, 160))}`);
    if (!tail.toString().endsWith("the last line edited\n")) throw new Error(`the end is wrong: ${JSON.stringify(tail.toString())}`);
    if (await page.evaluate(() => document.getElementById("dirty")?.classList.contains("is-modified"))) throw new Error("still marked unsaved");
    fs.rmSync(log);
    fs.rmSync(saved);
    fs.rmSync(small);
  });
  await step("after a crash, the edits to a log past 500 MiB come back over the same file", async (page) => {
    // A real file handle, from the browser's private storage, so the recovery copy can point back to it.
    await page.evaluate(async () => {
      const h = await (await navigator.storage.getDirectory()).getFileHandle("recover.log", { create: true });
      const w = await h.createWritable();
      const chunk = new TextEncoder().encode("2026-12-19T09:00:00.123Z INFO  [worker-07] request handled status=200\n".repeat(20_000));
      for (let i = 0; i < Math.ceil((510 * 1024 * 1024) / chunk.length); i++) await w.write(chunk);
      await w.close();
      Object.defineProperty(window, "showOpenFilePicker", { value: async () => [h], configurable: true });
    });
    await page.keyboard.press("ControlOrMeta+o");
    await page.waitForFunction(() => document.querySelector(".ot-lt-note")?.hidden && document.querySelector(".ot-lt-line"), null, { timeout: 120_000 });
    await page.click(".ot-lt-line[data-line='2'] .ot-lt-text", { position: { x: 1, y: 4 } });
    await page.keyboard.type("KEEP ME ");
    await page.waitForSelector(".ot-lt-edit .cm-content");
    await page.keyboard.press("Escape");
    const stored = async () => page.evaluate(async () => {
      const db = await new Promise((ok) => { const r = indexedDB.open("omnitext"); r.onsuccess = () => ok(r.result); });
      const all = await new Promise((ok) => { const q = db.transaction("documents").objectStore("documents").getAll(); q.onsuccess = () => ok(q.result); });
      return all.find((d) => d.edits) ?? null;
    });
    let snap = null;
    for (let i = 0; i < 40 && !snap; i++) { await page.waitForTimeout(500); snap = await stored(); }
    if (!snap) throw new Error("no recovery copy of the edits");
    if (snap.bytes) throw new Error("the recovery copy holds the file");
    await page.reload();
    await page.waitForFunction(() => document.querySelector(".ot-lt-note")?.hidden && document.querySelector(".ot-lt-line"), null, { timeout: 120_000 });
    await page.waitForTimeout(300);
    const shown = await page.evaluate(() => document.querySelector(".ot-lt-line[data-line='2'] .ot-lt-text")?.textContent ?? "");
    if (!shown.startsWith("KEEP ME 2026")) throw new Error(`the edit did not come back: ${shown.slice(0, 40)}`);
    if (!(await page.evaluate(() => document.getElementById("dirty")?.classList.contains("is-modified")))) throw new Error("not marked unsaved");
    await page.evaluate(async () => (await navigator.storage.getDirectory()).removeEntry("recover.log")).catch(() => {});
  });
  await step("a 40 MiB log in a zip is unpacked to a temporary file, not into memory", async (page) => {
    const arc = path.join(work, "logs.zip");
    const line = "2026-12-19T09:00:00.123Z INFO  [worker-07] request handled status=200\n";
    const body = strToU8(line.repeat(Math.ceil((40 * 1024 * 1024) / line.length)) + "the last line\n");
    fs.writeFileSync(arc, zipSync({ "logs/app.log": body, "readme.txt": strToU8("hi") }));
    await load(page, arc);
    const row = page.locator(".ot-arc-row", { hasText: "app.log" });
    await row.waitFor();
    // Note the temporary files made: each is deleted once the editor holds the text.
    await page.evaluate(() => {
      const make = FileSystemDirectoryHandle.prototype.getFileHandle;
      window.__spooled = [];
      FileSystemDirectoryHandle.prototype.getFileHandle = async function (name, opts) {
        const h = await make.call(this, name, opts);
        if (opts?.create) window.__spooled.push(h);
        return h;
      };
    });
    await row.locator("button").first().click();
    if ((await opened(page, "app.log")) !== "Text") throw new Error("not opened as text");
    const spooled = await page.evaluate(() => window.__spooled.length);
    if (spooled !== 1) throw new Error(`${spooled} temporary files made, not 1`);
    await page.click(".cm-content");
    await page.keyboard.press("ControlOrMeta+End");
    await page.waitForTimeout(500);
    if (!(await page.locator(".cm-content").innerText()).includes("the last line")) throw new Error("the end of the log is not shown");
    fs.rmSync(arc);
  });
}

// A file locked with a password: asked for, kept out of storage while open, and locked again on save.
const { encryptOoxml } = await import("../../src/formats/locked/ooxml.ts");
const { lockedFile } = await import("../../src/formats/locked/index.ts");
const fixtures = new URL("../../src/formats/locked/__fixtures__/", import.meta.url).pathname;
const locked = [
  // Locked here (Agile encryption), with a throwaway test password.
  ...cases.filter((c) => /^(docx|xlsx)$/.test(c.name)).map((c) => ({ c, password: "e2e-test-only", bytes: async () => encryptOoxml(await c.make(zip), "e2e-test-only") })),
  // Locked by LibreOffice (Office Standard and ODF encryption); see locked.test.ts.
  ...["docx", "odt"].map((ext) => {
    const c = cases.find((k) => k.name === ext);
    return { c: { ...c, file: `lo.${ext}`, keeps: ["Secret text line one."] }, password: "open sesame", bytes: async () => fs.readFileSync(`${fixtures}doc.${ext}`) };
  }),
  { c: { ...cases.find((k) => k.name === "pptx"), file: "lo.pptx" }, password: "open sesame", bytes: async () => fs.readFileSync(`${fixtures}pres.pptx`) },
];
for (const { c, password: PASSWORD, bytes } of locked) {
  if (only && !only.includes(c.name)) continue;
  const src = path.join(work, `locked-${c.file}`);
  fs.writeFileSync(src, await bytes());
  const marker = `MARK${Math.random().toString(36).slice(2, 8)}`;
  const a = await openApp();
  try {
    await load(a.page, src);
    const field = a.page.locator("form.modal-card input[type=password]");
    await field.fill("not the password");
    await field.press("Enter");
    await a.page.locator(".ot-pw-err:not([hidden])").waitFor();
    await a.page.locator("form.modal-card input[type=password]").fill(PASSWORD);
    await a.page.locator("form.modal-card input[type=password]").press("Enter");
    await c.ready(a.page);
    await c.edit(a.page, marker);
    await a.page.waitForTimeout(4500); // past the binary autosave delay
    // Another tab runs crash recovery: an unlocked file must have left nothing to recover.
    const second = await a.ctx.newPage();
    await second.goto(origin);
    await second.waitForTimeout(3000);
    const leaked = await second.evaluate((name) => document.getElementById("filename")?.textContent === name, path.basename(src));
    await second.close();
    if (leaked) throw new Error("the unlocked document was stored for recovery");
    const saved = await save(a.page, path.join(work, `locked-saved-${c.file}`));
    const lock = lockedFile(saved);
    if (!lock) throw new Error("the saved file is not locked");
    const content = await c.read((await lock.unlock(PASSWORD)).bytes, zip);
    if (!content.includes(marker)) throw new Error("the saved file lacks the edit");
    for (const keep of c.keeps) if (!content.includes(keep)) throw new Error(`the saved file lost "${keep}"`);
    console.log(`ok   ${c.name.padEnd(6)} locked ${c.file}: wrong password refused, not stored, saved locked`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${c.name.padEnd(6)} locked ${c.file}: ${e.message.split("\n")[0]}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
  }
  await a.ctx.close();
}

// Saving an untouched document writes back exactly the bytes it came from.
for (const c of cases) {
  if (only && !only.includes(c.name)) continue;
  const src = path.join(work, `pristine-${c.file}`);
  const original = await c.make(zip);
  fs.writeFileSync(src, original);
  const a = await openApp();
  try {
    await load(a.page, src);
    await c.ready(a.page);
    await a.page.waitForTimeout(500);
    const saved = await save(a.page, path.join(work, `pristine-saved-${c.file}`));
    const same = Buffer.from(saved).equals(Buffer.from(original));
    if (!same) throw new Error(`${saved.length} bytes written for ${original.length}, not the same`);
    console.log(`ok   ${c.name.padEnd(6)} untouched save is byte-identical`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${c.name.padEnd(6)} untouched save: ${e.message}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
  }
  await a.ctx.close();
}

// More formats, only opened and saved: the same bytes must come back.
for (const [file, content] of only ? [] : pristine) {
  const src = path.join(work, `p-${file}`);
  const original = typeof content === "string" ? Buffer.from(content) : Buffer.from(content);
  fs.writeFileSync(src, original);
  const a = await openApp();
  try {
    await load(a.page, src);
    await a.page.waitForFunction((name) => document.getElementById("filename")?.textContent === name, path.basename(src));
    await a.page.waitForTimeout(2500); // the editor settles: a late normalisation would show here
    if (await a.page.locator("#btn-save").isHidden()) {
      console.log(`skip ${file.padEnd(14)} opens read-only`);
    } else {
      const saved = await save(a.page, path.join(work, `p-saved-${file}`));
      if (!Buffer.from(saved).equals(original)) throw new Error(`${saved.length} bytes written for ${original.length}, not the same`);
      const editor = await a.page.evaluate(() => document.getElementById("view-label")?.textContent?.trim() ?? "");
      console.log(`ok   ${file.padEnd(14)} untouched save is byte-identical (${editor})`);
    }
  } catch (e) {
    failed++;
    console.log(`FAIL ${file.padEnd(14)} untouched save: ${e.message.split("\n")[0]}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
  }
  await a.ctx.close();
}

// Offline: visit once online, then with the network gone reload and open, edit and save each
// case. The PDF and slide engines are cached on first use only (scripts/sw-lib.mjs), so not here.
if ((!only || only.includes("offline")) && fs.existsSync(path.join(dist, "sw.js"))) {
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1200, height: 900 } });
  await ctx.addInitScript(() => {
    Object.defineProperty(window, "showSaveFilePicker", { value: undefined, configurable: true });
    Object.defineProperty(window, "showOpenFilePicker", { value: undefined, configurable: true });
  });
  const page = await ctx.newPage();
  const problems = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("dialog", (d) => void d.accept());
  const done = [];
  try {
    await page.goto(origin);
    await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 120_000 });
    await ctx.setOffline(true);
    for (const c of cases) {
      if (/pdf|pptx/.test(c.name)) continue;
      const src = path.join(work, `offline-${c.file}`);
      fs.writeFileSync(src, await c.make(zip));
      await page.reload();
      await page.waitForSelector("#file-input", { state: "attached" });
      await load(page, src);
      await c.ready(page);
      const marker = `OFF${Math.random().toString(36).slice(2, 8)}`;
      await c.edit(page, marker);
      await page.waitForTimeout(300);
      const content = await c.read(await save(page, path.join(work, `offline-saved-${c.file}`)), zip);
      if (!content.includes(marker)) throw new Error(`${c.name}: the file saved offline lacks the edit`);
      done.push(c.name);
    }
    // A PDF before its engine was ever fetched: the reason is the connection, not the file.
    const pdf = cases.find((c) => c.name === "pdf");
    const pdfSrc = path.join(work, `offline-${pdf.file}`);
    fs.writeFileSync(pdfSrc, await pdf.make(zip));
    await page.reload();
    await page.waitForSelector("#file-input", { state: "attached" });
    await load(page, pdfSrc);
    await page.waitForSelector(".ot-pc-msg:has-text('Connect once')", { timeout: 30_000 });
    console.log(`ok   offline ${done.length} formats opened, edited and saved with no network; a PDF says to connect once${problems.length ? `\n     ${problems.join("\n     ")}` : ""}`);
  } catch (e) {
    failed++;
    console.log(`FAIL offline after ${done.join(", ") || "none"}: ${e.message.split("\n")[0]}${problems.length ? `\n     ${problems.join("\n     ")}` : ""}`);
  }
  await ctx.close();
}

// A phone: tap low in a long document, then the window shrinks by a keyboard's height (what Android
// does when it opens): the caret must stay in sight. Then a two-finger pinch zooms each editor, never
// the page, and on slides selects nothing. Measured on a moto g85 first (the plan, items 138 and 145).
if (!only || only.includes("phone")) {
  const words = "the quick brown fox jumps over the lazy dog again and again to fill a line";
  const para = (i) => `<w:p><w:r><w:t>Paragraph ${i}: ${words}.</w:t></w:r></w:p>`;
  const tc = (sec) => `00:${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")},000`;
  const longFiles = {
    "kb-text.txt": Array.from({ length: 300 }, (_, i) => `Line ${i}: ${words}`).join("\n") + "\n",
    "kb-notes.md": "# Notes\n\n" + Array.from({ length: 120 }, (_, i) => `Paragraph ${i}: ${words}.`).join("\n\n") + "\n",
    "kb-page.html": "<!doctype html><html><head><meta charset=utf-8><title>Page</title></head><body>\n" + Array.from({ length: 100 }, (_, i) => `<p>Paragraph ${i}: ${words}.</p>`).join("\n") + "\n</body></html>\n",
    "kb-data.json": JSON.stringify({ items: Array.from({ length: 150 }, (_, i) => ({ id: i, note: words })) }, null, 2) + "\n",
    "kb-table.csv": "id,item,note\n" + Array.from({ length: 200 }, (_, i) => `${i},Item ${i},${words}`).join("\n") + "\n",
    "kb-subs.srt": Array.from({ length: 80 }, (_, i) => `${i + 1}\n${tc(i * 4)} --> ${tc(i * 4 + 3)}\nCue ${i}: ${words}\n`).join("\n"),
    "kb-letter.docx": zipSync({
      "[Content_Types].xml": strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
      "_rels/.rels": strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
      "word/document.xml": strToU8(`<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${Array.from({ length: 80 }, (_, i) => para(i)).join("")}</w:body></w:document>`),
    }),
  };
  const phone = async () => {
    const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 412, height: 869 }, deviceScaleFactor: 2.5, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    const problems = [];
    page.on("pageerror", (e) => problems.push(e.message));
    await page.goto(origin);
    await page.waitForSelector("#file-input", { state: "attached" });
    return { ctx, page, problems };
  };
  // The caret's box, the room above the keyboard and any bottom bar, and what lies on the caret.
  const caretView = (page) => page.evaluate(() => {
    const a = document.activeElement;
    let r = document.querySelector(".cm-focused .cm-cursor")?.getBoundingClientRect() ?? null;
    if (!r && a && /^(INPUT|TEXTAREA)$/.test(a.tagName)) r = a.getBoundingClientRect();
    if (!r && a?.isContentEditable) {
      const s = getSelection();
      if (s?.rangeCount) {
        const rr = s.getRangeAt(0).getClientRects();
        r = rr.length ? rr[rr.length - 1] : null;
        if (!r || !r.height) r = (s.focusNode?.nodeType === 1 ? s.focusNode : s.focusNode?.parentElement)?.getBoundingClientRect() ?? null;
      }
    }
    const bars = [...document.querySelectorAll("#statusbar, [class*=bottombar]")].filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect().top).filter((t) => t > innerHeight / 2);
    const room = Math.min(visualViewport.height, ...bars);
    return r && r.height ? { top: Math.round(r.top), bottom: Math.round(r.bottom), room: Math.round(room), active: a?.tagName } : { active: a?.tagName ?? null };
  });
  for (const [name, content] of Object.entries(longFiles)) {
    const src = path.join(work, name);
    fs.writeFileSync(src, content);
    const a = await phone();
    try {
      await load(a.page, src);
      await a.page.waitForFunction((n) => document.getElementById("filename")?.textContent === n, name);
      await a.page.waitForTimeout(2500);
      const at = await a.page.evaluate(() => {
        const ed = document.getElementById("editor").getBoundingClientRect();
        const bars = [...document.querySelectorAll("#statusbar, [class*=bottombar]")].filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect().top).filter((t) => t > innerHeight / 2);
        return { x: Math.round(innerWidth / 2), y: Math.round(ed.top + (Math.min(ed.bottom, ...bars) - ed.top) * 0.78) };
      });
      await a.page.touchscreen.tap(at.x, at.y);
      await a.page.waitForTimeout(600);
      if (name.endsWith(".csv")) { await a.page.touchscreen.tap(at.x, at.y); await a.page.waitForTimeout(600); } // a grid edits on the second tap
      const before = await caretView(a.page);
      if (before.top === undefined) throw new Error(`no caret after the tap (focus on ${before.active})`);
      await a.page.setViewportSize({ width: 412, height: 581 }); // the keyboard takes 288 px
      await a.page.waitForTimeout(800);
      const open = await caretView(a.page);
      if (open.top === undefined || open.top < 0 || open.bottom > open.room + 1) throw new Error(`the keyboard covers the caret: ${JSON.stringify(open)}`);
      await a.page.setViewportSize({ width: 412, height: 869 });
      await a.page.waitForTimeout(500);
      if ((await a.page.evaluate(() => document.getElementById("filename")?.textContent)) !== name) throw new Error("the document closed");
      console.log(`ok   ${name.padEnd(14)} caret ${before.top}px stays in sight above the keyboard (${open.top}px of ${open.room})${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
    } catch (e) {
      failed++;
      console.log(`FAIL ${name.padEnd(14)} keyboard: ${e.message.split("\n")[0]}`);
    }
    await a.ctx.close();
  }
  // No Ctrl+K on a phone: the top bar's Commands button opens the palette, where Print now lives.
  {
    const src = path.join(work, "kb-text.txt");
    const a = await phone();
    try {
      await load(a.page, src);
      await a.page.waitForFunction(() => document.getElementById("filename")?.textContent === "kb-text.txt");
      if (await a.page.locator("#btn-print").isVisible()) throw new Error("Print still takes a toolbar slot on a phone");
      await a.page.locator("#btn-commands").tap();
      const print = a.page.locator(".palette-item, [role=option]", { hasText: /^Print/ });
      await print.first().waitFor({ timeout: 3000 });
      const fits = await a.page.evaluate(() => { const f = document.getElementById("filename"); return f.scrollWidth <= f.clientWidth + 1 || f.clientWidth > 90; });
      if (!fits) throw new Error("the file name has no room left");
      console.log("ok   phone          the Commands button opens the palette, with Print in it");
    } catch (e) {
      failed++;
      console.log(`FAIL phone          commands: ${e.message.split("\n")[0]}`);
    }
    await a.ctx.close();
  }
  // A phone keyboard has no undo: each text editor has Undo and Redo buttons that work.
  for (const [name, editable] of [["kb-text.txt", ".cm-content"], ["kb-notes.md", ".ProseMirror"], ["kb-page.html", ".ql-editor"], ["kb-data.json", ".ot-leaf"]]) {
    const a = await phone();
    try {
      await load(a.page, path.join(work, name));
      await a.page.waitForFunction((n) => document.getElementById("filename")?.textContent === n, name);
      await a.page.waitForTimeout(1500);
      const text = () => a.page.evaluate((sel) => sel === ".ot-leaf" ? [...document.querySelectorAll(sel)].map((f) => f.value).join("\n") : document.querySelector(sel)?.textContent ?? "", editable);
      const before = await text();
      await a.page.locator(editable).first().tap({ position: { x: 30, y: 12 } });
      await a.page.keyboard.insertText("UNDOME ");
      await a.page.waitForTimeout(400);
      if (!(await text()).includes("UNDOME")) throw new Error("typing did not reach the document");
      await a.page.locator("button[aria-label='Undo']").first().tap();
      await a.page.waitForTimeout(400);
      const undone = await text();
      if (undone.includes("UNDOME")) throw new Error("Undo left the typed word");
      if (undone !== before) throw new Error("Undo did not bring the text back as it was");
      await a.page.locator("button[aria-label='Redo']").first().tap();
      await a.page.waitForTimeout(400);
      if (!(await text()).includes("UNDOME")) throw new Error("Redo did not bring the word back");
      console.log(`ok   ${name.padEnd(14)} the Undo and Redo buttons work without a keyboard${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
    } catch (e) {
      failed++;
      console.log(`FAIL ${name.padEnd(14)} undo: ${e.message.split("\n")[0]}`);
    }
    await a.ctx.close();
  }
  // Pinch: the editor's zoom (its slider or readout) goes up and back down; the page stays at scale 1.
  const zoomOf = (page) => page.evaluate(() => {
    const slider = [...document.querySelectorAll("input[type=range]")].find((e) => e.offsetParent);
    if (slider) return Number(slider.value);
    const field = [...document.querySelectorAll("input[type=number]")].find((e) => e.offsetParent && /zoom|%/i.test(e.getAttribute("aria-label") ?? ""));
    if (field) return Number(field.value);
    const label = [...document.querySelectorAll("body *")].find((e) => e.children.length === 0 && e.offsetParent && /^\s*\d{2,3}\s*%?\s*$/.test(e.textContent) && e.closest("[class*=bottom], [class*=zoom], #statusbar"));
    return label ? Number(label.textContent.replace(/\D/g, "")) : null;
  });
  const pptx = cases.find((c) => c.name === "pptx");
  const pdf = cases.find((c) => c.name === "pdf");
  const pinchFiles = [["kb-text.txt", longFiles["kb-text.txt"]], ["kb-notes.md", longFiles["kb-notes.md"]], ["kb-table.csv", longFiles["kb-table.csv"]], ["kb-letter.docx", longFiles["kb-letter.docx"]], [pdf.file, await pdf.make(zip)], [pptx.file, await pptx.make(zip)]];
  for (const [name, content] of pinchFiles) {
    const src = path.join(work, `pinch-${name}`);
    fs.writeFileSync(src, content);
    const a = await phone();
    try {
      await load(a.page, src);
      await a.page.waitForFunction((n) => document.getElementById("filename")?.textContent === n, path.basename(src));
      await [pdf, pptx].find((k) => k.file === name)?.ready(a.page);
      await a.page.waitForTimeout(2500);
      await a.page.waitForFunction(() => !document.querySelector("#editor .ot-loading"));
      const cdp = await a.ctx.newCDPSession(a.page);
      const c = await a.page.evaluate(() => { const r = document.getElementById("editor").getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; });
      const pinch = async (from, to) => {
        const pts = (d) => [{ x: c.x - d, y: c.y, id: 1 }, { x: c.x + d, y: c.y, id: 2 }];
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pts(from) });
        for (let i = 1; i <= 12; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pts(from + ((to - from) * i) / 12) });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await a.page.waitForTimeout(700);
      };
      const z0 = await zoomOf(a.page);
      await pinch(60, 150);
      const z1 = await zoomOf(a.page);
      const scale = await a.page.evaluate(() => visualViewport.scale);
      const float = await a.page.evaluate(() => { const f = document.querySelector(".ot-px-float"); return !!f && !f.hidden; });
      await pinch(150, 60);
      const z2 = await zoomOf(a.page);
      if (z0 === null) throw new Error("no zoom readout found");
      if (!(z1 > z0 * 1.3)) throw new Error(`a pinch out did not zoom in: ${z0} -> ${z1}`);
      if (!(z2 < z1)) throw new Error(`a pinch in did not zoom back out: ${z1} -> ${z2}`);
      if (scale !== 1) throw new Error(`the page itself zoomed (${scale})`);
      if (float) throw new Error("the pinch selected a box and opened its format bar");
      console.log(`ok   ${name.padEnd(14)} pinch zooms the editor ${z0} -> ${z1} -> ${z2}, not the page${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
    } catch (e) {
      failed++;
      console.log(`FAIL ${name.padEnd(14)} pinch: ${e.message.split("\n")[0]}`);
    }
    await a.ctx.close();
  }
}

// Teardown: one file of each case, three rounds in a row in one page. An editor that leaves its
// DOM or listeners behind grows the counts every round; round 3 must stay close to round 2.
if (!only || only.includes("teardown")) {
  const a = await openApp();
  const cdp = await a.ctx.newCDPSession(a.page);
  const counts = [];
  try {
    const files = [];
    for (const c of cases) {
      const src = path.join(work, `teardown-${c.file}`);
      fs.writeFileSync(src, await c.make(zip));
      files.push([c, src]);
    }
    for (let round = 0; round < 3; round++) {
      for (const [c, src] of files) {
        await load(a.page, src);
        await a.page.waitForFunction((name) => document.getElementById("filename")?.textContent === name, path.basename(src));
        const ready = await c.ready(a.page);
        await ready?.dispose?.(); // a handle the test holds would keep the editor's DOM alive
      }
      await a.page.waitForTimeout(1000);
      await cdp.send("HeapProfiler.collectGarbage");
      const { nodes, jsEventListeners } = await cdp.send("Memory.getDOMCounters");
      counts.push({ nodes, listeners: jsEventListeners });
    }
    const [, r2, r3] = counts;
    const grew = (x, y) => y > x * 1.05 + 100;
    if (grew(r2.nodes, r3.nodes) || grew(r2.listeners, r3.listeners)) throw new Error(`still growing by round 3: ${counts.map((c) => `${c.nodes} nodes / ${c.listeners} listeners`).join(", ")}`);
    console.log(`ok   teardown ${files.length} formats, 3 rounds: ${counts.map((c) => `${c.nodes}/${c.listeners}`).join(", ")} nodes/listeners${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
  } catch (e) {
    failed++;
    console.log(`FAIL teardown ${e.message.split("\n")[0]}${a.problems.length ? `\n     ${a.problems.join("\n     ")}` : ""}`);
  }
  await a.ctx.close();
}

await browser.close();
server.close();
fs.rmSync(work, { recursive: true, force: true });
process.exitCode = failed ? 1 : 0;
