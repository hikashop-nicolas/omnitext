# Power BI (.pbix) viewer

Issue #84. Built 2026-12-04, local only: `~/dev/daxlang` (DAX engine), `~/dev/pbixview` (reader and
screen), branch `pbix` of Omnitext in `~/dev/omnitext-pbix`.

## Before publishing

- Publish daxlang and pbixview, then replace the `file:` dependencies in both package.json.
- Heavy visuals run on the page's own thread: each is stopped after 5 s. Move to a worker.
- Android intent filter, format page, translations other than French.

## Known gaps

- Maps are drawn by country, US state or latitude and longitude, from bundled outlines; cities and postal codes need an online lookup and stay as tables.
- Key influencers compare each group with the rest (Power BI fits a statistical model; the page says its list may differ).
- Custom visuals run their own code in a sandboxed srcdoc frame (allow-scripts only, CSP with no network); old ones get jQuery and lodash as Power BI's host gave them. R visuals and those needing an online service (Power Apps, Power Automate, Mapbox) fall back to their data. Have the sandbox reviewed before publishing.
- Q&A matches question words to field names; smart narratives are a summary of the page written here (Power BI's come from Copilot).
- Bookmarks, drill-down on charts, conditional formatting. Relative date slicers are shown, not applied.
- "Up to the last date" slicer conditions are not applied; the visual is flagged.
- DAX: no ROLLUP, window functions, calculation groups; ambiguous relationship paths are not settled as Power BI does.
- .pbit templates, models with compressed or encrypted parts other than those seen in samples.

## Checks

`npm test` in both. `test/tools/calc.ts` compares formulas with the results Power BI stored in a file;
`test/tools/oracle.ts` compares totals with CSV exports. Samples: `~/dev/pbix-corpus`, `~/dev/pbix-ref`.
