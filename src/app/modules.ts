// Every editor and format the app registers (descriptors only; impls load on demand).
import { OmnitextEngine } from "../core/engine";
import type { FormatDescriptor } from "../core/types";
import { BLANK_BINARY_FORMATS } from "../formats/blank-templates";
import { makeTextFormats } from "../formats/codemirror-formats";
import { makeGenericViewerFormats, makeViewerFormats } from "../formats/binary-viewers";
import { codemirrorEditor } from "../editors/codemirror";
import { milkdownEditor } from "../editors/milkdown";
import { docxEditor } from "../editors/docx";
import { docEditor } from "../editors/doc";
import { odtEditor } from "../editors/odt";
import { rtfEditor } from "../editors/rtf";
import { previewEditor } from "../editors/preview";
import { quillEditor } from "../editors/quill";
import { sheetEditor } from "../editors/sheet";
import { tableEditor } from "../editors/table";
import { treeEditor } from "../editors/tree";
import { cssFormat } from "../formats/css";
import { csvFormat } from "../formats/csv/index";
import { dotenvFormat } from "../formats/dotenv";
import { htmlFormat } from "../formats/html";
import { iniFormat } from "../formats/ini";
import { javascriptFormat } from "../formats/javascript";
import { jsonFormat } from "../formats/json";
import { json5Format } from "../formats/json5";
import { docxFormat } from "../formats/docx";
import { docFormat } from "../formats/doc";
import { markdownFormat } from "../formats/markdown";
import { odsFormat } from "../formats/ods";
import { odtFormat } from "../formats/odt";
import { propertiesFormat } from "../formats/properties";
import { pythonFormat } from "../formats/python";
import { sqlFormat } from "../formats/sql";
import { shellFormat } from "../formats/shell";
import { tomlFormat } from "../formats/toml";
import { tsvFormat } from "../formats/tsv";
import { typescriptFormat } from "../formats/typescript";
import { pdfFormat } from "../formats/pdf";
import { rtfFormat } from "../formats/rtf";
import { xlsFormat, xlsTextFormat } from "../formats/xls";
import { sheetExportFormats } from "../formats/sheet-export";
import { xlsxFormat } from "../formats/xlsx";
import { xmlFormat } from "../formats/xml";
import { yamlFormat } from "../formats/yaml";
import { imageEditor } from "../editors/image";
import { scoreEditor } from "../editors/score";
import { filerobotEditor } from "../editors/filerobot";
import { mediaEditor } from "../editors/media";
import { archiveEditor } from "../editors/archive";
import { binaryEditor } from "../editors/binary";
import { largeTextEditor } from "../editors/largetext";
import { latexPreviewEditor } from "../editors/latexpreview";
import { svgEditor } from "../editors/svgeditor";
import { geoEditor } from "../editors/geoeditor";
import { subtitleEditor } from "../editors/subtitle";
import { psdViewer } from "../editors/psdviewer";
import { aiViewer } from "../editors/aiviewer";
import { fontViewer } from "../editors/fontviewer";
import { sqliteViewer } from "../editors/sqliteviewer";
import { ipynbViewer } from "../editors/ipynbviewer";
import { pmdViewer } from "../editors/pmdviewer";
import { emailViewer } from "../editors/emailviewer";
import { vaultEditor } from "../editors/vault";
import { kdbxFormat } from "../formats/kdbx";
import { whatsappBackupFormat } from "../formats/whatsapp-backup";
import { pimViewer } from "../editors/pimviewer";
import { pbixViewer } from "../editors/pbixviewer";
import { walletViewer } from "../editors/walletviewer";
import { pdfCraftEditor } from "../editors/pdfcraft";
import { tiffViewer } from "../editors/tiffviewer";
import { torrentViewer } from "../editors/torrentviewer";
import { model3dViewer } from "../editors/model3dviewer";
import { parquetViewer } from "../editors/parquetviewer";
import { chemViewer } from "../editors/chemviewer";
import { heicViewer } from "../editors/heicviewer";
import { ebookViewer } from "../editors/ebookviewer";
import { dxfViewer } from "../editors/dxfviewer";
import { dicomViewer } from "../editors/dicomviewer";
import { traceViewer } from "../editors/traceviewer";
import { recordsViewer } from "../editors/recordsviewer";
import { rawViewer } from "../editors/rawviewer";
import { pptxCraftEditor } from "../editors/pptxcraft";
import { pptxFormat } from "../formats/pptx";
import { pptFormat } from "../formats/ppt";
import { odpFormat } from "../formats/odp";
import { epubFormat } from "../formats/epub";
import { latexFormat } from "../formats/latex";
import { asciidocFormat } from "../formats/asciidoc";
import { mermaidFormat } from "../formats/mermaid";
import { graphvizFormat } from "../formats/graphviz";
import { svgFormat } from "../formats/svg";
import { geojsonFormat } from "../formats/geojson";
import { kmlFormat } from "../formats/kml";
import { kmzFormat } from "../formats/kmz";
import { gpxFormat } from "../formats/gpx";
import { abcFormat, guitarproFormat, midiFormat, mscxFormat, msczFormat, musicxmlFormat, mxlFormat, scorePdfFormat } from "../formats/musicxml";
import { topojsonFormat } from "../formats/topojson";
import { wktFormat } from "../formats/wkt";
import { srtFormat } from "../formats/srt";
import { vttFormat } from "../formats/vtt";
import { assFormat } from "../formats/ass";
import { ssaFormat } from "../formats/ssa";
import { microdvdFormat } from "../formats/microdvd";
import { lrcFormat } from "../formats/lrc";
import { ttmlFormat } from "../formats/ttml";
import { sbvFormat } from "../formats/sbv";
import { samiFormat } from "../formats/sami";
import { mpl2Format } from "../formats/mpl2";
import { ytjsonFormat } from "../formats/ytjson";
import { spruceFormat } from "../formats/spruce";
import { ttxtSubFormat } from "../formats/ttxtsub";
import { shpFormat } from "../formats/shp";
import { psdFormat } from "../formats/psd";
import { aiFormat } from "../formats/ai";
import { fontFormat } from "../formats/font";
import { pbixFormat } from "../formats/pbix";
import { molFormat, rxnFormat, sdfFormat, smilesFormat } from "../formats/chem";
import { pkpassFormat } from "../formats/pkpass";
import { healthCardFormat } from "../formats/healthcard";
import { boardingPassFormat } from "../formats/boardingpass";
import { sqliteFormat } from "../formats/sqlite";
import { ipynbFormat } from "../formats/ipynb";
import { pmdFormat } from "../formats/pmd";
import { emlFormat } from "../formats/eml";
import { msgFormat } from "../formats/msg";
import { icsFormat } from "../formats/ics";
import { vcfFormat } from "../formats/vcf";
import { tiffFormat } from "../formats/tiff";
import { torrentFormat } from "../formats/torrent";
import { model3dFormat } from "../formats/model3d";
import { parquetFormat } from "../formats/parquet";
import { heicFormat } from "../formats/heic";
import { emfFormat, wmfFormat } from "../formats/metafile";
import { ebookFormat } from "../formats/ebook";
import { dxfFormat } from "../formats/dxf";
import { dwgFormat } from "../formats/dwg";
import { dicomFormat } from "../formats/dicom";
import { perfettoFormat } from "../formats/perfetto";
import { chromeTraceFormat } from "../formats/chrometrace";
import { systraceFormat } from "../formats/systrace";
import { traceFormats } from "../formats/trace-formats";
import { arrowFormat } from "../formats/arrow";
import { rawFormat } from "../formats/raw";
import { profileFormats } from "../formats/profiles";
import { profileViewer } from "../editors/profileviewer";

