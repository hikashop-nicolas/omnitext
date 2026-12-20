// Words people search formats by: the name the website's format pages use, product names and
// families. English and brand names only for now. Keyed by registry id; a test keeps the page
// names in step with scripts/format-pages.data.mjs.

const GROUPS: [ids: string[], words: string][] = [
  [["pdf"], "PDF acrobat adobe document portable"],
  [["docx", "doc"], "Word document word microsoft office text"],
  [["odt"], "OpenDocument text libreoffice openoffice writer office document"],
  [["pptx", "ppt", "odp"], "PowerPoint presentation powerpoint slides slideshow deck office impress keynote"],
  [["xlsx", "xls"], "Excel spreadsheet excel microsoft office table workbook"],
  [["ods"], "OpenDocument spreadsheet libreoffice openoffice calc office table"],
  [["csv", "tsv"], "CSV spreadsheet table comma tab data excel"],
  [["dwg"], "DWG drawing autocad cad plan"],
  [["dxf"], "DXF drawing autocad cad plan"],
  [["epub"], "EPUB book ebook e-book reader"],
  [["srt", "ssa", "sbv", "ttml", "lrc", "microdvd", "sami", "mpl2", "ttxt", "ytjson", "spruce"], "SRT subtitles subtitle captions lyrics"],
  [["vtt"], "WebVTT subtitles subtitle captions"],
  [["ass"], "ASS/SSA subtitles subtitle captions"],
  [["geojson", "topojson", "shp", "wkt"], "GeoJSON map gis shapefile geography"],
  [["kml", "kmz"], "KML map google earth placemark"],
  [["gpx"], "GPX track map gps route hike"],
  [["png", "jpeg", "gif", "webp", "avif", "jxl", "bmp", "icon", "wmf", "emf"], "picture image photo jpg"],
  [["svg"], "SVG vector image drawing"],
  [["eml"], "Email message email mail"],
  [["msg"], "Outlook message outlook email mail"],
  [["sqlite"], "SQLite database database sql db"],
  [["ipynb"], "Jupyter notebook jupyter python notebook data"],
  [["parquet", "arrow"], "Parquet data table columnar"],
  [["pbix"], "Power BI report microsoft dashboard"],
  [["molfile", "sdf", "rxn", "smiles"], "Chemical structure chemistry molecule"],
  [["psd"], "Photoshop document photoshop adobe image layers"],
  [["heic"], "HEIC photo iphone apple image picture"],
  [["dicom"], "DICOM image medical scan x-ray"],
  [["perfetto", "chrometrace", "systrace", "ctrace", "fuchsia", "ninjalog", "strace", "logcat"], "Performance trace profiler"],
  [["pprof", "perfscript", "collapsed", "geckoprofile", "cpuprofile", "speedscope", "simpleperf"], "CPU profile profiler flame graph"],
  [["zip", "7z", "rar", "tar", "xz", "bzip2", "jar", "cbz"], "archive compressed folder"],
  [["mp4", "mkv", "mov", "avi", "webmv", "wmv", "mpeg", "ogv", "3gp", "mpegts"], "video movie film clip"],
  [["mp3", "flac", "wav", "m4a", "aac", "oga", "weba", "mka", "wma"], "audio music sound song podcast"],
  [["musicxml", "mxl"], "MusicXML sheet music score notation"],
  [["mscz", "mscx"], "MuseScore sheet music score notation"],
  [["guitarpro"], "Guitar Pro tablature tab guitar music"],
  [["midi"], "MIDI music"],
  [["abc"], "ABC sheet music score notation"],
  [["score-pdf", "pdf"], "score PDFs sheet music"],
  [["markdown", "pmd"], "Markdown text notes"],
  [["html"], "HTML web page"],
  [["latex"], "LaTeX tex paper math"],
  [["asciidoc"], "AsciiDoc text documentation"],
  [["mermaid"], "Mermaid diagram chart flowchart"],
  [["graphviz"], "Graphviz graph diagram dot"],
  [["json"], "JSON data"],
  [["model3d"], "3D model mesh cad"],
  [["raw"], "camera RAW photo picture image"],
  [["ics", "vcf"], "calendar and contact calendar event contact address book"],
  [["font"], "font typeface"],
  [["ebook"], "Kindle and FictionBook e-book book ebook kindle"],
  [["kdbx"], "KeePass password file password vault"],
  [["pkpass", "bcbp", "healthcard"], "wallet passes wallet ticket boarding pass"],
  [["tiff"], "TIFF image picture scan"],
  [["ai"], "Illustrator adobe vector drawing"],
  [["torrent"], "torrent download"],
];

/** By the editor a format opens in, when no group names it. */
const EDITOR_WORDS: Record<string, string> = { codemirror: "source code programming text" };

export const FORMAT_WORDS: Readonly<Record<string, string>> = (() => {
  const out: Record<string, string> = {};
  for (const [ids, words] of GROUPS) for (const id of ids) out[id] = `${out[id] ? `${out[id]} ` : ""}${words}`;
  return out;
})();

export function formatWords(id: string, editorId: string): string {
  return `${FORMAT_WORDS[id] ?? ""} ${EDITOR_WORDS[editorId] ?? ""}`.trim().toLowerCase();
}
