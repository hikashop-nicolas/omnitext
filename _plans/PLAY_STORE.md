# Omnitext on Google Play

Published. This is the standing runbook for shipping a release, plus the console
answers and listing copy, kept so they stay consistent between releases.

The original publication checklist (account creation, the 12-tester/14-day closed test,
policy declarations, the first production submission) is done and archived in
`archive/PLAY_STORE_PUBLICATION.md`.

## Shipping a release

1. Bump `versionName` in `android/app/build.gradle`. The version code comes from CI
   (the run number), so it always increases on its own and never needs touching.
2. Write the release notes and add a row to the table below. Bullet points only, no intro and no closing line.
   - `store-assets/whats-new-<version>.txt`: English, also copied to
     `fastlane/metadata/android/en-US/changelogs/<versionCode>.txt` for F-Droid.
   - `store-assets/whats-new-<version>.play.txt`: always, the notes in all 28 store languages in the format the
     console's text area takes (`<en-US>`, the bullets, `</en-US>`, then the next language), en-US first. At most 500
     characters per language; `whats-new-2.15.play.txt` is the model. Check it with
     `node store-assets/check-notes.mjs store-assets/whats-new-<version>.play.txt`.
3. Push to `main`. The "Build, deploy and APK" workflow (android.yml) produces a signed AAB.
4. `gh run download <run-id> -n play-aab` to get `omnitext.aab`.
5. Upload it to the Play Console track, replace the whole content of the release notes text area with
   `whats-new-<version>.play.txt`, and roll out.

## Releases

