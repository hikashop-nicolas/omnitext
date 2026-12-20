// Item 33: main-thread work after one key in a large text file, split by when it runs:
// the key itself (to 300 ms), autosave (400 ms debounce) and lint (750 ms debounce).
// Usage: node scripts/phone-bench/split.mjs <name on the phone>... (files pushed as for bench.mjs)
import { execSync } from "node:child_process";
const A = `${process.env.HOME}/Library/Android/sdk/platform-tools/adb`;
const sh = (c) => execSync(`${A} ${c}`, { stdio: ["ignore", "pipe", "ignore"] }).toString();
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const PKG = "app.omnitext.dev";
const MIME = { txt: "text/plain", toml: "application/toml", xml: "application/xml", json: "application/json" };
const KEYS = 10;
const WINDOWS = [["key", 0, 300], ["autosave", 300, 700], ["lint", 700, 1600]];

async function connect() {
  const pages = await (await fetch("http://127.0.0.1:9334/json/list")).json();
  const ws = new WebSocket(pages.find((p) => p.type === "page").webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let id = 0;
  const waiting = new Map();
  const listeners = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); } else listeners.forEach((f) => f(d));
  };
  const send = (method, params = {}) => new Promise((ok) => { const n = ++id; waiting.set(n, ok); ws.send(JSON.stringify({ id: n, method, params })); });
  const evaluate = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
  return { send, evaluate, on: (f) => listeners.push(f), close: () => ws.close() };
}
async function attach() {
  for (let t = Date.now(); Date.now() - t < 30000; await sleep(150)) {
    try {
      const pid = sh(`shell pidof ${PKG}`).trim();
      if (!pid) continue;
      try { sh("forward --remove tcp:9334"); } catch {}
      sh(`forward tcp:9334 localabstract:webview_devtools_remote_${pid}`);
      return await connect();
    } catch {}
  }
  throw new Error("no WebView");
}
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

for (const name of process.argv.slice(2)) {
  const id = sh(`shell content query --uri content://media/external/file --projection _id --where "\\"_display_name='${name}'\\""`).match(/_id=(\d+)/)[1];
  sh(`shell am force-stop ${PKG}`);
  sh(`shell am start -a android.intent.action.VIEW -d content://media/external/file/${id} -t ${MIME[name.split(".").pop()]} --grant-read-uri-permission --grant-write-uri-permission -n ${PKG}/app.omnitext.MainActivity`);
  const c = await attach();
  for (let t = Date.now(); !(await c.evaluate(`(document.getElementById("filename")?.textContent ?? "").includes(${JSON.stringify(name)}) && !!document.querySelector(".cm-content")`)); await sleep(200)) {
    if (Date.now() - t > 60000) throw new Error(`${name}: no text editor`);
  }
  await sleep(3000);
  await c.evaluate(`(() => { const el = document.querySelector(".cm-content"); el.focus(); const line = el.querySelector(".cm-line"); const r = document.createRange(); r.selectNodeContents(line); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r); })()`);
  await sleep(1500);
  const events = [];
  c.on((d) => { if (d.method === "Tracing.dataCollected") events.push(...d.params.value); });
  const done = new Promise((ok) => c.on((d) => d.method === "Tracing.tracingComplete" && ok()));
  await c.send("Tracing.start", { traceConfig: { includedCategories: ["toplevel", "devtools.timeline", "blink.user_timing"] }, transferMode: "ReportEvents" });
  const marks = [];
  for (let i = 0; i < KEYS; i++) {
    await c.evaluate(`performance.mark("ot-key")`);
    marks.push(null);
    await c.send("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", text: "a", windowsVirtualKeyCode: 65 });
    await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", windowsVirtualKeyCode: 65 });
    await sleep(2000);
  }
  await c.send("Tracing.end");
  await done;
  // The renderer main thread is the one that ran our user-timing marks.
  const keyMarks = events.filter((e) => e.name === "ot-key" && e.ph !== "e");
  const tid = keyMarks[0]?.tid;
  const tasks = events.filter((e) => e.tid === tid && e.ph === "X" && (e.name === "RunTask" || e.name === "ThreadControllerImpl::RunTask"));
  const per = Object.fromEntries(WINDOWS.map(([w]) => [w, []]));
  for (const m of keyMarks) {
    for (const [w, from, to] of WINDOWS) {
      const sum = tasks.filter((t) => t.ts >= m.ts + from * 1000 && t.ts < m.ts + to * 1000).reduce((s, t) => s + t.dur, 0) / 1000;
      per[w].push(sum);
    }
  }
  const typed = await c.evaluate(`document.querySelector(".cm-line")?.textContent.endsWith("a".repeat(${KEYS}))`);
  console.log(`${name}: ${keyMarks.length} keys, typed ${typed}; main-thread ms per key, median (max): ` +
    WINDOWS.map(([w]) => `${w} ${median(per[w]).toFixed(1)} (${Math.max(...per[w]).toFixed(1)})`).join(", "));
  await c.evaluate(`window.confirm = () => true; document.getElementById("btn-close").click()`);
  c.close();
}
sh(`shell am force-stop ${PKG}`);
