# Developing Omnitext

Omnitext is a browser-only, format-agnostic editor: a small core plus modules. This page is
the developer view. The [README](../README.md) is the user one.

## Architecture in one breath

The text (or, for binary files, the bytes) is the source of truth. Three module kinds plug
into a small core:

- **Format**: parses a file type into an opaque, format-owned model and serializes it back
  (region-splice, so untouched regions stay byte-identical).
- **Editor**: an editing surface that consumes a model or a generic view.
- **Tool**: a cross-cutting capability (diff, history, collaboration).

The core (event bus, registries, host API, editor resolution) knows about none of them
specifically: it picks an editor per format (native pairing, then generic view, then text
fallback), and every file can always fall back to the text editor. Binary formats delegate the
full round trip to a dedicated editor. The core imports no parser and no DOM editor widget.

Read-only surfaces (preview, rtf, image, media, archive and hex viewers) carry a `readOnly`
flag, so the app hides Save for them. Switching the View keeps the previous editor alive, so
its undo history survives a round trip.

A file is matched to a format by its extension first. When the name says nothing useful (`.bin`,
no extension, `application/octet-stream`) or the bytes are binary behind a text extension,
`src/core/sniff.ts` reads the head of the file (magic numbers, and the `mimetype` or
`[Content_Types].xml` entry of a zip) and picks the format from its content.

The app chrome follows the light/dark theme; documents are shown as authored (light, as they
print). The "Dark document pages in dark mode" setting puts `data-doc-canvas="dark"` and
sheetedit's `data-sheet-canvas="dark"` on the root while the app is dark: `src/app.css` then
inverts the lightness of document and PDF pages (pictures turned back), and sheetedit uses its
dark grid.

