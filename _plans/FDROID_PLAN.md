# F-Droid build plan

Draft, 2026-09-22. Goal: an Omnitext build F-Droid accepts, built from source, run by hand once
in a while (not per commit). The Play build stays as it is.

## What F-Droid requires (f-droid.org/en/docs/Inclusion_Policy)

- 100% free toolchain, and the app built from source by F-Droid itself.
- Prebuilt binaries only from Maven Central, Google Maven and a few other listed repositories.
  WebAssembly shipped inside npm packages is not on that list: it has to be compiled from source
  during the build, or left out.
- No executable code downloaded at run time "without explicit user consent". Done: the consent
  prompt shipped 2026-09-22 (localml/consent + Settings > Downloads for AI features) asks before
  Tesseract and the onnxruntime files are fetched. The reviewer asked for more than consent
  (merge request 49770, point 2), so since 2026-10-03 the F-Droid build packages both engines
  instead (OMNITEXT_BUNDLE_TESSERACT=1, OMNITEXT_BUNDLE_ONNXRUNTIME=1): no AI feature downloads
  executable code any more. What they still fetch is data, the OCR language files and the
  translation, writing-assist and transcription models, and the prompt stays for those.
- No proprietary tracking or ads (none), anti-features labelled. Expect NonFreeNet for the model
  downloads from huggingface.co.

## Done first: the unused onnxruntime binary (2026-09-22)

The build shipped `ort-wasm-simd-threaded.asyncify.wasm` (23.5 MB, 5.7 MB compressed in the app
bundle) although transformers.js always loads onnxruntime from cdn.jsdelivr.net: confirmed in the
code and in a full translation run. The build now drops it (vite.config.ts), with a test that fails
if transformers.js stops loading from jsDelivr. The web build went from 72 MB to 49 MB (23.3 MB to
17.8 MB compressed pre-download), and F-Droid has no onnxruntime to build from source. Superseded
on 2026-10-03 for the F-Droid build only: it now compiles that one variant and ships it, since the
reviewer objects to the download. The web and Play builds still drop it and still download.

## The binaries, one by one

