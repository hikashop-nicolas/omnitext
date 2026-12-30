import { execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import {
  ORT_BACKEND_MODULE,
  ORT_ENGINE_DIR,
  ORT_ENGINE_FILES,
  rewriteOnnxBackend,
} from "./src/onnxruntime-engine.ts";

/**
 * What build this is, so two peers can tell whether they are running the same code.
 *
 * The commit, because that is what pins every editor library in the lockfile. Two peers on
 * the same commit parse a PDF into the same paragraphs, which is what makes an edit keyed
 * by paragraph index mean the same thing on both sides. A dev server reports "dev": two
 * developers can differ while both saying so, and that is a known hole rather than a
 * pretence of safety.
 */
function buildId(): string {
  if (process.env.NODE_ENV !== "production") return "dev";
  try {
    return execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim() || "unknown";
  } catch {
    return "unknown";
  }
}

// Static-site build for GitHub Pages. base is "./" so the app works from any
// repo-subpath without rewriting asset URLs.
/**
 * onnxruntime-web's module references its own 23.5 MB wasm, so Vite emits it, but it is never
 * loaded: transformers.js points onnxruntime at jsDelivr (behind the download prompt). It was 5.7 MB
 * of the 28 MB app bundle, and 23.5 MB (5.5 MB compressed) of what the service worker pre-downloads
 * for every web visitor. src/onnxruntime-source.test.ts fails if transformers.js ever stops doing that.
 * The engine the F-Droid build packages is emitted under ORT_ENGINE_DIR and is not one of these.
 */
const dropUnusedOrtWasm = {
  name: "omnitext-drop-unused-ort-wasm",
  generateBundle(_: unknown, bundle: Record<string, unknown>) {
    for (const file of Object.keys(bundle)) {
      if (/(^|\/)ort-wasm[^/]*\.wasm$/.test(file) && !file.startsWith(ORT_ENGINE_DIR)) delete bundle[file];
    }
  },
};

/**
 * The F-Droid build ships the onnxruntime engine instead of letting transformers.js fetch it from
 * jsDelivr on first use, because F-Droid's inclusion policy objects to downloading executable
 * code. With OMNITEXT_BUNDLE_ONNXRUNTIME=1 the two files it names are emitted into dist/ort/ and
 * its own source is rewritten to look there (src/onnxruntime-engine.ts). Every other build is
 * untouched and keeps the download, behind the consent prompt, as before.
 *
 * The files are emitted rather than imported so that nothing can drag them into those bundles.
 */
const bundleOnnxruntime = process.env.OMNITEXT_BUNDLE_ONNXRUNTIME === "1";
// Also a worker plugin: transformers.js is imported only inside the three AI workers, and a
// build-time worker bundle does not inherit the main plugin list.
const pointOnnxruntimeAtPackage: Plugin = {
  name: "omnitext-onnxruntime-engine-path",
  transform(code, id) {
    if (!bundleOnnxruntime || !id.includes(ORT_BACKEND_MODULE)) return null;
    return { code: rewriteOnnxBackend(code), map: null };
  },
};
const bundleOnnxruntimeEngine: Plugin = {
  name: "omnitext-bundle-onnxruntime",
  generateBundle() {
    if (!bundleOnnxruntime) return;
    for (const file of ORT_ENGINE_FILES) {
      this.emitFile({
        type: "asset",
        fileName: ORT_ENGINE_DIR + file,
        source: readFileSync(`node_modules/onnxruntime-web/dist/${file}`),
      });
    }
  },
};

/**
 * scoredit's sheet-music scan imports plain "onnxruntime-web", whose bundle loads the JSEP engine.
 * The F-Droid build points it at the WebGPU bundle instead, which loads the asyncify pair already
 * packaged for transformers.js, so one engine serves both (src/editors/sheet-scan.ts passes ort/).
 */
const scanEngineAlias = bundleOnnxruntime ? [{ find: /^onnxruntime-web$/, replacement: "onnxruntime-web/webgpu" }] : [];

/**
 * The F-Droid build ships the Tesseract OCR engine instead of fetching it from jsDelivr on first
 * use, because F-Droid's inclusion policy objects to downloading executable code. With
 * OMNITEXT_BUNDLE_TESSERACT=1 the engine is emitted into dist/tesseract/ and
 * __TESSERACT_ENGINE_DIR__ names that folder, which is what src/ocr-engine.ts acts on. Every other
 * build leaves the define empty and keeps the download (behind the consent prompt) as before.
 *
 * Both LSTM-only cores, the SIMD one and the plain one: OEM 1 is how localml creates its worker,
 * so those are the two tesseract.js can ask for, and a WebView older than wasm SIMD (before
 * Chrome 91) would otherwise fall back to the CDN. The two Tesseract cores that carry the legacy
 * engine are never loaded, so they stay out.
 */
const bundleTesseract = process.env.OMNITEXT_BUNDLE_TESSERACT === "1";
const TESSERACT_ENGINE_DIR = "tesseract/";
const TESSERACT_ENGINE_FILES = [
  "tesseract.js/dist/worker.min.js",
  "tesseract.js/dist/worker.min.js.LICENSE.txt",
  "tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
  "tesseract.js-core/tesseract-core-lstm.wasm.js",
];
const bundleTesseractEngine: Plugin = {
  name: "omnitext-bundle-tesseract",
  generateBundle() {
    if (!bundleTesseract) return;
    for (const file of TESSERACT_ENGINE_FILES) {
      this.emitFile({
        type: "asset",
        fileName: TESSERACT_ENGINE_DIR + file.split("/").pop(),
        source: readFileSync(`node_modules/${file}`),
      });
    }
  },
};

/**
 * Third-party notices the minified bundle would otherwise lose: richdoc's EMF / WMF, chart, SmartArt and WordArt code is a
 * port of WordCraft's MIT code, and its notice ships beside the app. The font files craftbridge serves (SIL OFL 1.1) ship
 * with their licences too, under third-party/fonts/.
 */
const THIRD_PARTY_NOTICES = { "third-party/richdoc-wordcraft.LICENSE.md": "richdoc/dist/adapters/docx/wordcraft.LICENSE.md" };
/** Notices that ship from a built engine rather than node_modules (absolute paths). */
const THIRD_PARTY_NOTICES_FROM_DIR: Record<string, string> = {};
// Milkdown's image views start from the document's own address and only then ask proxyDomURL,
// so a web picture is fetched before Omnitext can hold it (src/editors/web-pictures.ts). With a
// proxy configured they now start empty; our proxy answers at once. Dev's prebundle skips this.
const MILKDOWN_IMAGE_VIEWS: [RegExp, string][] = [
  [/@milkdown\/components\/lib\/image-block\/index\.js$/, "imageBlockConfig"],
  [/@milkdown\/components\/lib\/image-inline\/index\.js$/, "inlineImageConfig"],
];
const holdMilkdownImages: Plugin = {
  name: "omnitext-hold-milkdown-images",
  transform(code, id) {
    const hit = MILKDOWN_IMAGE_VIEWS.find(([re]) => re.test(id.split("?")[0]));
    if (!hit) return null;
    const from = "const src = ref(initialNode.attrs.src);";
    if (!code.includes(from)) throw new Error(`${hit[1]}: Milkdown changed its image view; recheck web picture holding`);
    return code.replace(from, `const src = ref(ctx.get(${hit[1]}.key).proxyDomURL ? "" : initialNode.attrs.src);`);
  },
};

// Asciidoctor.js 4.4.0 fixes sent upstream (asciidoctor.js #1955, #1956), carried until released:
// "undefined" before ++text++ in compat mode, and a [verse] in a list item eating the next "+".
// Throws once the code changes, so a release that has them gets this removed.
const ASCIIDOCTOR_FIXES: [RegExp, string, string][] = [
  [/@asciidoctor\/core\/(build\/browser\/index|src\/substitutors)\.js$/,
    "const prefix = p2 ? `${p1}[${p2}]${p3}` : `${p1}${p3}`", "const prefix = p2 ? `${p1}[${p2}]${p3}` : (p3 ?? '')"],
  [/@asciidoctor\/core\/(build\/browser\/index|src\/reader)\.js$/,
    "if (breakOnBlankLines && line === '') {", "if (breakOnBlankLines && String(line) === '') {"],
  [/@asciidoctor\/core\/(build\/browser\/index|src\/reader)\.js$/,
    "lineRead &&\n          line === LIST_CONTINUATION", "lineRead &&\n          String(line) === LIST_CONTINUATION"],
];
const fixAsciidoctor: Plugin = {
  name: "omnitext-fix-asciidoctor",
  transform(code, id) {
    const file = id.split("?")[0];
    const fixes = ASCIIDOCTOR_FIXES.filter(([re]) => re.test(file));
    if (!fixes.length) return null;
    for (const [, from, to] of fixes) {
      if (!code.includes(from)) throw new Error(`${file}: Asciidoctor.js changed; drop the fixes it now has`);
      code = code.replace(from, to);
    }
    return code;
  },
};

// tikzkit embeds every font in its SVGs (4 MB of base64). We pass fontUrlPrefix instead, so
// the fonts load from public/tikzkit/fonts on use, and the embedded copy never ships.
const dropTikzkitFontData: Plugin = {
  name: "omnitext-drop-tikzkit-font-data",
  enforce: "pre",
  resolveId(id, importer) {
    if (id === "./data.js" && importer && /@gezhi-io\/tikzkit\/src\/fonts\/index\.js$/.test(importer)) return "\0tikzkit-font-data";
    return null;
  },
  load(id) {
    return id === "\0tikzkit-font-data" ? "export const fontData = {};" : null;
  },
};

const emitThirdPartyNotices: Plugin = {
  name: "omnitext-third-party-notices",
  generateBundle() {
    for (const [fileName, src] of Object.entries(THIRD_PARTY_NOTICES)) {
      if (existsSync(`node_modules/${src}`)) this.emitFile({ type: "asset", fileName, source: readFileSync(`node_modules/${src}`) });
    }
    for (const [fileName, src] of Object.entries(THIRD_PARTY_NOTICES_FROM_DIR)) {
      if (existsSync(src)) this.emitFile({ type: "asset", fileName, source: readFileSync(src) });
    }
    const fonts = `${craftDir}/wasm/fonts`;
    for (const name of existsSync(fonts) ? readdirSync(fonts).filter((n) => n.endsWith(".OFL.txt")) : []) {
      this.emitFile({ type: "asset", fileName: `third-party/fonts/${name}`, source: readFileSync(`${fonts}/${name}`) });
    }
  },
};

/**
 * The PDF editor runs on PdfCraft's engine, compiled to wasm, through craftbridge. A build finds
 * craftbridge with its wasm built through CRAFTBRIDGE_DIR (scripts/build-craftbridge.sh makes it)
 * and refuses to go on without it, unless OMNITEXT_NO_PDF_ENGINE=1 asks for a build with no PDF
 * editor (quick local work; the tests run on a stub too).
 */
const craftDir = resolve(process.env.CRAFTBRIDGE_DIR ?? "node_modules/craftbridge");
const craftReady =
  existsSync(`${craftDir}/wasm/pdf/pdfcraft_wasm_bg.wasm`) && existsSync(`${craftDir}/src/pdf/index.ts`);
const craftAliases = craftReady
  ? [
      { find: /^craftbridge\/pdf\/worker/, replacement: `${craftDir}/src/pdf/worker.ts` },
      { find: /^craftbridge\/pdf$/, replacement: `${craftDir}/src/pdf/index.ts` },
    ]
  : [
      { find: /^craftbridge\/pdf\/worker/, replacement: new URL("./src/stubs/craftbridge-pdf-worker.ts", import.meta.url).pathname },
      { find: /^craftbridge\/pdf$/, replacement: new URL("./src/stubs/craftbridge-pdf.ts", import.meta.url).pathname },
    ];

/** The presentation engine (DeckCraft's), built the same way (scripts/build-craftbridge.sh builds both). */
const deckReady = existsSync(`${craftDir}/wasm/deck/deckcraft_wasm_bg.wasm`) && existsSync(`${craftDir}/src/deck/index.ts`);
const deckAliases = deckReady
  ? [
      { find: /^craftbridge\/deck\/worker/, replacement: `${craftDir}/src/deck/worker.ts` },
      { find: /^craftbridge\/deck$/, replacement: `${craftDir}/src/deck/index.ts` },
    ]
  : [
      { find: /^craftbridge\/deck\/worker/, replacement: new URL("./src/stubs/craftbridge-deck-worker.ts", import.meta.url).pathname },
      { find: /^craftbridge\/deck$/, replacement: new URL("./src/stubs/craftbridge-deck.ts", import.meta.url).pathname },
    ];

if (!deckReady && process.argv.includes("build") && !process.env.OMNITEXT_NO_PDF_ENGINE) {
  throw new Error("The presentation engine is not built: run scripts/build-craftbridge.sh (OMNITEXT_NO_PDF_ENGINE=1 builds without the engines).");
}

if (!craftReady && process.argv.includes("build") && !process.env.OMNITEXT_NO_PDF_ENGINE) {
  throw new Error("The PDF engine is not built: run scripts/build-craftbridge.sh and set CRAFTBRIDGE_DIR=$PWD/vendor/craftbridge (OMNITEXT_NO_PDF_ENGINE=1 builds without a PDF editor).");
}

/**
 * The experimental Portable Markdown viewer runs on pmd-rs's engine, compiled to wasm by scripts/build-pmd.sh
 * (PMD_DIR overrides where). Without it the build leaves the viewer out and .pmd opens as text.
 */
const pmdDir = resolve(process.env.PMD_DIR ?? "vendor/pmd");
const pmdReady = existsSync(`${pmdDir}/pmd.wasm`);
const pmdAlias = pmdReady
  ? { find: /^pmd-engine\/pmd\.wasm/, replacement: `${pmdDir}/pmd.wasm` }
  : { find: /^pmd-engine\/pmd\.wasm\?url$/, replacement: new URL("./src/stubs/pmd-wasm-url.ts", import.meta.url).pathname };
if (pmdReady) THIRD_PARTY_NOTICES_FROM_DIR["third-party/pmd-rs.LICENSE"] = `${pmdDir}/LICENSE`;

export default defineConfig({
  base: "./",
  plugins: [dropTikzkitFontData, holdMilkdownImages, fixAsciidoctor, dropUnusedOrtWasm, bundleTesseractEngine, emitThirdPartyNotices, pointOnnxruntimeAtPackage, bundleOnnxruntimeEngine],
  worker: { plugins: () => [pointOnnxruntimeAtPackage, dropTikzkitFontData] },
  define: {
    __BUILD_ID__: JSON.stringify(buildId()),
    __CRAFT_PDF__: JSON.stringify(craftReady),
    __CRAFT_DECK__: JSON.stringify(deckReady),
    __PMD_ENGINE__: JSON.stringify(pmdReady),
    __TESSERACT_ENGINE_DIR__: JSON.stringify(bundleTesseract ? TESSERACT_ENGINE_DIR : ""),
    __ORT_ENGINE_DIR__: JSON.stringify(bundleOnnxruntime ? ORT_ENGINE_DIR : ""),
    // Only the F-Droid recipe sets this flag: Google Fonts is a non-free network service F-Droid flags.
    __REMOTE_FONTS__: JSON.stringify(!bundleTesseract),
  },
  // the editors and the app both use pdf.js/pdf-lib; keep one copy each.
  // jsdom: notebookjs statically references it in a Node-only branch that never runs in
  // the browser; alias it to a tiny stub so the ~3MB dep is not bundled. @napi-rs/canvas: the same
  // for emf-converter's Node-only canvas, a native module the bundler cannot load.
  resolve: {
    // three: the 3D model viewer and dxf-viewer both use it; keep a single instance so
    // cross-instance objects (e.g. a THREE.Color passed to dxf-viewer) work correctly.
    // onnxruntime-web: scoredit pins its own release; its scan runs on the copy transformers.js
    // uses, the one build-wasm.sh compiles and the F-Droid build packages. npm 9 ignores overrides.
    dedupe: ["pdfjs-dist", "pdf-lib", "three", "onnxruntime-web"],
    alias: [
      { find: "jsdom", replacement: new URL("./src/vendor/jsdom-stub.ts", import.meta.url).pathname },
      { find: /^@napi-rs\/canvas$/, replacement: new URL("./src/vendor/napi-canvas-stub.ts", import.meta.url).pathname },
      { find: /^vtk\.js$/, replacement: new URL("./src/vendor/vtk-stub.ts", import.meta.url).pathname },
      { find: /^pdfjs-dist\/legacy\/build\/pdf\.mjs$/, replacement: new URL("./src/vendor/pdfjs.ts", import.meta.url).pathname },
      { find: /^pdfjs-dist\/legacy\/build\/pdf\.worker\.mjs$/, replacement: new URL("./src/vendor/pdfjs-worker-stub.ts", import.meta.url).pathname },
      ...craftAliases,
      ...deckAliases,
      ...scanEngineAlias,
      pmdAlias,
    ],
  },
  server: { fs: { allow: [".", craftDir, pmdDir] } },
  // esbuild's dep pre-bundling mangles temml (richdoc's equation editor), making it error on every
  // LaTeX command; serve its raw ESM instead.
  // traceview starts its parser with new Worker(new URL(...)), which pre-bundling would break.
  // scoredit's pdf.js import is aliased to src/vendor/pdfjs.ts, whose ?url worker import the pre-bundler cannot load.
  optimizeDeps: { exclude: ["temml", "traceview", "pdfjs-dist/legacy/build/pdf.mjs", "pdfjs-dist/legacy/build/pdf.worker.mjs"], include: ["pbixview"] },
  build: {
    target: "es2022",
    // No sourcemaps in the shipped build: they were ~18MB of the dist (two-thirds of it),
    // bloating the APK and publishing source on Pages. The dev server still has its own.
    sourcemap: false,
    rollupOptions: {
      output: {
        // Dictionaries (ours and our libraries') in a folder per language, so the worker can tell them apart (sw-lib.mjs).
        chunkFileNames: (chunk) => (/\/(?:i18n|locales)\/[a-z]{2}(?:-TW)?\.[jt]s$/.test(chunk.facadeModuleId ?? "") ? "assets/lang/[name]/[hash].js" : "assets/[name]-[hash].js"),
      },
    },
  },
  test: {
    globals: true,
    environment: "node",
    include: ["src/**/*.test.ts"],
    setupFiles: ["./src/vendor/test-setup.ts"],
    // These dists import their modules without extensions, which node's resolver refuses.
    server: { deps: { inline: ["sheetedit", "richdoc", "scoredit", "geoedit", "imageview", "mediaplay", "subedit", "walletview", "pbixview", "localml", "@asciidoctor/core"] } },
    // The libarchive wasm is imported as a URL for the browser. Under node that string has
    // to be a filesystem path instead, or emscripten looks for it at the filesystem root.
    // Aliased here rather than made configurable in the app: it is the test environment
    // that differs, not the code.
    alias: [
      {
        find: "libarchive-wasm/dist/libarchive.wasm?url",
        replacement: new URL("./src/vendor/libarchive-wasm-url.ts", import.meta.url).pathname,
      },
      {
        find: "7z-wasm/7zz.wasm?url",
        replacement: new URL("./src/vendor/sevenzip-wasm-url.ts", import.meta.url).pathname,
      },
    ],
  },
});
