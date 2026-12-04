# Power BI (.pbix) viewer

Issue #84. Built 2026-12-04, local only: `~/dev/daxlang` (DAX engine), `~/dev/pbixview` (reader and
screen), branch `pbix` of Omnitext in `~/dev/omnitext-pbix`.

Opens .pbix, .pbit (templates, no data), .pbip projects (folder or zip). Protected (sensitivity label) files get a message.

## Before publishing

- Publish daxlang and pbixview, then replace the `file:` dependencies in both package.json.
- Android intent filter, format page, translations other than French.
- Have the custom visual sandbox reviewed.

## Done

- Navigation: page and bookmark buttons, drillthrough, back, tooltip pages.
- Drill-down on charts, cross-highlighting.
- Formatting rules: colours, data bars, icons, web pictures; dynamic titles and formats; calculation groups.
- DAX: calculation groups, window functions, ROLLUP/ISSUBTOTAL, user functions, visual calculations, RLS with "view as role".
- Online access asked first (pictures, place lookups, links), like map tiles.
- Files are read in a worker (pbixview/worker); models over 40M cells are read on the page.

## Known gaps

- Drawing a page still runs on the page's thread (it yields between visuals; each is stopped after 5 s). The opening freeze went from about 0.8 s to 0.36 s on AdventureWorks; what is left is building the first page.
- Key influencers compare each group with the rest (Power BI fits a statistical model; the page says its list may differ).
- Custom visuals run in a sandboxed srcdoc frame (allow-scripts only, no network unless pictures are allowed). R visuals and those needing an online service (Power Apps, Power Automate, Mapbox) fall back to their data.
- Q&A matches question words to field names; smart narratives are a summary written here.
- Relative date and "up to the last date" slicer conditions are shown, not applied.
- Forecast lines are not drawn.
- Ambiguous active relationship paths intersect both paths (Power BI refuses such models).
- The Data tab is not filtered by the role chosen in "view as".
- Picture URL columns without a file extension are not recognised; place lookups stop at 50 places.

## Checks

`npm test` in both. `test/tools/calc.ts` compares formulas with the results Power BI stored in a file;
`test/tools/oracle.ts` compares totals with CSV exports. Samples: `~/dev/pbix-corpus`, `~/dev/pbix-ref`.