Third-party editors load on demand: [svgedit](https://github.com/SVG-Edit/svgedit) for SVG,
[latex.js](https://github.com/michael-brade/LaTeX.js) for the LaTeX preview (its TikZ pictures drawn by
[tikzkit](https://github.com/gezhi-io/tikzkit) in a worker, chemfig molecules by our own
src/formats/chemfig.ts, \ce formulas by KaTeX's mhchem),
[Mermaid](https://github.com/mermaid-js/mermaid) 11 and [viz-js](https://github.com/mdaines/viz-js)
(Graphviz in wasm, EPL-1.0: shipped unmodified, credited with its source link in the README) for
diagrams in the Markdown (rich view and preview), AsciiDoc and notebook previews and in .mmd and
.gv files (src/editors/preview-diagrams.ts; Mermaid 11 because 12 adds elkjs),
[rtf.js](https://github.com/tbluemel/rtf.js) for RTF, and
[Filerobot](https://github.com/scaleflex/filerobot-image-editor) for image editing. Archives
use [fflate](https://github.com/101arrowz/fflate) plus a small built-in tar codec.

## Collaboration

Collaboration is a Tool plus one small binding per editor. The Tool owns the session,
presence, the transfer of the file to a joiner and the payload channel for images; the binding
is the only part that knows what a paragraph or a cue is.

The shared state is a [Yjs](https://github.com/yjs/yjs) document over WebRTC
([Trystero](https://github.com/dmotz/trystero)), and every editor library grew the same small
contract for it: report what a local edit touched, take a peer's change without reporting it
back, and hand undo to the host so one person's Ctrl+Z cannot take back another's work.

It covers what those editors can actually change: not only the text, but the style table of a
subtitle file, a workbook's sheets, images, charts, pivots, named ranges and query
definitions, and a document's headers, footnotes, comments and tracked changes. A change is
sent as the smallest edit that explains it rather than as a new copy of the whole thing, so a
cue's timing and its wording are separate edits.

Optionally the person who shared the link approves each newcomer before they get the document.
That is a courtesy, not a security boundary, and the app says so.

## In-house libraries

The dedicated editor libraries live in their own MIT repos and are consumed here as git
dependencies, so each one is reusable on its own:
[richdoc](https://github.com/hikashop-nicolas/richdoc) (DOCX, ODT, DOC),
[sheetedit](https://github.com/hikashop-nicolas/sheetedit) (XLSX, ODS),
[scoredit](https://github.com/hikashop-nicolas/scoredit) (sheet music),
[subedit](https://github.com/hikashop-nicolas/subedit) (subtitles),
[geoedit](https://github.com/hikashop-nicolas/geoedit) (maps),
[mediaplay](https://github.com/hikashop-nicolas/mediaplay) (audio and video),
[imageview](https://github.com/hikashop-nicolas/imageview) (pictures),
[walletview](https://github.com/hikashop-nicolas/walletview) (wallet passes),
[cadview](https://github.com/hikashop-nicolas/cadview) (DXF and DWG, a fork of dxf-viewer) and
[fontshelf](https://github.com/hikashop-nicolas/fontshelf) (the font menus and installed or
downloaded fonts every editor shares). Those libraries have their own libraries in turn:
sheetedit's Power Query engine ([mlang](https://github.com/hikashop-nicolas/mlang)) and VBA
engine ([vbalang](https://github.com/hikashop-nicolas/vbalang)), and the shared on-device OCR
and translation models ([localml](https://github.com/hikashop-nicolas/localml)). The PDF and
PowerPoint engines come through [craftbridge](https://github.com/hikashop-nicolas/craftbridge),
built into `vendor/craftbridge` (see below).

Every library ships the same interface languages as the app and takes the app's language from
it (`setLocale`); adding a language means adding it to each of them.

They are pinned in `package-lock.json`. `npm run bump-libs` reinstalls all of them, then
typechecks and runs the tests.

`onnxruntime-web`, which transformers.js runs the OCR, translation and transcription models on,
comes in through localml, which asks for `@huggingface/transformers` 4.3.0 or newer: 4.2.0 pins
an onnxruntime-web 1.25.x build, and 1.25.x and 1.26.x refuse the q8 encoder-decoder exports
translation uses, so Translate would fail to load a model on any device with no WebGPU. There is
no `overrides` pin, since npm 9 (what the F-Droid build runs) ignores overrides.
`src/onnxruntime-version.test.ts` guards the version that actually resolves;
`node scripts/check-translate-wasm.mjs` does the real load against `npm run dev` and is run by
hand, since the models are 500 to 800 MB. Re-check both when localml or transformers.js moves.

Bundled once on purpose:
- **transformers.js:** localml runs every transformers.js task (generate, translate, and subedit's
  transcription) in one worker file, so the library ships once. A worker can't share chunks
  with other workers.
- **pdf.js:** `src/vendor/pdfjs.ts` is the only copy, the modern build with its minified worker.
  vite.config aliases scoredit's legacy-build imports to it, and replaces the legacy worker with
  a stub, since a set workerSrc means it is never loaded.
- **vtk.js:** aliased to a throwing stub. geojs loads it in a try/catch for a renderer geoedit
  doesn't use.

## Scripts

```
npm run dev        # Vite dev server
npm test           # unit + integration tests (Vitest); judge a run by its exit code
npm run typecheck  # tsc on src/, then on vite.config.ts and scripts/ (tsconfig.node.json)
npm run typecheck:craftbridge  # src/ against the real craftbridge (CRAFTBRIDGE_DIR) instead of src/stubs
npm run build      # typecheck + production build into dist/ (needs the PDF engine, see below)
npm run preview    # serve the production build
npm run bump-libs  # reinstall the in-house libraries at their latest commits, then test
npm run cap:sync   # build, then sync the Android (Capacitor) project
npm run android:open  # open the Android project in Android Studio
npm run sync:manifest  # rebuild the PWA file handlers and the Android intent filter types from src/formats
npm run hooks:install  # pre-commit hook: refuses a commit that leaves the manifest out of sync (CI checks too)
```

`npm run test:doc-corpus` checks the AsciiDoc, Markdown and LaTeX previews and highlighters against about
2,800 real documents: the docs of Asciidoctor, Asciidoctor PDF, git and Spring, GitHub's and MDN's docs,
popular READMEs, LaTeX examples, CVs, a thesis template and LaTeX's own documentation, plus the CommonMark and
GFM spec examples and LaTeX.js's fixtures. `node scripts/doc-corpus.mjs` fetches them first, each repository at the commit pinned in `scripts/doc-corpus.sources.json`, into `corpus/docs/` (gitignored: the documents belong to their authors and are never committed). With the Ruby `asciidoctor` gem installed it also writes Ruby Asciidoctor's HTML, which the AsciiDoc output is compared with. The run writes every difference it finds to `corpus/docs/report.json`. Change a pinned commit, then run the script with `--refresh`, to check against newer documents.

LaTeX.js comes from the `omnitext` branch of our fork (hikashop-nicolas/LaTeX.js): upstream master plus
our open PRs, with its build committed. After changing that branch, run `npm install
latex.js@github:hikashop-nicolas/LaTeX.js#omnitext` and `node scripts/copy-latex-assets.mjs`. Go back to the
npm release once upstream has released our changes.

tikzkit embeds 4 MB of fonts in every SVG; the build swaps that data for an empty stub (vite.config.ts)
and `scripts/copy-tikzkit-fonts.mjs` copies its Computer Modern faces to `public/tikzkit/fonts/`, loaded
on use. Its math faces come from KaTeX's fonts and Heros from the system's Helvetica or Arial
(src/editors/latex-drawings.ts). The worker and the fonts are cached on first use, not precached.

The PDF editor runs on a Rust engine compiled to wasm. Build it once with `scripts/build-craftbridge.sh`
(a Rust toolchain with the wasm32-unknown-unknown target, and git; add binaryen 133 or newer for a smaller
module), then build the app with `CRAFTBRIDGE_DIR=$PWD/vendor/craftbridge npm run build`. The dev server and
the tests do not need it; `OMNITEXT_NO_PDF_ENGINE=1 npm run build` builds an app with no PDF editor. Without the engines (that build, or the dev server
with no `CRAFTBRIDGE_DIR`) PDF and presentation files (.pptx, .ppt, .odp) open in the read-only hex viewer.
The Japanese, Simplified Chinese and Korean faces are not inside the engine modules: the build copies them to
`wasm/fonts/` and the editors load them at run time (`pdfFontFaces` for the PDF engine, `deckFontUrls` for the deck
engine), so one copy serves both. The service worker leaves both engines' wasm and these faces out of
its precache (`scripts/sw-lib.mjs`): each is cached the first time it is used, and later updates keep it. Crates off the drawing path are built for size (`scripts/size-profile.sh` in craftbridge);
building everything for size made rendering several times slower.

## Layout

```
src/core/      engine, event bus, registries, editor resolution, host types, encoding,
               content sniffing, session store, recent files, print, archive + tar codec
src/editors/   editing surfaces (codemirror, table, tree, preview, quill, milkdown, pdfcraft,
               pptxcraft, docx, odt, doc, sheet, score, subtitle, svgeditor, geoeditor,
               latexpreview, filerobot image editor) and read-only viewers (rtf, epub,
               ebookviewer, image, media, archive, psdviewer, aiviewer, fontviewer,
               sqliteviewer, parquetviewer, ipynbviewer, pmdviewer, emailviewer, pimviewer, walletviewer,
               tiffviewer, heicviewer, rawviewer, torrentviewer, model3dviewer, dxfviewer,
               dicomviewer, traceviewer, profileviewer, recordsviewer, binary/hex)
src/formats/   format modules (json/json5/yaml/xml/toml/ini/markdown/html/css/js/ts/python/
               sql/shell/dotenv/properties, latex, svg, geojson/kml/kmz/gpx/topojson/wkt/shp,
               pdf, docx/odt/doc, xlsx/xlsm/ods/xls, pptx/ppt/odp, epub and ebooks, rtf, psd, ai, font,
               sqlite, parquet/arrow, ipynb, pmd, eml/msg, ics/vcf, pkpass/healthcard/bcbp, subtitles
               (srt/vtt/ass/ssa/lrc/sbv/sami/ttml/microdvd/mpl2/ttxt/YouTube), music
               (musicxml/mxl/mscz/mscx/abc/Guitar Pro/midi), tiff, heic, raw, torrent, model3d,
               dxf/dwg, dicom, traces (Perfetto, Chrome JSON, systrace), CPU profiles (pprof, perf,
               simpleperf, Gecko, cpuprofile, speedscope, collapsed stacks), the codemirror-formats long-tail table, and binary-viewers for
               images/media/archives)
src/i18n/      app-shell translations (en, fr, de, es, it, pt, pl, ru, tr, ja, ko, zh) + auto-detect
src/tools/     cross-cutting tools (history / diff, collaboration)
src/settings*  user settings and the settings dialog
src/main.ts    the app: registers modules, wiring, open/save, detection, autosave, recovery
```

The shell is about 90 KB gzipped (JS and CSS, measured December 2026); every editor is a separate
chunk, loaded the first time a file needs it. To measure it, build into a scratch folder
(`OMNITEXT_NO_PDF_ENGINE=1 npx vite build --outDir /tmp/dist-boot`) and gzip the scripts and
stylesheets `index.html` references.

## Adding a format or an editor

1. **Descriptor and impl.** A format is `src/formats/<id>.ts` (a `FormatDescriptor`: manifest
   with id, extensions, MIME types and `nativeEditor`, a cheap `detect`, and
   `load: () => import("./<id>.impl")`) plus `src/formats/<id>.impl.ts` (parse and serialize;
   `textImpl` and `passthroughBinary` in `src/formats/_util.ts` cover the common cases). An
   editor is `src/editors/<id>.ts` (an `EditorDescriptor` with `consumesViews`, `readOnly` when
   it cannot save) plus `src/editors/<id>.impl.ts`. A descriptor never imports its impl or a
   heavy library statically: that keeps it out of the boot chunk.
2. **Registration.** Import the descriptor in `src/app/modules.ts` and register it in
   `createEngine()`; add a format to `NEW_FORMATS` only if the New dialog should offer it.
3. **Open with.** Run `npm run sync:manifest` so the installed PWA (by extension) and the
   Android app (by MIME type, the generated block in `AndroidManifest.xml`) offer the new format;
   the pre-commit hook and CI fail while either is out of sync.
4. **Sniffing (optional).** If the format has a magic number or a zip `mimetype`, teach
   `src/core/sniff.ts` (or give the descriptor `sniffBytes`) so a file with a useless name
   still opens in it.
5. **Labels.** Add the editor's label under `app.editors.<id>` and any UI strings in all 26
   locales in `src/i18n/`, appended at the end of their section, never reordered. The i18n tests
   check key, plural and placeholder parity, and that every literal `t("...")` key exists in en.
6. **Tests.** A `<id>.test.ts` next to the impl for parse and serialize round trips (untouched
   bytes stay identical), plus the shared suites: `src/formats/detect-all.test.ts` for
   detection, and the editor lifecycle test, which mounts and disposes every registered editor
   and fails on leaked listeners or timers.

### Editor lifecycle

The same for every editor (`EditorInstance` in `src/core/types.ts`):

- `mount()` runs once, into a container the host owns. It may throw: the host then still calls
  `dispose()` and falls back to another view, so `dispose()` must cope with a half-done mount.
- While its document is open, an instance may be hidden and shown again (switching views keeps
  it alive). It must not assume it is visible, and takes focus only when asked.
- `onChange` may fire at any time; the host ignores calls from an instance that is no longer
  the current one.
- `dispose()` runs once, when the document closes or another one opens. It removes everything
  the editor added outside its container (listeners on window or document, popups on body,
  observers, timers, workers, audio) and lets go of what it holds; the host then removes the
  container. A throw from `dispose()` is ignored, so do the clean-up before anything that can
  throw.

Two tests hold editors to this: the lifecycle unit test above, and the browser suite's
`teardown` step, which opens every round-trip file three times over in one page and fails if
DOM nodes or listeners keep growing.

## Format coverage, and what does the work

- **Text and code** (CodeMirror, highlighting and validation): JSON, JSON5, YAML, XML, TOML,
  INI, Markdown, HTML, CSS, JS/TS, Python, SQL, shell, `.env`, `.properties`, plus about sixty
  more languages: C/C++/C#/Java, Rust, Go, Ruby, Perl, Lua, Haskell, Swift, Kotlin, Scala, R,
  Julia, Fortran, COBOL, Pascal, Clojure/Lisp/Scheme, PowerShell, assembly, SCSS/LESS, diff,
  reStructuredText, AsciiDoc, BibTeX, logs and more.
- **LaTeX**: `.tex` with highlighting and a live rendered HTML preview (latex.js).
- **SVG**: a WYSIWYG vector editor ([svgedit](https://github.com/SVG-Edit/svgedit)), with the
  XML source one click away in the View switcher.
- **Maps**: GeoJSON, KML, KMZ and GPX in an interactive map editor
  ([geoedit](https://github.com/hikashop-nicolas/geoedit)): draw and reshape features, edit
  properties and colours, measure distance and area, undo/redo, all spliced back into the file
  byte for byte. TopoJSON, WKT and Shapefiles (`.shp`) open read-only.
- **Sheet music**: MusicXML and MXL, MuseScore (`.mscz`, `.mscx`), Guitar Pro 3 to 7, ABC
  and MIDI in a score editor ([scoredit](https://github.com/hikashop-nicolas/scoredit)):
  engraved, played with recorded instruments, practised with a MIDI keyboard, edited, and
  MIDI saved back in place.
- **Subtitles**: SRT, WebVTT, ASS and SSA (plus LRC, SBV, SAMI, TTML/DFXP, MicroDVD, MPL2,
  MPEG-4 timed text and YouTube's formats) in a subtitle editor
  ([subedit](https://github.com/hikashop-nicolas/subedit)): cue list with per-cue timing and
  text, a media preview with a waveform timeline to retime cues, an ASS style picker, and
  automatic transcription and translation, byte-preserving throughout.
- **Design files** (read-only): PSD renders the flattened composite and the layer tree
  ([@webtoon/psd](https://github.com/webtoon/psd)); AI renders its PDF-compatible artwork via
  pdf.js.
- **Fonts** (read-only): TTF, OTF, WOFF and WOFF2 show a specimen, a glyph grid and the name table
  ([opentype.js](https://github.com/opentypejs/opentype.js)). WOFF2 is rebuilt into a plain font
  first (src/formats/woff2.ts, after the W3C WOFF2 spec), with brotli.js's decoder pinned at 1.3.3,
  the last release by its original author.
- **Data**: SQLite (`.db`, `.sqlite`) opens a table browser with an ad-hoc query box
  ([sql.js](https://github.com/sql-js/sql.js)); Parquet and Arrow/Feather open as a grid with
  column types ([hyparquet](https://github.com/hyparam/hyparquet),
  [apache-arrow](https://github.com/apache/arrow)); Jupyter notebooks render markdown, code and
  output cells ([notebookjs](https://github.com/jsvine/notebookjs)) and stay editable as raw
  JSON.
- **Portable Markdown** (experimental, read-only): `.pmd` files whose first line is `%PMD-`
  are laid out into fixed pages by the reference engine of
  [pmd-rs](https://github.com/portable-markdown/pmd-rs), compiled to wasm by
  `scripts/build-pmd.sh` at the commit in `pmd.rev` (CI and the F-Droid build run it; a build
  without `vendor/pmd/pmd.wasm` leaves the viewer out). Each page is the engine's SVG in an
  `<img>`, so nothing in a file runs; the text editor edits the file losslessly.
- **3D and CAD** (read-only): STL, PLY, OBJ, glTF and GLB in a WebGL viewer
  ([three.js](https://github.com/mrdoob/three.js)); DXF and DWG drawings in a 2D CAD viewer
  with layers, pan and zoom ([cadview](https://github.com/hikashop-nicolas/cadview), a fork
  of [dxf-viewer](https://github.com/vagran/dxf-viewer) that adds DWG).
- **DICOM** (`.dcm`, read-only): the image with window/level plus the tag metadata
  ([dicom-parser](https://github.com/cornerstonejs/dicomParser)).
- **Email and contacts** (read-only): `.eml` and Outlook `.msg` render headers, body and
  attachments with remote content blocked; `.ics` events and `.vcf` contacts render as cards
  ([ical.js](https://github.com/kewisch/ical.js)) and stay editable as text.
- **Structured surfaces**: CSV/TSV as an editable grid, JSON as a tree, HTML and Markdown as
  rich text (Quill / Milkdown), plus a read-only HTML preview.
- **Binary documents**, each edited in place through a dedicated standalone library: PDF
  (the [PdfCraft](https://github.com/storytold/pdfcraft) Rust engine compiled to wasm, through
  [craftbridge](https://github.com/hikashop-nicolas/craftbridge); build it with
  `scripts/build-craftbridge.sh`), PPTX (the [DeckCraft](https://github.com/storytold/deckcraft) engine, built the same way), DOCX, ODT and
  the older DOC ([richdoc](https://github.com/hikashop-nicolas/richdoc), with comments, tracked
  changes, shapes and pictures), XLSX, ODS and XLSM
  ([sheetedit](https://github.com/hikashop-nicolas/sheetedit), formula-aware, with chart and
  pivot create/edit, a Power Query editor, a Name Manager, VBA macros that run and can be
  edited, and numbers and formulas in the user's regional conventions, stored invariant).
  Legacy .xls (and HTML or Excel 2003 XML saved as .xls) opens in the same editor and saves back
  as .xls.
- **Wallet passes** (read-only, [walletview](https://github.com/hikashop-nicolas/walletview)):
  Apple Wallet `.pkpass`, SMART Health Cards and boarding-pass barcodes.
- **Power BI** (read-only, pbixview and daxlang): `.pbix` report pages, tables, formulas and queries.
- **Chemistry** (read-only, `chemviewer` on [OpenChemLib](https://github.com/cheminfo/openchemlib-js)):
  `.mol`, `.sdf`, `.rxn` and SMILES, drawn with formula and molar mass. A `.smi` goes to SMILES only
  when its first line reads as SMILES with no markup; otherwise it stays SAMI captions.
- **RTF** (read-only): [rtf.js](https://github.com/tbluemel/rtf.js).
- **PPTX**: edited on DeckCraft's engine (pptxcraft: slide strip, format panel, insert and tools menus, slideshow with
  transitions and animations, presenter view). PowerPoint 97-2003 `.ppt`, `.pps` and `.pot`, and LibreOffice `.odp`, `.otp`
  and flat `.fodp`, open in the same editor and save back in their own format; File offers a `.pptx` export. Builds without the engine open them in the hex viewer. The plan is in
  `_plans/PPTX_EDITING_PLAN.md`.
- **EPUB, MOBI, AZW3 and FB2** (read-only, DRM-free only): one reader on
  [foliate-js](https://github.com/johnfactotum/foliate-js), with contents and a position slider. Book pages get a
  CSP meta that blocks scripts, since foliate's iframes allow them (src/editors/ebook-harden.ts).
- **HEIC/HEIF** (read-only): decoded to a canvas
  ([libheif-js](https://github.com/catdad-experiments/libheif-js)).
- **Camera RAW** (CR2/CR3, NEF, ARW, DNG and friends, read-only): the embedded JPEG preview
  plus the EXIF shot metadata ([exifr](https://github.com/MikeKovarik/exifr)).
- **Images** (PNG, JPG, GIF, WebP, AVIF, BMP, ICO): a read-only viewer by default; the View
  switcher opens the image editor
  ([Filerobot](https://github.com/scaleflex/filerobot-image-editor): crop, rotate, flip,
  resize, filters, annotate, draw, text). Editing re-encodes the raster, and an animated GIF
  flattens to one frame.
- **Audio and video**: the [mediaplay](https://github.com/hikashop-nicolas/mediaplay) library,
  with its own control bar and hover thumbnails on the timeline. The common web formats plus
  `.mkv`, `.mov`, `.mts`/`.m2ts`, `.3gp` and friends; when the browser cannot play a container
  directly, the file is repackaged in memory
  ([mediabunny](https://github.com/Vanilagy/mediabunny), loaded on demand) and played without
  re-encoding. Dolby AC-3 and E-AC-3, which no browser decodes, are decoded by a bundled FFmpeg
  WASM decoder and played in sync with the video (DTS and TrueHD show a clear notice). Apple
  Lossless, which only Safari plays, is decoded by a 21 KB WASM build of Apple's own decoder,
  fetched only when a file turns out to be ALAC. Text subtitles embedded in MKV/WebM (SRT, ASS,
  WebVTT, UTF-8 including CJK) are extracted, with a menu to switch subtitle tracks, load an
  external `.srt`/`.ass`/`.vtt` (legacy encodings auto-detected) and switch audio tracks. ASS
  renders fully styled via [libass](https://github.com/libass/JavascriptSubtitlesOctopus)
  (WASM, on demand) using the fonts embedded in the file, karaoke included. Shortcuts: space,
  F, M, S/D (speed, remembered across files), C, arrows.
- **Archives**: `.zip`/`.jar`/`.cbz`, `.tar`, `.tar.gz`/`.tgz` and `.gz` via
  [fflate](https://github.com/101arrowz/fflate), plus 7z, RAR and tar.xz / tar.bz2 via
  [libarchive-wasm](https://github.com/nika-begiashvili/libarchivejs) (on demand). Browse
  entries, open one inside Omnitext, extract it, or (zip and tar family) edit it and save it
  back into the archive.
- **Anything else**: a file whose name says nothing is recognised by its content (see the
  architecture above); unknown text opens in the code editor, truly binary files in the hex
  viewer, so nothing ever fails to open.

**Local-first**. IndexedDB stores recovery snapshots. The save path in `src/app/save.ts`
keeps the editor baseline separate from the encoded bytes. CodeMirror uses one internal
position per newline. `src/editors/code-lines.ts` restores disk separators on read and
tracks mixed separators through edits and history. Structured editors that produce LF
can save with the source CRLF or CR convention. They may normalize mixed endings.
An edited legacy file may use a different byte sequence for a character with duplicate
mappings. Untouched text can reuse the source bytes.

For a reproducible text benchmark, follow the commands in `scripts/bench-text.ts`.
The result measures the CodeMirror state update and dirty check, excluding rendering,
lint and autosave. Run on a quiet machine and compare several runs.

## Android

The Android app is the same web build wrapped with Capacitor (`android/`), registered in
Android's "Open with" chooser. `npm run cap:sync` builds the web app and syncs it into the
project. It ships three ways:

- **Google Play**: an app bundle built by CI; see `_plans/PLAY_STORE.md` for the per-release
  steps and notes (`store-assets/whats-new-<version>.txt`).
- **F-Droid**: F-Droid builds each `fdroid-<version>` tag itself and checks it byte for byte
  against our signed APK on the GitHub release of that tag (reproducible build). Per release:
  bump `fdroidVersionCode` and `versionName` in `android/app/build.gradle`, add
  `fastlane/metadata/android/en-US/changelogs/<versionCode>.txt`, update the recipe copy in
  `scripts/fdroid/app.omnitext.yml`, run `scripts/fdroid/dry-run.sh`, sign its APK with
  `scripts/fdroid/sign-apk.sh`, then push the tag and create the release with the signed APK
  together. Details in `_plans/FDROID_PLAN.md`.
- **Direct APK**: the `android-latest` release, rebuilt from `main` by CI.

## Licensing

Omnitext is MIT, and so are the in-house libraries. Two bundled libraries are LGPL rather than
MIT, each loaded on demand as its own WebAssembly module and neither inlined into the app: the
libav.js audio decoders (`public/libav/NOTICE.md`) and 7-Zip, used to write `.7z` archives
(`public/7z/NOTICE.md`). Using them does not change Omnitext's own licence.