| Binary | Size | From | Build from source | Effort |
|---|---|---|---|---|
| ALAC decoder | 21 KB | mediaplay/alac (our repo) | `alac/build.sh` with emcc 4.0.7, sources in the package | Done: byte-identical |
| sql.js | 640 KB | npm sql.js | its Makefile, emcc 5.0.0 | Done: byte-identical |
| libav.js (AC-3/E-AC-3/DTS/TrueHD) | 820 KB | mediaplay/libav | libav.js v6.9.8.1, emcc 5.0.0 (mediaplay's copy rebuilt with that pin; same decoded audio) | Done: byte-identical |
| 7-Zip (write .7z) | 1.6 MB | npm 7z-wasm | 7-Zip 24.09 (GitHub release, checksum pinned) + 7z-wasm's patch, emcc 4.0.10, built WITHOUT RAR (unRAR licence is non-free for F-Droid; the app only writes .7z) | Done: identical with RAR, and the RAR-free build passes the archive tests |
| libarchive (read 7z/rar/xz/bz2) | 600 KB | npm libarchive-wasm | libarchive 3.7.7 + static OpenSSL 3.4.1, zlib, bzip2, xz (all checksums pinned), emcc 4.0.5 | Done: not byte-identical (cross-compiled, other prefix), reads all 13 upstream sample archives identically, app tests pass |
| libass (styled ASS subtitles) | 2.3 MB | npm @jellyfin/libass-wasm | JavascriptSubtitlesOctopus v4.2.4 with its pinned submodules (freetype, harfbuzz, fribidi, fontconfig, expat, brotli, libass), emcc 2.0.34 | Done: not byte-identical, renders a styled ASS test frame pixel-identical to npm's |
| hysnappy (Snappy in Parquet) | 3 KB | npm hyparquet-compressors, through hysnappy | plain clang targeting wasm32, no Emscripten, as its Makefile does | Done: not byte-identical (other clang), decodes the same bytes as npm's on five inputs both ways round |
| xzwasm (lone .xz) | 12 KB | npm xzwasm | xz-embedded + walloc at the pinned commit, Debian clang against its wasi-libc headers (upstream uses the WASI SDK) | Done: not byte-identical, decodes .xz of several sizes and both checksum types to the same bytes as npm's |
| @webtoon/psd (.psd) | 22 KB | npm @webtoon/psd | Rust wasm32 + wasm-bindgen (CLI built at the version Cargo.lock pins) + wasm-opt, Debian rustc and binaryen | Done: not byte-identical (other rustc), same exports and imports, 148 layer composites identical across the 10 upstream fixtures |
| libheif (HEIC) | 1.4 MB | npm libheif-js | libheif v1.23.2 + libde265 1.0.15 (checksum pinned), emcc 3.1.61, decoder only: no AOM, no x265, so nothing non-free | Done: byte-identical |
| Tesseract (OCR) | 3.9 MB | npm tesseract.js-core (fetched from jsDelivr at run time before this) | tesseract.js-core v6.1.2 through its own build-scripts with its nine pinned submodules (zlib, libtiff, openlibm, giflib, libpng, libjpeg, libwebp, leptonica, Balearica's tesseract fork), emcc 3.1.38, only the SIMD LSTM-only variant: the one the app loads. 15 min | Done: not byte-identical (the glue JS matches except for two wasm offsets; the wasm is 2.4 KB larger), reads four test images to exactly npm's text and confidence, and the packaged build OCRs in the app with no jsDelivr request but the language data |
| onnxruntime (translation, writing assist, transcription) | 23.7 MB | npm onnxruntime-web (fetched from jsDelivr at run time before this) | onnxruntime v1.26.0 (npm ships an untagged 1.26.0-dev snapshot of it) with upstream's own flags for this artifact (web.yml's wasm_Release job, WebGPU step: simd + threads + webgpu + webnn, reduced types, asyncify), emcc 4.0.23 from its emsdk submodule, only the asyncify variant: the one transformers.js asks for. 35 min | Done: not byte-identical (the glue JS matches except for the embedded wasm offsets; the wasm is 122 KB larger), runs an inference to the right answer, and in the packaged build a translation loads the engine from the package with no jsDelivr request |
| scoredit MP3 encoder (score audio export) | 127 KB | base64 in scoredit's dist/vendor/mp3-wasm.js | scoredit's wasm/mp3 (rusty_mp3 1.0.5, Apache-2.0) at the commit package-lock.json pins, fetched from GitHub; Rust 1.100.0 + binaryen 133 (both official releases, checksums pinned), as the shipped binary was made | Done 2026-11-14: differs only in panic path strings (the shipped binary carries its builder's CARGO_HOME; remapped to that path the output was byte-identical), and exports an MP3 that ffprobe reads |
| stb-vorbis (Ogg Vorbis in the SoundFont samples) | 84 KB | base64 in npm stb-vorbis (via scoredit's spessasynth_core) | its build-wasm.ts emcc call at v0.0.7, emcc 6.0.6 (its release workflow's pin, own emsdk checkout), __FILE__ mapped onto upstream's CI path | Done 2026-11-14: byte-identical; decodes a test .ogg and plays a recorded instrument into an MP3 export |

2026-11-14, the score editor: the sheet-music scan used to fetch onnxruntime from jsDelivr through
scoredit's own nested onnxruntime-web 1.31.1. Vite now dedupes it onto the onnxruntime-web
transformers.js uses (an npm override would not reach Debian's npm 9, which reports the lockfile
out of sync), and in the F-Droid build the scan imports its WebGPU bundle
(vite.config.ts alias) and loads the packaged ort/ pair, so jsDelivr is gone from its prompt too;
checked in a headless browser on that build (models from huggingface.co, engine from ort/). The
recorded instrument sounds scoredit downloads (scoredit-sounds, SoundFonts) are data, behind their
own prompt.

Also to check: the pdf.js wasm decoders (jbig2, openjpeg) are not in dist today, although scanned
PDFs need them (see the pdf.js memory note); find out how pdfedit loads them before the recipe.

## Shape of the F-Droid build

- One script in this repo, `scripts/fdroid/build-wasm.sh` (every binary above; run it locally
  in a clean Debian with `scripts/fdroid/in-docker.sh`), that compiles every binary above from
  pinned upstream sources with a pinned emsdk and writes them where the npm copies would be.
  The Play build never runs it.
- A recipe in fdroiddata (a merge request to F-Droid, which the user submits): checkout a tag,
  install emsdk, run the script, `npm ci`, `npm run build`, `npx cap sync android`, gradle
  assembleRelease, with F-Droid's scanner told to delete the npm binaries that the script replaces.
- Cadence: F-Droid builds new tags it recognizes. Tagging `fdroid-<version>` by hand, and setting
  the recipe to follow that pattern, gives the "run manually once in a while" cadence.
- Fallback per binary: if one resists a clean source build, the F-Droid build can leave that
  feature out (the app already copes: files it cannot decode open in the hex view or with a
  notice), and say so in the description.

## Order

1. Build script: done 2026-09-22 for the six that ship as .wasm files, each checked against npm
   (byte-identical, or by behaviour where the build environment differs). The four that ship as
   base64 inside JavaScript followed on 2026-10-03, after an F-Droid reviewer found them: the
   script only looked for .wasm files, so they had been missed (merge request 49770, point 4).
2. Dry run: done 2026-09-22. `fdroid build --on-server` in F-Droid's own image
   (registry.gitlab.com/fdroid/docker-executable-fdroidserver, Debian 13) builds
   app.omnitext_10600.apk (21.8 MB) from the recipe, scanner included. What it took: untracking a
   committed public/alac copy (the scanner's only finding), Node 24 like CI (npm 10 misreads the
   lockfile; since then Debian's own Node 20 + npm 9, at the reviewer's request), libtool-bin, a libtoolize wrapper for fontconfig on Debian 13, serial worker build.
   To repeat it: see "Dry run" below.
3. Store texts and images: done (fastlane/metadata/android/en-US/, from the Play listing with
   the updated privacy wording). First F-Droid version: 1.7 (10700), tagged fdroid-1.7 on the
   same commit as the Play 1.7 build.
4. The user submits the fdroiddata merge request (scripts/fdroid/app.omnitext.yml as
   metadata/app.omnitext.yml).

## Dry run

In a scratch folder: `metadata/app.omnitext.yml` (the recipe with `commit:` set to a pushed commit
until the tag exists), `config.yml` with `sdk_path: $ANDROID_HOME` (mode 600), fdroiddata's
`config/` folder (for lint), and a clone of the repository at `build/app.omnitext` (this
fdroidserver does not clone it itself). Then:

    docker run --rm -v "$PWD:/repo" -w /repo \
      registry.gitlab.com/fdroid/docker-executable-fdroidserver:master \
      build --verbose --on-server --no-tarball app.omnitext:10600

`--on-server` is what runs the recipe's sudo block (packages, Node), as F-Droid's CI does.

## The recipe carries one version

F-Droid wants the recipe to build the version being included, not the ones before it, and we have
sent it two versions twice. `scripts/fdroid/check-recipe.mjs` refuses that, along with a
versionCode that does not follow the versionName, a `commit:` that is not a full hash, and a
CurrentVersion that has fallen behind the build. It runs in the test suite against our copy, and
`scripts/fdroid/install-recipe-hook.sh` puts it in front of commits in the fdroiddata clone
(hooks are not cloned, so run it once per checkout).

## Release (reproducible build)

F-Droid rebuilds each version and publishes our signed APK when its build matches it byte for
byte (recipe: Binaries + AllowedAPKSigningKeys). Two dry runs of 1.7 gave the same SHA-256. Per
release: bump fdroidVersionCode/versionName, tag fdroid-<version>, put that tag's full commit hash
in the recipe's `commit:` (F-Droid refuses a tag or branch there), run the dry run above, then
`scripts/fdroid/sign-apk.sh <dry-run>/unsigned/app.omnitext_<code>.apk <version>` (the user types
the key password), and attach the omnitext-fdroid-<version>.apk it writes next to the unsigned one
to a GitHub release on the fdroid-<version> tag. Never realign or rebuild the APK between the dry run and signing. Before the release exists the dry run builds, then stops with "Downloading Binaries ... failed" (404) and leaves the APK out of unsigned/: copy build/app.omnitext/android/app/build/outputs/apk/release/app-release-unsigned.apk to unsigned/app.omnitext_<code>.apk and sign that.

Since the inclusion (fdroiddata MR !49770 merged 2026-11-16 with 2.2), there is no merge request
per release. The recipe's `AutoUpdateMode: Version` with `UpdateCheckMode: Tags ^fdroid-` lets
F-Droid's update bot find each new fdroid-<version> tag, read the version from build.gradle there
and add the build itself; its build server then checks it against the APK at the `Binaries:` URL.
So the signed APK must be on the GitHub release when the tag goes out (create both together), or
that version fails the reproducibility check. `scripts/fdroid/app.omnitext.yml` stays as the
input of our own dry runs; the fdroiddata fork's `omnitext` branch is no longer used.

Reproducibility rests on two things the wasm build does on purpose: libass is built at a fixed
absolute path (fontconfig bakes its prefix in), and old Emscripten versions get their system
library sources sorted (emsdk-sort-sources.py), because otherwise the cached libc, and the layout
of everything linked against it, follow each machine's directory order. F-Droid's own CI built
1.7 byte for byte after both.

## Toolchains the recipe expects (recorded 2026-12-01)

Pinned by us, in scripts/fdroid/build-wasm.sh (checksums in the script):

- Rust 1.99.1 (PDF and deck engines; the same release craftbridge's `rust-toolchain.toml` pins for
  CI and local builds) and Rust 1.100.0 (scoredit's MP3 encoder), from static.rust-lang.org.
- binaryen 133 (wasm-opt for the engines and the MP3 encoder), from its GitHub release. Since
  2026-12-01 the engines go through wasm-opt here too (SKIP_WASM_OPT dropped), so the F-Droid
  engine is built like the CI one. Debian's binaryen (120) cannot be used for them: it drops target
  features the engines emit.
- Emscripten per binary (2.0.34, 3.1.38, 3.1.61, 4.0.5, 4.0.7, 4.0.10, 5.0.0), via emsdk tags.
- fdroidserver's image for our dry runs: pinned by digest in scripts/fdroid/dry-run.sh.

Not pinned: the Debian 13 (trixie) packages the recipe's `sudo:` block installs. As of this date
they are nodejs 20.19.2, npm 9.2.0, rustc/cargo 1.85.1 (used for @webtoon/psd), binaryen 120 (psd's
wasm-opt -O), clang/lld 19, wasi-libc 0.0~git20241209, cmake 3.31.6, python3 3.13.5,
protobuf-compiler 3.21.12. A trixie point release can move them and change a binary, which shows
up as a failed reproducibility check rather than a build error. Pinning them would need a change
in fdroiddata (installing exact versions, or from snapshot.debian.org, in the `sudo:` block), so it
is not done in our copy of the recipe; propose it upstream only if a point release actually
breaks a build. The psd decoder could also move to the pinned Rust and binaryen in build-wasm.sh,
which needs no recipe change.
