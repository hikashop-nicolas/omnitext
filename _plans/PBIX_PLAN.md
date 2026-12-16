# Power BI (.pbix) viewer

Issue #84. Built 2026-12-04: github.com/hikashop-nicolas/daxlang (DAX engine) and
github.com/hikashop-nicolas/pbixview (reader and screen), shipped in Omnitext 2.11.

Opens .pbix, .pbit (templates, no data), .pbip projects (folder or zip). Protected (sensitivity label) files get a message.

## Still to do

- Translations other than French.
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
- Places are found on the device in a GeoNames list (github hikashop-nicolas/places-data, 7 MB, made by pbixview `scripts/places.mjs`), downloaded once after a question.
- ImageUrl columns and measures show pictures; the Data tab follows "view as".
- Q&A reads the model's own synonyms (linguistic schema), turns named values into filters, and understands top N, counts, "over time" and chart words.
- Key influencers keep only significant groups (z-test for shares, Welch's t-test for column averages) and fit trends for number fields.
- Two relationship paths of equal priority get a note above the report (Power BI refuses such a model; the first path is used).

- Theme colours (ColorId and Percent) resolved everywhere; page backgrounds from the theme.
- Page navigator honours hidden pages, layout and colours; bookmark navigator marks the selected one. Hidden pages get no tab, as in Power BI.
- Phone: pinch zoom without reflow, a "..." menu for tabs that do not fit, focus view of one visual, full screen; Android back closes the menu or focus view.
- Format page (Power BI) and README section with a screenshot of our own Harbor Bakery project (pbixview examples/), whose tables are all DAX: templates and projects now work out calculated tables and columns.

## Known gaps

- Key influencers: no "Top segments" tab; a measure target (no rows to test) keeps the plain group comparison. Power BI's model can rank differently.
- Custom visuals run in a sandboxed srcdoc frame (allow-scripts only, no network unless pictures are allowed). R visuals and those needing an online service (Power Apps, Power Automate, Mapbox) fall back to their data.
- Q&A is word matching on names and synonyms, not Power BI's language model. Smart narratives are a summary written here (Copilot ones need Power BI's online service).
- Forecasts use our own exponential smoothing: close to Power BI's, not identical.

## Checks

`npm test` in both. `test/tools/calc.ts` compares formulas with the results Power BI stored in a file;
`test/tools/oracle.ts` compares totals with CSV exports. Samples: `~/dev/pbix-corpus`, `~/dev/pbix-ref`.