/** The curated formats the New dialog offers, in registration order. */
export const NEW_FORMATS: readonly FormatDescriptor[] = [
  jsonFormat,
  json5Format,
  markdownFormat,
  csvFormat,
  tsvFormat,
  xlsxFormat,
  xlsFormat,
  pdfFormat,
  rtfFormat,
  odtFormat,
  docxFormat,
  docFormat,
  odsFormat,
  latexFormat,
  asciidocFormat,
  mermaidFormat,
  graphvizFormat,
  svgFormat,
  geojsonFormat,
  kmlFormat,
  kmzFormat,
  gpxFormat,
  icsFormat,
  vcfFormat,
  kdbxFormat,
  whatsappBackupFormat,
  musicxmlFormat,
  mxlFormat,
  msczFormat,
  mscxFormat,
  topojsonFormat,
  wktFormat,
  srtFormat,
  vttFormat,
  assFormat,
  ssaFormat,
  microdvdFormat,
  lrcFormat,
  ttmlFormat,
  sbvFormat,
  samiFormat,
  mpl2Format,
  ytjsonFormat,
  spruceFormat,
  ttxtSubFormat,
  shpFormat,
  psdFormat,
  aiFormat,
  yamlFormat,
  xmlFormat,
  tomlFormat,
  iniFormat,
  htmlFormat,
  cssFormat,
  javascriptFormat,
  typescriptFormat,
  pythonFormat,
  sqlFormat,
  shellFormat,
  dotenvFormat,
  propertiesFormat,
];

/** What the New dialog lists: the formats above, plus viewer formats that have a blank template (a PNG). */
export const NEW_DIALOG_FORMATS: readonly FormatDescriptor[] = [
  ...NEW_FORMATS,
  ...makeViewerFormats().filter((f) => (BLANK_BINARY_FORMATS as readonly string[]).includes(f.manifest.id)),
];

