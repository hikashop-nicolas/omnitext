// Rebuilds, from the format registry, the web manifest's file_handlers (by extension) and the
// generated part of the Android "Open with" and "Share" filters (by MIME type), so both apps
// open every format the app does. `--check` only reports a difference (pre-commit hook, CI).
// Usage: node scripts/sync-manifest.mjs [--check]
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadManifests } from "./format-registry.mjs";

const path = fileURLToPath(new URL("../public/manifest.webmanifest", import.meta.url));
const androidPath = fileURLToPath(new URL("../android/app/src/main/AndroidManifest.xml", import.meta.url));
const check = process.argv.includes("--check");

// Chrome drops extensions longer than 16 code points (manifest-incubations).
const usable = (ext) => /^\.[A-Za-z0-9._+-]{1,15}$/.test(ext);
const mimeOk = (m) => /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(m);

const { byId, skipped } = await loadManifests();
if (skipped.length) {
  console.error(`format modules that would not load:\n  ${skipped.join("\n  ")}`);
  process.exit(1);
}

// Chrome reads at most 300 extensions from file_handlers and silently drops the rest, and a
// file whose extension it dropped launches the app without the file.
const MAX_EXTENSIONS = 300;
const accept = new Map();
const seen = new Set();
const add = (mime, ext) => {
  if (seen.has(ext)) return;
  seen.add(ext);
  const list = accept.get(mime) ?? new Set();
  list.add(ext);
  accept.set(mime, list);
};
// Opened outside the registry: the session unwraps any .gz and opens what is inside.
add("application/gzip", ".gz");
// Opened when handed over but not claimed: an info card is no reason to take the type over,
// and the 300 slots are full.
const NOT_HANDLED = new Set(["whatsapp-backup"]);
const entries = [...byId.values()]
  .filter((m) => !NOT_HANDLED.has(m.id))
  .sort((a, b) => a.id.localeCompare(b.id))
  .map((m) => ({
    // A format without a registered type goes under the generic one for its kind.
    mime: (m.mimeTypes ?? []).find(mimeOk)?.toLowerCase() ?? (m.binary ? "application/octet-stream" : "text/plain"),
    exts: [...new Set((m.extensions ?? []).filter(usable).map((e) => e.toLowerCase()))],
  }))
  .filter((e) => e.exts.length);
// Every format's main extension first, then these common aliases, then the rest round by round.
const PREFERRED = [".jsx", ".zsh", ".db", ".glb", ".gltf", ".dng", ".nef", ".cue", ".pls", ".xspf", ".xltx", ".xlsb", ".hpp", ".fb2", ".gp5"];
for (const e of entries) if (e.exts[0]) add(e.mime, e.exts[0]);
for (const ext of PREFERRED) {
  const e = entries.find((x) => x.exts.includes(ext));
  if (e && seen.size < MAX_EXTENSIONS) add(e.mime, ext);
}
// Rare aliases (camera raws, version-suffixed scripts, TeX internals) go last, so they are the ones left out.
const RARE = /^\.(3fr|arw|erf|mrw|nrw|orf|pef|raf|rw2|rwl|sr2|srf|srw|php\d|phps|f0\d|f9\d|dtx|ins|ltx|cls|sty|hh|hxx|ino|1st|readme|me|nfo|gemspec|psd1|edn|db3|cts|xltm|fbz|pjpeg|perfetto|pbip|out|ifb|hif|json3|srv3|ctrace|fxt|pftrace|collapsed|folded|perfscript|ninja_log|nut|sc|ss|sml|cl|pkpasses|tbz|tbz2|txz|psb|lhs|fsi|mli|hrl|pyw|rake|rest|mpl|asf|ttxt|sami|ipc|pq|phtml|mxl|kts|cljc|for|err|wmz|emz)$/;
const dropped = [];
for (const rare of [false, true]) {
  for (let round = 1; entries.some((e) => e.exts.length > round); round++) {
    for (const e of entries) {
      const ext = e.exts[round];
      if (!ext || seen.has(ext) || RARE.test(ext) !== rare) continue;
      if (seen.size < MAX_EXTENSIONS) add(e.mime, ext);
      else if (!dropped.includes(ext)) dropped.push(ext);
    }
  }
}
if (entries.some((e) => !seen.has(e.exts[0]))) throw new Error(`more than ${MAX_EXTENSIONS} main extensions: raise the cap only if Chrome does`);

const manifest = JSON.parse(readFileSync(path, "utf8"));
const handler = manifest.file_handlers?.[0];
if (!handler) throw new Error("manifest.webmanifest has no file_handlers entry");
handler.accept = Object.fromEntries(
  [...accept.keys()].sort().map((k) => [k, [...accept.get(k)].sort()]),
);
const next = JSON.stringify(manifest, null, 2) + "\n";
const current = readFileSync(path, "utf8");

// Android matches MIME types case-sensitively and lowercases what apps report.
const types = [...new Set([...byId.values()].flatMap((m) => m.mimeTypes ?? []).filter(mimeOk).map((t) => t.toLowerCase()))].sort();
const BEGIN = "<!-- Generated from src/formats by npm run sync:manifest: edit the types above, not these. -->";
const END = "<!-- End of the generated types. -->";
const androidCurrent = readFileSync(androidPath, "utf8");
const androidNext = androidCurrent.replace(/<intent-filter[\s\S]*?<\/intent-filter>/g, (filter) => {
  const a = filter.indexOf(BEGIN);
  if (a < 0) return filter;
  const b = filter.indexOf(END, a);
  if (b < 0) throw new Error("AndroidManifest.xml: generated block has no end marker");
  const head = filter.slice(0, a);
  const indent = /\n([ \t]*)$/.exec(head)?.[1] ?? "";
  // Written by hand above the block, or already matched by a wildcard there.
  const listed = new Set([...head.matchAll(/android:mimeType="([^"]+)"/g)].map((m) => m[1]));
  const lines = types.filter((t) => !listed.has(t) && !listed.has(`${t.split("/")[0]}/*`)).map((t) => `${indent}<data android:mimeType="${t}" />`);
  return `${head}${BEGIN}\n${lines.join("\n")}${lines.length ? "\n" : ""}${indent}${filter.slice(b)}`;
});
if (!androidNext.includes(BEGIN)) throw new Error("AndroidManifest.xml has no generated block");

const files = [[path, current, next], [androidPath, androidCurrent, androidNext]];
const stale = files.filter(([, cur, nxt]) => cur !== nxt);
if (check) {
  if (stale.length) {
    console.error(`${stale.map(([p]) => p.slice(p.indexOf("/", p.indexOf("omnitext")) + 1)).join(", ")} out of sync with src/formats. Run: npm run sync:manifest`);
    process.exit(1);
  }
} else {
  for (const [p, , nxt] of stale) writeFileSync(p, nxt);
  const count = [...accept.values()].reduce((n, s) => n + s.size, 0);
  console.log(`manifest.webmanifest: ${count} extensions under ${accept.size} types; AndroidManifest.xml: ${types.length} types`);
  if (dropped.length) console.log(`left out over Chrome's ${MAX_EXTENSIONS}-extension cap (aliases only): ${dropped.join(" ")}`);
}
