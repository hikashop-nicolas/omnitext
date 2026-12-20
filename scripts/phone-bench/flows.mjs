// Android flows on the debug app (app.omnitext.dev): Back steps, and edits kept across hide then kill.
// Needs the bench files on the phone (see bench.mjs). Usage: node scripts/phone-bench/flows.mjs [back|kill]
import { execSync } from "node:child_process";
import { connect, sleep } from "./cdp.mjs";
const A = `${process.env.HOME}/Library/Android/sdk/platform-tools/adb`;
const sh = (c) => execSync(`${A} ${c}`, { stdio: ["ignore", "pipe", "ignore"] }).toString();
const only = process.argv[2] ?? "all";
const PKG = "app.omnitext.dev";
const MIME = { txt: "text/plain", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
const ids = {};
for (const m of sh(`shell content query --uri content://media/external/file --projection _id:_display_name --where "\\"_display_name LIKE 'omnitext-bench-%'\\""`).matchAll(/_id=(\d+), _display_name=(\S+)/g)) ids[m[2]] = m[1];
const ext = (n) => n.slice(n.lastIndexOf(".") + 1);
const open = (n) => sh(`shell am start -a android.intent.action.VIEW -d content://media/external/file/${ids[n]} -t ${MIME[ext(n)]} --grant-read-uri-permission --grant-write-uri-permission -n ${PKG}/app.omnitext.MainActivity`);
const top = () => (sh("shell dumpsys activity activities").match(/topResumedActivity=\S+ \S+ (\S+)/)?.[1] ?? "").split("/")[0];
// Keys go only to the app under test, never to whatever else is in front.
const key = (k) => { if (top() !== PKG) throw new Error(`not in front: ${top()}`); sh(`shell input keyevent ${k}`); };
let c;
async function attach() {
  for (let t = Date.now(); Date.now() - t < 30000; await sleep(100)) {
    try {
      const pid = sh(`shell pidof ${PKG}`).trim();
      if (!pid) continue;
      try { sh("forward --remove tcp:9334"); } catch {}
      sh(`forward tcp:9334 localabstract:webview_devtools_remote_${pid}`);
      c = await connect();
      return;
    } catch {}
  }
  throw new Error("no WebView");
}
async function until(expr, what, limit = 20000) {
  for (let t = Date.now(); Date.now() - t < limit; await sleep(100)) {
    try { if (await c.evaluate(expr)) return; } catch {}
  }
  throw new Error(`timed out: ${what}`);
}
const state = () => c.evaluate(`({ file: document.getElementById("filename")?.textContent ?? "", welcome: !!document.querySelector(".ot-welcome-action-icon"), dirty: !!document.querySelector("#dirty.is-modified"), docs: !!document.querySelector("dialog[open], .ot-docs[open], [aria-expanded=true]#btn-docs") })`);
async function fresh() {
  sh(`shell am force-stop ${PKG}`);
  sh(`shell pm clear ${PKG}`);
}
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failed++; };

if (only === "all" || only === "back") {
  await fresh();
  open("omnitext-bench-txt0.txt");
  await attach();
  await until(`(document.getElementById("filename")?.textContent ?? "").includes("txt0")`, "txt open");
  open("omnitext-bench-docx0.docx");
  await until(`(document.getElementById("filename")?.textContent ?? "").includes("docx0") && !!document.querySelector(".docxedit-pagecard")`, "docx open");
  await c.evaluate(`document.getElementById("btn-docs").click()`);
  await sleep(500);
  const opened = await c.evaluate(`document.getElementById("btn-docs").getAttribute("aria-expanded")`);
  key(4);
  await sleep(600);
  const s1 = await state();
  check(opened === "true" && (await c.evaluate(`document.getElementById("btn-docs").getAttribute("aria-expanded")`)) === "false" && s1.file.includes("docx0"), "Back closes the document switcher and keeps the document");
  key(4);
  await sleep(800);
  const s2 = await state();
  check(!s2.file.includes("docx0"), `Back closes the document (now: ${s2.welcome ? "start screen" : s2.file})`);
  if (!s2.welcome) { key(4); await sleep(800); }
  const s3 = await state();
  check(s3.welcome, "Back reaches the start screen");
  key(4);
  await sleep(1000);
  check(top() !== PKG, `Back on the start screen leaves the app (top: ${top()})`);
}

if (only === "all" || only === "kill") {
  for (const [n, sel] of [["omnitext-bench-txt1.txt", ".cm-content"], ["omnitext-bench-docx1.docx", ".docxedit-doc > p"]].filter(([n]) => !process.env.ONLY || n.includes(process.env.ONLY))) {
    await fresh();
    open(n);
    await attach();
    await until(`(document.getElementById("filename")?.textContent ?? "").includes(${JSON.stringify(n)}) && !!document.querySelector(${JSON.stringify(sel)})`, `${n} open`);
    await sleep(800);
    const mark = `MARK${Math.random().toString(36).slice(2, 8)}`;
    await c.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); (el.closest("[contenteditable=true]") ?? el).focus(); const r = document.createRange(); r.selectNodeContents(el); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); })()`);
    await sleep(300);
    await c.send("Input.insertText", { text: mark });
    await sleep(500);
    const typed = await c.evaluate(`document.body.innerText.includes(${JSON.stringify(mark)})`);
    key(3); // Home: the page is hidden
    await sleep(+(process.env.WAIT ?? 1000));
    sh(`shell am force-stop ${PKG}`);
    await sleep(500);
    sh(`shell monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`);
    await attach();
    let back = false, dirty = false;
    try {
      await until(`document.body.innerText.includes(${JSON.stringify(mark)})`, "marker", 15000);
      back = true;
      dirty = (await state()).dirty;
    } catch {}
    check(typed && back && dirty, `${ext(n)}: an edit made 0.5 s before Home survives a kill (typed ${typed}, back ${back}, unsaved ${dirty})`);
  }
}
c?.close();
sh(`shell am force-stop ${PKG}`);
process.exit(failed ? 1 : 0);
