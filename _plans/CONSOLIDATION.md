# Omnitext consolidation plan

Agreed direction, 18 December 2026, following the 2.16 review. Spend the next release improving everyday work on Android and desktop. Pause new niche formats. Keep the app free, local by default, account-free and useful on modest hardware. Rank issues by both impact and frequency.

## 1. Save reliably

First pass, 18 December. Save now tracks the exported revision and queues repeated requests. A rejected Android share leaves the document dirty. Missing binary exports stop archive writes. CodeMirror no longer serializes the whole document for each dirty check. See src/app/save.test.ts and src/core/platform-share.test.ts. Remaining checks include on-device cancellation, conversions, recovery and switching while writing.

Second pass, 19 December. A save, or an archive entry write, that ends after the person opened another document no longer leaves the written document marked unsaved: the result goes to the kept copy, or to the document brought back meanwhile, compared with its own text (2ef0f46, 01303a5). Conversions still leave the original as it was, on purpose. `npm run test:e2e` now checks in Chrome, for txt, md, docx, odt, xlsx, ods and csv: edit, save and reopen; undo then save; an unsaved edit after a reload; an edited file kept while another opens, then saved; and an untouched save writing back the same bytes. It runs in CI after the build. PDF joined the cases, and password-locked docx and xlsx are checked for a refused wrong password, no recovery copy and a locked save. The PDF case found that text typed into a text box counted as nothing until Done: the dot said saved, Save wrote the file without it, and switching documents dropped it. Fixed in ece7619 with a commitPending() editor hook that Save, archive and conversion saves and switching call; autosave leaves an open box alone.

Later the same night the cases grew to PowerPoint, HTML, subtitles, JSON, vCard, iCalendar and CRLF Markdown, view switching, saving after recovery, LibreOffice-locked files, and an untouched-save sweep over 21 more formats. They found and fixed:
- an untouched deck rewritten by the engine on save (52d9ba6);
- focus lost to the page after an editor dialog closed, so Cmd/Ctrl+Z did nothing (80059bc, a11y);
- a CRLF file saved as LF after the Markdown editor, a switch or recovery (22c85d9);
- Cmd/Ctrl+S, O and K dead inside the SVG drawing, and svgedit's own open/save extension requested though it never loaded (5b280d5);
- WYSIWYG HTML saving only the body, with every space as &nbsp;, and undo emptying the page (d6fd57d);
- a JSON tree edit reindenting the whole file and dropping its final newline (0e1402b).

YAML tree edits now keep comments and layout (yaml library; changed values are spliced into the text). JSON5 tree edits keep comments, quotes and trailing commas too (e9da037): values, renamed keys, added and removed entries are spliced into the text; a reordered object rewrites the file. Both writers read their result back before using it.

