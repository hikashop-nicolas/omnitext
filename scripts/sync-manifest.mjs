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

const accept = new Map();
// Opened outside the registry: the session unwraps any .gz and opens what is inside.
accept.set("application/gzip", new Set([".gz"]));
for (const m of [...byId.values()].sort((a, b) => a.id.localeCompare(b.id))) {
  const exts = (m.extensions ?? []).filter(usable);
  if (!exts.length) continue;
  // A format without a registered type goes under the generic one for its kind.
  const mime = (m.mimeTypes ?? []).find(mimeOk)?.toLowerCase() ?? (m.binary ? "application/octet-stream" : "text/plain");
  const list = accept.get(mime) ?? new Set();
  for (const e of exts) list.add(e.toLowerCase());
  accept.set(mime, list);
}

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
}