| versionName | Notes file | Summary |
|---|---|---|
| 1.0 | (initial) | First closed-test build (2026-07-09). |
| 1.1 | `store-assets/whats-new-1.1.txt` | .doc editing, spreadsheet charts/pivots/Power Query, subtitle editor, media player, many new viewers, map editor, command palette, themes. |
| 1.2 | `store-assets/whats-new-1.2.txt` | Spreadsheet VBA macros, form/ActiveX controls, printing, protection, freeze/split panes, outline grouping; richer .doc editing; ALAC audio; the Android "Open with" fix for large files; version-history fixes. |
| 1.3 | `store-assets/whats-new-1.3.txt` | Live collaboration (invite-only, with cursors and chat), printing through Android, DWG/DXF drawings, the build number and update check in Settings, the "Open with" recovery fix. |
| 1.4 | `store-assets/whats-new-1.4.txt` | Spanish, German, Portuguese, Russian and Chinese; spreadsheet shapes (gallery, rotation, format bar), coloured sheet tabs, a grid that grows as you scroll, cells that keep their formatting when selected; .7z save-back, lone .xz/.bz2; opening a file whose type nobody recognises. |
| 1.5 | `store-assets/whats-new-1.5.txt` | Start screen (open, create, recent files); Android Open uses the system picker and Save writes back to the opened file; recent files in the Android app and in Chrome/Edge; a saved file no longer reopens as recovered work; phone layout fixes (Word, Markdown, PDF fit, toolbar folding, light-theme PDF); a loading indicator and faster spreadsheet opening; a Close button back to the start screen; a new sheet on a tall phone scrolls, so it grows; the shape bar folds what does not fit a phone under "..."; shapes can be selected and moved by touch, selecting one closes the cell keyboard, and the fill handle no longer shows over a shape. AAB from run 704 (807d593). |
| 1.6 | `store-assets/whats-new-1.6.txt` | Writing assist (Elaborate, Shorten, Write) rewrites the selection instead of replying to it: Qwen3.5 0.8B on a GPU with f16 shaders, prompts in the passage's language, no repetition penalties; where that GPU is missing (most phones) those actions and the spreadsheet formula helper are hidden and Translate stays. AAB from run 713 (da8e111). |
| 1.7 | `store-assets/whats-new-1.7.txt` | AC-3/E-AC-3/DTS/TrueHD audio decodes in the Android app (libav base path 404 on Capacitor) and ALAC plays again (stale mediabunny fork in the lockfile); JSON tree editor (layout, dark-mode contrast, value/list/object picker, paging for large files); NUL-padded text opens as text, "Open as text" in the hex view, kernel logs no longer taken for JSON/JSON5; AI features ask once before downloading their model (Settings > Downloads for AI features); the unused 23.5 MB onnxruntime wasm dropped from the bundle. Also the first F-Droid version (versionCode 10700, tag fdroid-1.7). AAB from run 743 (aed227d). |
| 1.8 | `store-assets/whats-new-1.8.txt` | The media player's own control bar (docked, touch sized, centre play button, drag to seek, SVG icons) and fullscreen that hides the system bars and uses the cut-out band with a black letterbox; audio files show controls instead of a black area, playback speed keeps the pitch, audio stays in sync; Settings split into General, Sharing and About with the explanations behind an (i); the status bar hidden when it has nothing on it; the start screen's plain text tile opens its document; furigana kept in Word documents; the extract hint points to Open; format pages each show a screenshot, served network-first. AAB from run 790 (237b700). |
| 1.9 | `store-assets/whats-new-1.9.txt` | Translation fixed on devices without WebGPU, where it had never worked (onnxruntime-web 1.25/1.26 refuse the q8 models; pinned to 1.27); audio visualiser (oscilloscope or frequency bars, off under prefers-reduced-motion); the map editor asks before fetching OSM tiles; a lone .xz over 64 KB no longer decompresses damaged; EPUB reader types fixed for epub-js 0.3.103. F-Droid only: Tesseract and onnxruntime built from source and packaged, so OCR and translation download no code there. AAB from run (fill in once CI has built it). |
| 1.10 | `store-assets/whats-new-1.10.txt` | A joiner of a shared document is no longer left read-only: the session records the editor it is shared through, a joiner follows it, and binding now happens on any editor change rather than only at session start; collaboration added to the rich Markdown (Milkdown) and rich HTML (Quill) editors; files opened through Android's "Open with" save back to the file when the sender grants write access, and Save otherwise opens the system document creator instead of the share sheet (issue #48); styled subtitles draw on the frame they belong to (pre-rendered events, and the renderer's offset follows the frame callback); and on the web, a document with no file handle is saved through the browser's own destination picker instead of a download (Chrome has had it on Android since 132). |
| 1.11 | `store-assets/whats-new-1.11.txt` | The F-Droid build packages both LSTM-only Tesseract cores, so a WebView without wasm SIMD (before Chrome 91) no longer falls back to the jsDelivr core: the last open finding of the F-Droid review. Not released yet. |
| 2.0 | `store-assets/whats-new-2.0.txt` | A new PDF editor (forms, e-signatures, redaction, watermark, bookmarks, attachments, comments, stamps; complex forms open); PowerPoint editing (text, shapes, pictures, tables, charts, video, slides, notes, GPU transitions, presenter view); Latin, Greek, Cyrillic, Japanese, Chinese and Korean text; new shortcuts. AAB from CI run 42721221497 (563084d), pushed to Play 2026-11-10. |
| 2.1 | `store-assets/whats-new-2.1.txt` | Fullscreen reading mode for PDF, Word, spreadsheets and images on Android; images get pinch and slider zoom and a bottom bar with OCR and the view switcher; spreadsheet bottom bar, zoom and a phone-sized find bar; a save that stays short of the data fails with an error instead of showing Saved; collaboration relay sockets close with the last session; PDF engine updated to upstream PdfCraft of Nov 9. AAB from CI run 42721221497 (563084d), pushed to Play 2026-11-10. |
| 2.2 | `store-assets/whats-new-2.2.txt` | Sheet music: a score editor for MusicXML, MuseScore, Guitar Pro, ABC and MIDI (edit, play, export as PDF, MP3, WAV, MIDI, Guitar Pro); scan import from photos and score PDFs (v2 symbol model from Hugging Face, onnxruntime packaged for F-Droid); MIDI keyboard practice (wait mode, falling notes, loop, metronome, MIDI output); Word shapes, text boxes, charts and SmartArt; PDFs open in a view mode (links, form filling and text copying; an Edit button brings the tools); export as another format; more XFA forms run. AAB from the latest main run (fill in the run once shipped). |
| 2.3 | `store-assets/whats-new-2.3.txt` | Score sharing: the person who shares a score conducts playback for everyone (session clock, output-timestamp timing, a follower within a few ms of the host over wifi), each device keeps its own parts, zoom and layout, editing off while shared; a sound button per part; Settings > Sound delay; KML and GPX sent as .xml open on the map; Android Open with offered for every declared format type; pinch zoom acts on the document; spreadsheet pinch and drag fixes. AAB from the latest main run (fill in the run once shipped). |
| 2.4 | `store-assets/whats-new-2.4.txt` | Text editor: a bar with find (app-styled find and replace bar, match count, case/regex/word toggles), cursor position (tap for Go to line), text size slider with pinch and Ctrl+wheel zoom anchored under the fingers, fullscreen in the app; DXF/DWG text drawn; RAW shows the largest embedded preview; .stl opens as a 3D model again; dropped files listed in recent files; F-Droid build fetches onnxruntime from Intel's fork when Microsoft's repository is gone. AAB from CI run 44286347884 (a94ab42; the app is identical to 6387df2). |
| 2.5 | `store-assets/whats-new-2.5.txt` | Fonts: installed fonts in documents, spreadsheets, slides and subtitles (Local Font Access, or detection over common names), Get more fonts from the Google Fonts catalog behind a consent dialog (off in the F-Droid build), slide fonts fetched for the engine, PDF letters a subset lacks written in the paragraph's font; slides: add slides from the strip (+ below and between slides, the deck's own layouts); spreadsheets on touch: corner grips, a Cut/Copy/Paste/Clear/Fill bar, auto-scroll while dragging, long-press drags that no longer pan; MKV audio starts from the file head (2.3 s to 0.25 s on 1.8 GB), reachable volume slider; ODT embedded fonts and East Asian font sizes; phone layouts at 320 px (header, PDF menus, slide bottom bar, spreadsheet formatting menu), slideshow starts when fullscreen never settles. AAB from CI run 44641100555 (5e30674; the app is identical to a65eb4e). |
| 2.6 | `store-assets/whats-new-2.6.txt` | MIDI files edited and saved back in place (untouched notes keep their timing and velocity; new and deleted parts, overlaps handled); PDFs play embedded sounds and videos (LibreOffice/Acrobat media clips, Sound/Movie annotations, RichMedia, attached media); any picture Omnitext opens (HEIC, WebP, AVIF, TIFF, PSD, RAW, JPEG XL, SVG) converted when added to a PDF, slide, spreadsheet or Word/ODT/DOC document; JPEG XL pictures open; .xlsm and Excel templates open; PDF engine at upstream PdfCraft main (forms open about 15% faster); collaboration on trystero 0.27. AAB from CI run 45371272674 (152db61; the app is identical to 5f86834). |
| 2.7 | `store-assets/whats-new-2.7.txt` | Fix: EPUB books and Outlook .msg emails open again (bundler CommonJS interop handed epub-js and msgreader over as their exports objects, #66). PDF engine 26.2 to 21.7 MB (Arabic/Thai/Hebrew faces loaded at run time, Devanagari dropped, LSTM Thai line breaking, form-script engine built for size); slides engine 15.4 to 13.3 MB (poster frames and TIFF/WebP pictures from the browser); old @aiden0z/pptx-renderer viewer removed (1.4 MB). AAB from CI run 45431449695 (0775ad8; the app is identical to 3b8518d). |
| 2.8 | `store-assets/whats-new-2.8.txt` | Interface in Italian, Polish, Korean and Turkish (app and every library; fontshelf puts Korean fonts first); spreadsheets in the user's regional conventions (decimal comma, ";" separators, French, German, Spanish, Italian, Polish and Turkish function names checked against Microsoft, local dates and booleans; stored invariant) in cells, the formula bar, data validation and conditional formatting dialogs (which now reopen on a rule to edit it), find/replace and charts, with a setting to keep English formulas (#68); a Name Manager and a working name box; documents: shapes and pictures wrap, layer (bring to front / send to back), drag (wrapped ones to another paragraph), reshape with adjust handles, an icon shape toolbar with panels, ODT drawings and LibreOffice's Word presets drawn as LibreOffice draws them, ODT shape gallery, floats placed from page, margin or paragraph as the file says; files recognised by content when the name says nothing (#53); optional dark document pages in dark mode (#38). AAB from the latest main run (run #1217). |
| 2.9 | `store-assets/whats-new-2.9.txt` | Performance traces (#69) in a timeline viewer from the new traceview library: Perfetto (zstd and deflate packets, flows, thread states), Chrome JSON, systrace/ftrace text and HTML, compressed systrace, Fuchsia FXT, ninja logs, strace, logcat and zip/tar archives of traces, parsed in a worker; CPU profiles as flame graph, call tree and functions table (pprof, simpleperf, perf script, collapsed stacks, Firefox Profiler/samply, V8 .cpuprofile, speedscope); legacy .xls (#71) opens in sheetedit with every sheet, formatting, charts, shapes, form and ActiveX controls and macros, saves back as BIFF8, decrypts password-protected files, and HTML or Excel 2003 XML exports (.xls, .xml, .htm, .mht) open as spreadsheets (SheetJS removed); a supported file that fails to read says why instead of asking for the format; spreadsheets: 3D formulas, whole-column cut and dependency cache (a 271 s recalc now 0.6 s), typing replaces a selected cell, sheet renames follow everywhere, Range.End in macros; every viewer named in the view switcher; Android Back returns to the start screen (desk #1719); fonts (#73): the PDF editor offers the fontshelf picker for added and edited text, text boxes, typewriter, headers, footers and watermarks (PdfCraft carry-only: register user fonts, Type 0 embedding with ToUnicode, subset on save, boxes sized by the chosen face), every font picker can load a font file (TTF/OTF/WOFF/TTC, kept in IndexedDB), slides embed the deck fonts as EOT with fsType checks, formatting covers whole selected shapes and groups; sheetedit phone toolbar menus stay on screen; Excel XML and web page exports (.xml/.htm/.mht) open as spreadsheets. AAB from the latest main run (run #1243, Build Android APK on e84534f). |
| 2.10 | `store-assets/whats-new-2.10.txt` | Architecture audit of 2026-12-01 (_plans/AUDIT_2026-12-01.md): Android Open with asks before replacing unsaved edits, binary edits keep their unsaved flag across a view switch, the latest of two overlapping opens wins, slideshow/HEIC/SQLite/collab leaks fixed, precache 28.7 to 18.3 MB gzip, boot 172 to 85 KB gzip, main.ts split, pdfcraft/pptxcraft split, viewers translated; EPUB moves to the foliate-js reader with MOBI/FB2 (contents, position slider, text size, position kept per book, RTL and vertical Japanese, fixed layout, srcset images), book pages get a script-blocking CSP; image editor Save writes the edited image (it wrote the original since July); PDF image corner/side handles (#75) and arrow-key nudging; .doc/.xls/.msg open by content (#76); build id in issue links; Word pictures drag by touch on a phone and a cancelled drag leaves no outline (#83). AAB from main run 46845311149 (60e1d94). |
| 2.14 | `store-assets/whats-new-2.14.txt` | 14 more languages with right-to-left layouts; LaTeX preview; Markdown toolbar, math, Mermaid and Graphviz; molfiles, SDF, reactions, SMILES and WOFF2; asks before loading web pictures; printing a password-protected PDF no longer crashes; smaller download. |
| 2.15 | `store-assets/whats-new-2.15.txt` | Text size controls work on phones: Word and ODT size list and typing size, ebooks with fixed sizes, picture editor size box, spreadsheet rows that grow, subtitle font list; slides draw Arabic, Hebrew, Thai and Traditional Chinese; Markdown keyboard kept beside the symbols; Power BI places from a downloaded list instead of a search. |
| 2.16 | `store-assets/whats-new-2.16.txt` | Spreadsheets keep typed values when another cell is tapped (Play review of 2.14); .xlsb opens, edits and saves; xlsx/xls/ods round-trip fixes from corpus sweeps (about 2,400 files edited, saved and reopened in LibreOffice); Excel 4.0 macro sheets read-only; password prompt for documents, spreadsheets, slides and archives (#103), Word 97 and .xls keep their password; LaTeX booktabs, \multirow and \rowcolors; Portable Markdown (.pmd) viewer, experimental; files reopen where you left off; dark pages keep picture colours (PDF recoloured per pixel, sheets readable); previous/next file in archives and dropped folders (toolbar on desktop, bottom bar on phones); zip names in legacy encodings; standalone WMF/EMF; mermaid 12, brotli 2, jsdom 31. |
| 3.0 | `store-assets/whats-new-3.0.txt` | New start screen around open and create; send a copy of a file from the phone to a computer over a one-use QR code (WebRTC, checked by SHA-256, 25 MiB cap); huge text files read and edited from the file itself, with crash recovery; saves notice a file another app changed (reread or ask before overwriting), offer a copy when a save would drop part of a file, explain failures and keep edits made during a save; JSON/YAML/JSON5 tree keeps comments, indent and line endings, with undo/redo, zoom and a read-only lock; phone commands button, undo buttons, caret above the keyboard; sheet scrolling without full redraws, long Word documents and big JSON trees in parts; main.ts split into modules and a browser round-trip suite in CI. |
| 3.1 | `store-assets/whats-new-3.1.txt` | Slides in Quick create instead of PDF, new Markdown files start in the rich editor; a drag handle in every long document, with page numbers and Go to page in PDFs (#110); reading positions kept for files outside the recent list (#111); optional row of arrow, Tab, Enter and modifier keys above the phone keyboard in spreadsheets (#112); tab buttons in documents and text; text with a few stray NUL bytes and UTF-16 without a BOM open as text (#118), gzip unpacked whatever its name, MP3/AAC/AMR recognised without an extension; saving in place kept after Open as text, slides keep what is typed while the engine is busy, an undefined LaTeX color keeps its text; PDF engine on upstream main of 2026-12-21, mermaid 13. |

## Store assets

`store-assets/icon-512.png` is the 512x512 store icon. Since December 2026 the screenshots and
the feature graphic exist in the 28 store languages and are generated:

```sh
npm run build   # the capture reads dist/
PUPPETEER_FROM=<a package.json with puppeteer-core> node store-assets/listing/capture.mjs <out> [locale ...]
store-assets/listing/fastlane.sh <out>   # the F-Droid copies
```

Each language gets 8 screenshots (1080x1920, short caption) and a 1024x500 banner. The app runs
in that language with invented demo documents from `demo-docs.mjs`; captions and document texts
are in `strings.mjs`, so no real name, address or number appears. Regenerate them when the UI
changes noticeably. In the console, name the files per language: an upload attaches to the open
slot in the order the uploads finish, so detach them, tick 1 to 8 in order and attach again.
Every language has all 8 since the 20 December 2026 set (taken for 2.17, after the start screen
redesign): the slide editor draws Arabic, Hebrew, Persian and Traditional Chinese since 2.15.

Privacy policy URL: https://hikashop-nicolas.github.io/omnitext/privacy.html

## Listing copy

The title, short and full description of every language are in `store-assets/listing/texts.txt`
(limits: 30, 80 and 4000 characters). To load them, turn the file into JSON and use "Import a
file" in the listing editor, then compare every field with the source.

F-Droid keeps its own English description (`fastlane/metadata/android/en-US/`), which lists every
feature that reaches the network; the other languages only have a short description there, so
that this disclosure is always shown.

Keep all of it in step with what the app actually does. "Nothing leaves your device" is wrong
without a qualifier: live sharing sends the document to the people the user invites.

## Console answers (for re-declarations)

- Privacy policy: the URL above.
- Data safety: **no data collected, no data shared.** Encrypted in transit: not
  applicable. Data deletion: not applicable (local data is cleared by clearing app
  storage).
  - Checked 2026-12-16 against Google's definitions. Live sharing is end to end encrypted, which
    Google exempts. A PDF form's Send button posts to the address in the form, after a question,
    as a browser does. Power BI place names went to OpenStreetMap's search up to 2.14, which did
    count as collected; since 2.15 they are found on the device, so the answer holds for 2.15.
  - Anything new that sends part of a file to a server chosen by us breaks this answer. Consent
    only exempts "shared", not "collected".
- Ads: **no ads.**
- Content rating: Utility/Productivity; no violence, sexual content, profanity,
  controlled substances, user-to-user content or data sharing. Rated Everyone / PEGI 3.
- App access: all functionality available without special access; no test credentials.
- News app: no. Government app: no. Financial features: no.