- [x] Never delete a browser picker destination on a rejected extension. The picker may return an existing file.
- [x] Keep edits made during a write dirty and recoverable. Test text, binary, archive entries, conversion, a second Save and switching documents mid-write. Browser check added for every case (a file handle whose write is held open): an edit typed during the write stays unsaved and the next Save writes it, and a Save pressed during a save ends with the last edit on disk. Both already held; no fix needed. Switching mid-write is covered by unit tests (2ef0f46). A zip text entry saved back into its zip, with an edit during that write, is checked too; the other entry stays byte-identical. Conversions are browser-tested now: an Excel 2003 XML file saves as a new .xlsx with the edit and a recalculated total, the original stays byte-identical and the app moves to the copy; an edit made while the copy is written stays on the original, unsaved, and the next Save carries it.
- [x] Keep edits after a cancelled Android share. Distinguish sharing a copy from writing the original. Never replace an entry with empty bytes when export fails. 19 December: an archive entry saved back on Android now writes the archive's own document when it was opened with a write grant, and otherwise asks where to put it (saving there from then on), like Save does for a file; the share sheet is left only as the fallback on older app builds. Every Android path returns before the document is marked saved when the sheet is dismissed, so the edit stays unsaved. An empty export from a binary editor is refused for an entry and for a file (unit tests: archiveDestination, usableExport). On the phone (Moto G85, debug build of 19 December): an entry of a zip opened with a write grant saves into the zip in place, the other entry untouched; opened read-only, Save brings up the system save screen, and backing out keeps the edit unsaved and the zip byte-identical.
- [x] Round-trip CRLF, LF, CR, mixed endings, BOM, UTF-16 and picker encodings in the code editor. Confirm UTF-8 fallback and align README claims.
- [x] Offer a separate copy directly in the conversion prompt. 19 December: conversions already always go to a new file; the prompt left was the lossy save (a format that drops part of the document), a plain OK/Cancel. It is now a dialog with "Save a copy" first (a new file the person picks, the original untouched, the app moving to the copy) and "Save anyway"; Escape writes nothing (browser cases lossy: copy, anyway, cancel). An archive entry keeps the plain question, having no copy to make. Test mixed endings in structured editors, which can normalize them. CRLF JSON, YAML and CSV keep CRLF through edit, undo, switch, recovery and mid-write saves (browser cases json-crlf, yaml-crlf, csv-crlf). A file mixing both endings comes back with its dominant one after a structured edit, as the model holds no per-line endings; untouched saves stay byte-identical.
- [ ] Check undo, recovery after termination, interrupted writes, picker cancellation, view changes and useful errors across editors. Browser checks for text, Word, Excel, PDF and PowerPoint: a failed write shows an error, keeps the file and the edit, and a retry saves; a dismissed save picker is no error and keeps the edit unsaved. Save errors now name a full disk, a refused write and a moved or deleted file (b94a328); after the last two the next Save asks where. View changes: edits made in Tree, Sheet, WYSIWYG, Subtitles and Contacts & events, and in the Text view, survive switching both ways and save (JSON, YAML, CSV, TSV, HTML, SRT, vCard, iCalendar), as Markdown's two views already did. On the phone (Moto G85, debug build of 19 December): a text file opened with a write grant saves in place; opened read-only, Save brings up the system's save-as screen, and backing out of it is no error and keeps the edit unsaved with the file untouched. Remaining: a provider that fails mid-write.
- [ ] Later, consider external modifications in synced folders. Keep the existing vault merge. Rare conflicts have lower priority than ordinary saves.

## 2. Measure speed and memory

