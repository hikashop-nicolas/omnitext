// Rebuilds the web manifest's file_handlers accept list from the format registry, so the
// installed PWA opens every extension the app does. `--check` only reports a difference
// (pre-commit hook, CI). Usage: node scripts/sync-manifest.mjs [--check]
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadManifests } from "./format-registry.mjs";

const path = fileURLToPath(new URL("../public/manifest.webmanifest", import.meta.url));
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

if (check) {
  if (next !== current) {
    console.error("public/manifest.webmanifest is out of sync with src/formats. Run: npm run sync:manifest");
    process.exit(1);
  }
} else if (next !== current) {
  writeFileSync(path, next);
  const count = [...accept.values()].reduce((n, s) => n + s.size, 0);
  console.log(`manifest.webmanifest: ${count} extensions under ${accept.size} types`);
}