/** The engine with every editor and format registered; tools come later, after i18n. */
export function createEngine(): OmnitextEngine {
  // The PDF and deck editors run on the engines (see vite.config.ts); a build without them opens PDF and PPTX in the hex viewer.
  const engine = new OmnitextEngine({ fallbackEditorId: "codemirror", binaryFallbackEditorId: "binary", preferredByFormat: { ...(__CRAFT_PDF__ ? { pdf: "pdfcraft" } : {}), ...(__CRAFT_DECK__ ? { pptx: "pptxcraft", ppt: "pptxcraft", odp: "pptxcraft" } : {}) } });
  engine.registerEditor(codemirrorEditor);
  engine.registerEditor(tableEditor);
  engine.registerEditor(previewEditor);
  engine.registerEditor(treeEditor);
  engine.registerEditor(milkdownEditor);
  engine.registerEditor(quillEditor);
  if (__CRAFT_PDF__) engine.registerEditor(pdfCraftEditor);
  engine.registerEditor(rtfEditor);
  engine.registerEditor(odtEditor);
  engine.registerEditor(docxEditor);
  engine.registerEditor(docEditor);
  engine.registerEditor(sheetEditor);
  engine.registerEditor(imageEditor);
  engine.registerEditor(scoreEditor);
  engine.registerEditor(filerobotEditor);
  engine.registerEditor(mediaEditor);
  engine.registerEditor(archiveEditor);
  engine.registerEditor(latexPreviewEditor);
  engine.registerEditor(svgEditor);
  engine.registerEditor(geoEditor);
  engine.registerEditor(subtitleEditor);
  engine.registerEditor(psdViewer);
  engine.registerEditor(aiViewer);
  engine.registerEditor(fontViewer);
  engine.registerEditor(sqliteViewer);
  engine.registerEditor(ipynbViewer);
  // Experimental; a build without the engine opens .pmd in the text editor.
  if (__PMD_ENGINE__) engine.registerEditor(pmdViewer);
  engine.registerEditor(emailViewer);
  engine.registerEditor(pimViewer);
  engine.registerEditor(vaultEditor);
  engine.registerEditor(pbixViewer);
  engine.registerEditor(walletViewer);
  engine.registerEditor(tiffViewer);
  engine.registerEditor(torrentViewer);
  engine.registerEditor(model3dViewer);
  engine.registerEditor(parquetViewer);
  engine.registerEditor(chemViewer);
  engine.registerEditor(heicViewer);
  engine.registerEditor(ebookViewer);
  engine.registerEditor(dxfViewer);
  engine.registerEditor(dicomViewer);
  engine.registerEditor(traceViewer);
  engine.registerEditor(recordsViewer);
  engine.registerEditor(rawViewer);
  engine.registerEditor(profileViewer);
  if (__CRAFT_DECK__) engine.registerEditor(pptxCraftEditor);
  engine.registerEditor(binaryEditor);
  engine.registerEditor(largeTextEditor);
  for (const f of NEW_FORMATS) engine.registerFormat(f);
  // Scores scoredit only reads: opened, never created.
  for (const f of [abcFormat, guitarproFormat, midiFormat, scorePdfFormat]) engine.registerFormat(f);
  // The long tail of text formats (highlighting via CodeMirror). Registered for opening
  // existing files; the New dialog stays the curated FORMATS list above.
  for (const f of makeTextFormats()) engine.registerFormat(f);
  // Image / audio / video viewer formats (read-only), plus generic ones for MIME-class routing.
  for (const f of makeViewerFormats()) engine.registerFormat(f);
  for (const f of makeGenericViewerFormats()) engine.registerFormat(f);
  // Office/book viewers (read-only, open-only: not offered in the New dialog).
  engine.registerFormat(pptxFormat);
  engine.registerFormat(pptFormat);
  engine.registerFormat(odpFormat);
  engine.registerFormat(epubFormat);
  // After xlsFormat, so a real .xls stays the default for its extension.
  engine.registerFormat(xlsTextFormat);
  // Spreadsheet exports under a web page or XML name: claimed by content in openBuffer, never by name.
  for (const f of sheetExportFormats) engine.registerFormat(f);
  // Data/design viewers (open-only). ipynb is text (raw editing via the text
  // editor); font/sqlite/eml/msg/tiff/torrent are binary.
  engine.registerFormat(fontFormat);
  engine.registerFormat(pbixFormat);
  engine.registerFormat(molFormat);
  engine.registerFormat(sdfFormat);
  engine.registerFormat(rxnFormat);
  engine.registerFormat(smilesFormat);
  engine.registerFormat(pkpassFormat);
  engine.registerFormat(healthCardFormat);
  engine.registerFormat(boardingPassFormat);
  engine.registerFormat(sqliteFormat);
  engine.registerFormat(ipynbFormat);
  engine.registerFormat(pmdFormat);
  engine.registerFormat(emlFormat);
  engine.registerFormat(msgFormat);
  engine.registerFormat(tiffFormat);
  engine.registerFormat(torrentFormat);
  engine.registerFormat(model3dFormat);
  engine.registerFormat(parquetFormat);
  engine.registerFormat(heicFormat);
  engine.registerFormat(wmfFormat);
  engine.registerFormat(emfFormat);
  engine.registerFormat(ebookFormat);
  engine.registerFormat(dxfFormat);
  engine.registerFormat(dwgFormat);
  engine.registerFormat(dicomFormat);
  engine.registerFormat(perfettoFormat);
  engine.registerFormat(chromeTraceFormat);
  engine.registerFormat(systraceFormat);
  for (const f of traceFormats) engine.registerFormat(f);
  engine.registerFormat(arrowFormat);
  engine.registerFormat(rawFormat);
  for (const f of profileFormats) engine.registerFormat(f);
  return engine;
}
