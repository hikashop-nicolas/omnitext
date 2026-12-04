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
- Files are read in a worker (pbixview/worker), which then works out every query a visual needs, and click-time work too (matrix expand, text slicer, tooltips, decomposition tree, Q&A, formulas, Data tab, CSV). The page only draws. Tables over 10,000 rows keep their rows in the worker only; the page gets dictionaries.
- Measures over a column are worked out for all its values at once (grouped evaluation, shared cache): Adventure Works Internet Sales went from 89 s with an error to 12 s.
- Forecast lines with a confidence band; relative date slicers applied; ambiguous relationship paths settled in Power BI's order.
- Place lookups cached in the browser (localStorage `pbixview-places`), one at a time page-wide, up to 300 per map.
- ImageUrl columns and measures show pictures; the Data tab follows "view as".

## Known gaps

- Key influencers compare each group with the rest (Power BI fits a statistical model; the page says its list may differ).
- Custom visuals run in a sandboxed srcdoc frame (allow-scripts only, no network unless pictures are allowed). R visuals and those needing an online service (Power Apps, Power Automate, Mapbox) fall back to their data.
- Q&A matches question words to field names; smart narratives are a summary written here.
- Forecasts use our own exponential smoothing: close to Power BI's, not identical.
- Two paths of equal priority are settled by the first found (Power BI refuses such a model).

## Checks

`npm test` in both. `test/tools/calc.ts` compares formulas with the results Power BI stored in a file;
`test/tools/oracle.ts` compares totals with CSV exports. Samples: `~/dev/pbix-corpus`, `~/dev/pbix-ref`.
