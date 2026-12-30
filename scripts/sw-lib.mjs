// What scripts/gen-sw.mjs decides per file, kept apart so src/sw.test.ts can check it.
import { createHash } from "node:crypto";

/**
 * Left to the network, cached the first time something asks for them: large files only one
 * editor loads. The PDF engine (6 MB brotli), the PPTX engine (4 MB brotli) and the CJK faces only those two
 * engines draw with (8 MB), the AVI/WMV decoder (4.6 MB), and the TikZ engine with its Computer
 * Modern fonts (about 3 MB each), and the experimental Portable Markdown engine (2 MB).
 * Each still works offline once it has been used.
 */
export const LAZY = [
  /pdfcraft_wasm_bg[^/]*\.br$/,
  /deckcraft_wasm_bg[^/]*\.br$/,
  /libav-[^/]*-video\.wasm\.wasm$/,
  /(?:BIZUDPGothic|NanumGothic|OmnitextHans)-Regular[^/]*\.(?:ttf|otf)$/,
  /^tikzkit\/fonts\//,
  /tikz\.worker-[^/]*\.js$/,
  /(?:^|\/)pmd-[^/]*\.wasm$/,
  // The interface languages: the worker still precaches the browser's own (wantsLanguage).
  /^assets\/lang\//,
];

/** "skip" (never cached), "lazy" (cached on first use) or "precache" (cached at install). */
export function classify(path) {
  // shots/ holds the screenshots the format pages show: worth it on a marketing page, not in
  // every installed copy of the app.
  if (path === "sw.js" || path.endsWith(".DS_Store") || path.startsWith("shots/")) return "skip";
  return LAZY.some((re) => re.test(path)) ? "lazy" : "precache";
}

/** A short content digest, compared across deploys to reuse an unchanged cached file. */
export function fileHash(bytes) {
  return createHash("sha256").update(bytes).digest("hex").slice(0, 16);
}

// Inlined into sw.js: a function declaration with no outside references.
/** Whether the previous cache's copy of url is the same file this deploy ships. */
export function canCarry(url, oldHashes, newHashes) {
  // A cache from before per-file digests: only Vite's content-hashed names are safe to reuse.
  if (!oldHashes) return url.startsWith("assets/");
  return !!newHashes[url] && oldHashes[url] === newHashes[url];
}

// Inlined into sw.js like canCarry.
/** Whether url is a dictionary of one of these languages (vite.config.ts names them assets/lang/<code>/...). */
export function wantsLanguage(url, languages) {
  const code = /^assets\/lang\/([\w-]+)\//.exec(url)?.[1];
  return !!code && languages.some((tag) => {
    const parts = tag.toLowerCase().split("-");
    if (parts[0] === "zh" && parts.some((p) => ["tw", "hk", "mo", "hant"].includes(p))) return code === "zh-TW";
    return code === ({ no: "nb", nn: "nb", iw: "he", in: "id" }[parts[0]] ?? parts[0]);
  });
}