- [ ] Record repeatable cold and warm opens, input latency, scrolling, saving, peak memory and retained memory after 30 mixed documents. Record device, build, file and run distribution. Include a modest Android phone and desktop. Compare before and after each change. Retained memory, desktop Chrome, 19 December: one file of each of 28 formats opened in a row, three rounds of 30, garbage collected between. Before: DOM nodes 1,177 empty, then 24,028 / 46,792 / 69,556, listeners up to 128,589. Every spreadsheet left its grid behind (listeners on document.fonts, the toolbar menus and the query editor's Escape key; fixed in sheetedit 5474aae). After: 5,372 / 5,528 / 5,684 nodes, 7,480 / 7,530 / 7,580 listeners; the rest is maps waiting on an unanswered map question, released when it is answered. A second map no longer stacks a second question. Phone, 19 December (moto g85 5G, Android 16, WebView Chrome 159, debug build of d831849 at 120 Hz; scripts/phone-bench, five runs each, median then range; small fixture files unless named). Cold open from a VIEW intent to the editor shown: text 1.80 s (1.77-1.87), Word 2.00 s (1.97-2.04), Excel 2.26 s (2.24-2.37), PDF 2.36 s (2.33-2.43), PowerPoint 2.33 s (2.32-2.35); about 0.85 s of each is before the page starts. Warm open: text 0.24 s, Word 0.30 s, Excel 0.35 s, PDF 0.67 s, PowerPoint 0.63 s. Typing, key to the next frame, 20 keys: 2 MB text 13 ms median (23 p90), 300-paragraph Word 20 ms (30), Excel cell 27 ms (33). Scrolling, four flings: text and Word p95 frame 17 and 11 ms, but a small sheet 92 ms with half the frames missing: the grid redrew every cell of its window for each row scrolled. Fixed in sheetedit 142d715 (redraw only near the drawn edge, and keep the rows still in view); desktop Chrome at phone size with 4x CPU slowdown, p95 frame 267 to 33 ms on the small sheet and 233 to 67 ms on 3,000 rows. Phone, same build: the small sheet p95 92 to 22 ms (three runs, 22-25). A 3,000-row CSV still drops frames (about 95 drawn against 280, p95 125-142 ms): a fast fling jumps past the drawn window, so 12 of 31 redraws are whole, at about 100 ms each; each cell input carries about nine listeners of its own. Next step, if wanted: one delegated set of listeners on the grid. Save in place: text 0.13 s, Word 0.32 s, Excel 0.34 s; 200 MB log 2.1 s (item 37). Peak JS heap 39 MB. Retained after 30, 60 and 90 mixed documents of 15 formats, collected: heap 4.2 MB at start, then 17.3 / 18.6 / 19.2 MB (the first round is loaded code), DOM nodes 1,273 then 1,371 flat, listeners 202 then 206 flat, app process 158 then 196 / 181 / 176 MB. Still open: a modest phone, and desktop timings.
- [x] Avoid full document serialization in CodeMirror's per-edit saved-text check. Keep undo-to-clean behaviour.
- [ ] Measure same-length replacements, lint, UI and autosave separately. The comparison can scan to the end of the document when lengths match. Done for the comparison (b875625): a one-character replacement near the end of an 11 MB file cost 77 ms per keystroke on the desktop; the editor now compares only what changed since the text last matched the saved file, about 0.01 ms. In Chrome, typing at either end or replacing a character in that file takes about 26 ms from key to the second frame, so the frame is now the cost. Lint and autosave still to separate on the phone.

18 December baseline from `scripts/bench-text.ts`. Synthetic 10 MiB LF document, insertion near the start, CodeMirror transaction plus comparison only. Desktop Node measured 10.45 ms before and 0.016 ms after. Median of three run medians on the Moto G85 WebView was 8.2 ms before and 0.008 ms after. Times vary with warm-up. The isolated WebView also passed mixed newline, UTF-8, UTF-16LE/BE, Windows-1252, Shift_JIS and GBK checks. Full app keyboard-to-paint latency remains unmeasured.

- [x] Large logs and CSVs. Desktop Chrome, 19 December. A CSV opens in the chosen view; when that view would need more memory than the device can spare (Sheet: about 9 bytes per file byte, against an eighth of device memory capped at 512 MiB native or 1 GiB on the web), a question offers Text or the view first. A crash during such an open asks on the next start which view to use once. In the Text view the format model is skipped (60 MiB CSV: 111 MB, 0.5 s instead of 435 MB, 1.7 s). Text opens editable up to 500 MiB on the web (a 400 MiB log types in 28 ms) and 128 MiB in the app; past that, decoding into one string would hit V8's limit (an 800 MiB log used to open empty). Larger text opens in a read-only view read from the file itself: one indexing pass keeps every 1024th line start, then only the lines on screen are read. The 800 MiB log (8.56 million lines) shows its first lines in 0.2 s, is indexed in 2.4 s, and uses 4 to 5 MB of heap; Ctrl+End in 0.1 s, a streaming find to the last line in 2.9 s. No hex view for text. Above the limit the text is editable too: typing opens about 1,000 lines around the spot in CodeMirror, and the edits are kept as pieces over the file (only changed lines in memory); Save writes file slices and edits as one Blob (800 MiB: 3.9 s as a download, 2.3 s in place, 6 MB heap). Large entries of zip/tar/.gz/.tgz are unpacked to temporary files in the origin private file system (Web Lock held while used, deleted when unreferenced, swept at start); stored zip and tar entries are read in place. Crash recovery stores only the edits plus the file handle or Android document, and puts them back after checking size, line count and (on the web) the modification time; a dropped file gets no recovery copy. On the phone (Moto G85, 19 December), a 200 MB log: shown at once and indexed in 1.6 s, JS heap 3 MB; an edit saved in place in 25 s (debug build, which logs every bridge call); the same log as a zip entry opens read-only in 9 s, heap 3 MB. Android ends a file manager's read grant when the app is killed, so recovery found the file gone and dropped the edits; the edits are now kept with a note, and come back when a file of that name and size is opened again (pendingEdits). Saving went through the plugin bridge as base64 at about 9 MB/s, whatever the chunk size (measured: 23 of the 25 s; the final copy into the document 0.7 s, debug logging nothing). Every Android save now posts raw ArrayBuffers to a WebMessageListener (BinaryChannel.java, androidx.webkit, WebViews that support it), falling back to the bridge: the same 200 MB save takes 2.1 s, byte-exact. 19 December, after trying it on the phone: the view is the editor. A tap opens the lines around it with the caret where it landed (a tap or keys while the file is still read wait for it), scrolling past the open lines loads the next ones in place, keyboard kept; the standard bar (search, text size shared with the code editor, fullscreen) and pinch replace the Editing/Done bar and the "Large file" note; line numbers stay put when scrolling across. Undoing every edit now clears the unsaved mark and the recovery copy (the editor knows the saved version, also after an Android save or a download).

### Android measurements on 18 December 2026

Moto G85 5G, full 2.16 Android debug build with the current working tree, bundled engines and a separate package ID. Measurements use generated local files. The baseline includes the earlier encoding and CodeMirror dirty-check changes. Debugger, CPU warm-up and Android scheduling affect individual timings.

| Workload | Before | After |
| --- | ---: | ---: |
| 1 MiB JSON array, file input to two animation frames after mount | 349 ms | 123 ms |
| 2 MiB JSON array, same measurement | 349 ms | 85 ms |
| 2 MiB JSON, median synchronous edit of the first leaf | 20 ms | 1 ms |
| DOM elements including shell, 2 MiB JSON | 4,787 | 1,036 |
| 5 MiB text, Save to a local content URI | 878–887 ms | 673–722 ms |

The JSON rows contained an id, name and price. The opening figures are individual runs. The first optimized build measured 124 and 108 ms respectively. The 15 scripted keystrokes measured synchronous work, excluding soft keyboard latency. Both versions took about 33 ms to reach the second frame. The tree now parses once, initially shows 20 entries for containers larger than 60, and folds branches after a shared expansion budget. Show more reveals another 100. Large trees serialize on demand. A reverted edit may stay marked dirty until the 400 ms autosave check.

For Save, the profiling harness supplied a cache-only picker destination and alternated the native and fallback encoders in one build. The app ran its actual seven chunk writes and native document write. Five saves each added a character. The final SHA-256 matched independently generated bytes. Older WebViews still use the fallback.

For native Open With, the same 10 MiB text file was opened 12 times. Alternating the two paths by withholding the content length on six reads gave a median of 237.5 ms via Blob versus 202 ms directly from the response, measured from the WebView intent event to the second frame after mount. Total times including ADB command delivery, Android URI staging and app work varied too much to claim an end-to-end gain. The direct path requires a known size up to 32 MiB and a non-streaming editor. Archives and media continue to use Blobs.

Thirty alternating opens and closes of 5 MiB text and 1 MiB JSON on the first optimized build left 4.48, 4.57 and 4.63 MB of live JS heap after forced garbage collection at cycles 10, 20 and 30. Backing storage stayed at 1.25 MB. This excludes native process memory. The JSON recovery snapshot held the edit and all 22,311 entries. A separate 10 MiB text edit survived a forced stop and restart with its unsaved mark. A scripted 120-frame scroll had a 16.8 ms 95th percentile frame interval.

Remaining work includes release-build startup, ordinary keyboard input, peak native memory and broader PDF, spreadsheet and media workloads. Cold Activity launches were usually around one second. There was no consistent startup improvement.

### PDF and Office on Android, 18 December 2026

Same Moto G85 5G and separate debug package. Matched runs restarted the Activity and cleared only the profiling WebView’s engine cache before opening PDF, Word, Excel and PowerPoint in order. Timings start at the WebView intent event and end two animation frames after the first page or grid mounted, or the main canvas was painted. They exclude Android launch and URI staging. These are individual samples from generated files, with CPU profiling active.

| Workload | Before | After |
| --- | ---: | ---: |
| 180-page illustrated PDF, first use | 1,741 ms | 1,149 ms |
| 40-section DOCX, tables and pictures | 872 ms | 827 ms |
| 6,000 data rows × 8 columns, 12,000 uncached formulas | 1,259 ms | 1,130 ms |
| 45-slide PPTX, pictures and text, first use | 1,422 ms | 975 ms |
| Same workbook reopened twice | 1,028–1,066 ms | 905–969 ms |
| Same Word report reopened | 679 ms | 646 ms |

Capacitor expands the bundled engines during Android copy. APK compression handles them instead of WebView decoding Brotli on first use. The final debug APK grew from 56.94 to 61.88 MiB. Web assets stay Brotli-compressed. Warm engine opens benefit less. PDF page-size queries now run in bounded batches. PowerPoint rendered one slide with its strip hidden, down from 38 worker renders in the matched window. Opening the strip and jumping to slide 45 rendered 14 of 45 thumbnails across both viewports.

Word parsed the main styles XML twice instead of five times. SheetEdit skips measuring blocked overflow and bypasses formula expansion for plain arithmetic in XLSX files without defined names. Calculation and dependency tracking still run. Word and Excel still block the main thread for roughly 0.6 and 0.8 seconds here. Profile layout and calculation separately before moving more work off-thread.

History now reuses the original and saved Office bytes when available. The SHA-256 hashes of all eight versions in IndexedDB matched the four original files and four saved copies. In one paired Android save check, the workbook went from 1,654 to 1,170 ms and Word from 551 to 358 ms. Tests used cache copies with the destination picker bypassed. The saved workbook contained C2 = 123, E2 = 24,877 and H2 = −46, with the original formulas and correct row 6,001 results. The DOCX retained 40 headings and 40 tables alongside the inserted text. PDF retained 180 pages and the first page’s 90° rotation. Duplicating a PowerPoint slide produced 46 slides.

### SheetEdit and RichDoc library changes, 18 December 2026

The same Moto G85 5G ran separate Android debug builds before and after the library changes. Both included the earlier history improvements. The baseline used Omnitext’s Vite transformations. The updated build used the compiled libraries directly. Times below come from the same sequence without the CPU profiler. First open means the first file of that format in a running app. The second sample follows closing both files and viewing the saved copies.

| Document | Before | After |
| --- | ---: | ---: |
| 40-section DOCX, first open | 832 ms | 738 ms |
| Same DOCX, reopen | 595 ms | 501 ms |
| 48,000-cell XLSX with 12,000 uncached arithmetic formulas, first open | 1,005 ms | 743 ms |
| Same XLSX, reopen | 875 ms | 647 ms |
| Saved DOCX, two opens | 608–627 ms | 504–547 ms |
| Saved XLSX with cached results, two opens | 437–478 ms | 449–521 ms |

These samples show no clear speedup for the cached workbook. The main spreadsheet gain comes from avoiding general parsing for arithmetic between two numeric cell references. Dependency order and date formats still apply. Text, blanks, errors and non-finite results use the general evaluator. A separate comparison of 6,000 calculated cells against the general parser found no differences.

RichDoc now parses styles once, reuses identical table-cell properties and takes one initial undo snapshot. On-device edit, undo, redo, save and reopen checks preserved all 40 Word tables and the spreadsheet formulas. Saving the workbook still took about 1.2 seconds.

### Spreadsheet saves and Word pagination, 18 December 2026

The Moto G85 5G ran full Omnitext Android debug builds in a temporary package. The baseline used SheetEdit 7488ca2 and RichDoc e227520. The measurements below are paired samples on generated files, with no CPU profiler attached. They describe this workload on one phone.

| Operation | Before | After |
| --- | ---: | ---: |
| XLSX first save after editing C2 | 1,270 ms | 478 ms |
| Second save after another edit | 498 ms | 395 ms |
| Third save after another edit | 568 ms | 366 ms |
| DOCX with manual breaks, first open / reopen | 738 / 481 ms | 721 / 455 ms |
| DOCX with automatic breaks, first open / reopen | 507 / 489 ms | 481 / 464 ms |

**SheetEdit.** The workbook had 6,000 data rows, eight columns and 12,000 uncached arithmetic formulas. A separate profile showed that building XML nodes for recalculated rows dominated the first save. SheetEdit now writes numeric results directly into simple, unedited rows. Edited rows, mixed values and complex markup keep the existing XML writer. In the profiled runs, main-thread work dropped from about 806 to 270 ms and the ZIP worker round trip from 174 to 114 ms. Asynchronous compression at level 5 increased the final file from 285,347 to 291,598 bytes (+2.2%). Level 1 increased it by 31% for little extra speed.

**RichDoc.** Imported table borders now apply before the first undo snapshot and page measurement. Uncropped PNG and JPEG images reserve their intrinsic proportions while decoding. Each of four opens needed one layout instead of two. Both versions ended on 40 pages with manual breaks and 25 pages with automatic breaks. Table positions, page spacing and 640 bordered cells matched. The timing improvement was modest. Next, separate initial document construction from browser layout costs on longer reports.

**Checks.** On the phone, both editors undid and redid edits and saved through the Android app. After decompression, all nine XLSX parts and all 20 DOCX parts matched the corresponding baseline saves byte for byte. An independent check verified the 12,000 formulas and their cached results.


### Word first page, 19 December 2026

Moto G85 5G, Omnitext Android debug builds with the current working tree, alternating before and after, two opens per build and file via an Android view intent. Times run from the intent event to the first page card, and to the last page-count change (all pages laid out). Generated reports: 40 and 200 sections of headings, paragraphs, a bordered 8×5 table, a bulleted list and a picture every third section.

| Document | Page 1 before | Page 1 after | All pages before | All pages after |
| --- | ---: | ---: | ---: | ---: |
| 46-page DOCX | 741–1,065 ms | 492–752 ms | 741–1,065 ms | 738–1,057 ms |
| 229-page DOCX | 3,150–3,416 ms | 1,846–1,921 ms | 3,150–3,416 ms | 2,973–3,254 ms |

**RichDoc 8e7c055.** A body of 120 or more top-level blocks in the plain single-flow layout hides the blocks past roughly 9,000 characters with a style rule, paginates the rest, paints, and lays out the whole body one task after the first frame. The body itself is never changed, so undo, recovery and saving see the full document. Sections, columns, gutters, mirrored margins and vertical text keep the full first layout. Child-element lookups in the DOCX reader (0f6c461) now stop at the first match. On the phone, page 1 of the 229-page report was pixel-identical between the two builds after loading, and both ended on 46 and 229 pages.

**fontshelf 0319379.** The font picker no longer probes base and document fonts with canvas measurements before the first paint. It lists them at first and re-renders once they are probed, in yielding slices after the next frame.

**Not kept.** Laying out the hidden blocks in slices of 250 per task made each slice cost a full style recalculation and left the final pagination just as expensive. Total time rose from 9.8 to 13.9 seconds at 4× CPU throttling on desktop.

**Split rendering, RichDoc 0726dae.** A long single-section body without comments now renders about 15,000 characters of text first. The editor paints that, renders the rest a piece of about 20,000 characters per task while the page stays responsive, prepares each piece as setup prepared the first one, then appends everything and lays out the whole body once. Input, and host calls that read or change the body, take the rest at once. On the Moto G85, page 1 of the 229-page report showed at 391–417 ms against 3,129–3,361 ms for the build before these changes, and the 46-page report at 268–500 ms against 741–1,041 ms. All pages were laid out at 2,947–3,129 ms. These phone samples predate the piecewise rest, which desktop measurements at 4× throttling show shortening the final blocking task from 3.2 to 2.3 seconds (about 0.6 s on the phone). Tests check that the first part plus the rest equals the whole render for the corpus files at forced cut points, that undo after loading restores the whole body, and that input before the rest arrives brings it in at once. A desktop edit at both ends of the 229-page report saved with all 200 tables, 8,000 cells, 67 pictures and 600 bullets.

**Next.** The final layout of the whole body is still one task (about 0.6 s on the phone for 229 pages), during which scrolling waits. Documents with several sections still render whole; comments no longer prevent the split (RichDoc ca85642). Reopening could lay out the pages around the restored reading position first.

## 3. Make quality repeatable

- [x] Build shared editor tests around open, edit, save, reopen, verify changed and untouched content, switch views, undo, recover and dispose. Cover password-protected files without retaining secrets. Checked 19 December: scripts/e2e/cases.mjs gives every format one make/edit/read/shown/keeps shape, and roundtrip.mjs runs each through open-edit-save-reopen (changed and kept content), undo then save, keeping it while another opens, a view round trip (structured editors, Markdown), recovery after a reload, edits during a write, a second Save during a write, failed and refused writes, and untouched saves byte-identical; locked files are asked for, kept out of storage and relocked. Dispose is src/editors/lifecycle.test.ts, for every registered editor.
- [ ] Exercise real browser and Android flows alongside unit tests. Browser part started: scripts/e2e (see section 1, second pass), with PDF and locked files. PowerPoint, HTML, subtitles, JSON, YAML, vCard, iCalendar and TSV joined later. Next: an Android WebView run, and in PDF typing on a selected text block now edits it (e9a9eca) instead of picking a tool. Include interrupted saves, offline first open, keyboard and lifecycle transitions. Add stable checks to CI.
- [ ] Move save, open, navigation and recovery responsibilities out of main.ts in tested increments. Started 19 December: archive entry save-back (src/app/archive-save.ts, 9867435) and recovery snapshots of the open and kept documents (src/app/recovery.ts), each with unit tests and the full browser suite green. Define shared editor lifecycle expectations and check teardown.
- [x] Keep browser lazy loading. The local Android 2.16 debug APK bundles PDF and PowerPoint engines. Verify first launch in airplane mode on a phone. 19 December, debug build of d831849, airplane mode on: a cold start opened a PDF, a .pptx, a .docx and a .xlsx, each rendered and editable. Not a fresh install (app data kept). No Android offline manager planned.

## 4. Make existing features easier to find

- [ ] Keep Open and New prominent. Prototype recent files, supported formats and discoverable commands on the welcome screen. Only surface actions that work. Try “Omnitext: one app for your files.”
- [ ] Review toolbar consistency, contextual actions, mobile command access, gestures, document switching, loading feedback, small screens and virtual keyboards. Small screens, 19 December: one file of each of 28 formats opened at 375 px in Chrome with touch; no control is cut off by the screen edge and no page scrolls sideways. Fixed: subtitle Start/End fields cut the last timecode digit (subedit e1ef8e8, not pushed yet); svgedit's own bar always said untitled.svg (7e6642e). Still to do on the phone: virtual keyboard over the editors, gestures, document switching.

## 5. Next feature to explore

- [ ] Prototype phone-to-PC transfer using a QR code and the existing peer connection. Start with one file, explicit recipient acceptance, progress, cancellation and clear connection failures. No account or cloud storage. Then try continuing with unsaved edits, page, cursor and reading position. Check privacy and large transfers before expanding.

Universal folder search is out of scope. Revisit comparison, batch conversion, inspection and metadata cleanup only after consolidation.
