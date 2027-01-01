// The prose for the per-format pages. The facts that can go stale (which extensions a
// format claims, which editor opens it, whether it is read-only) are NOT here: the
// generator reads those from the format modules the app itself registers, and refuses to
// build a page for an id the app no longer has. What lives here is the part no registry can
// know, which is why someone arriving from a search box should care.
//
// Keep an entry honest. If Omnitext only reads a format, say reads, not edits.

/**
 * @typedef {object} FormatPage
 * @property {string} id        Page slug, used for the URL.
 * @property {string[]} formats Registry ids this page speaks for; every one must exist in
 *                              the app, and their extensions are what the page lists.
 * @property {string} name      How people say it ("Word document", not "docx").
 * @property {string} headline  Page <h1> and <title> lead.
 * @property {string} summary   Meta description; one sentence, under ~155 characters.
 * @property {string} lead      Opening paragraph.
 * @property {string[]} can     What you can actually do, most useful first.
 * @property {string} [note]    A caveat or a detail worth knowing. Optional.
 * @property {string[]} [card] The extensions its card on the formats index shows, when the first
 *                              few would be variants (.apng, .jpeg). Each must be one the page lists.
 * @property {string} [formatsByEditor] Fill `formats` from the app: every format this editor
 *                              opens natively that no other page covers (the source code page).
 * @property {boolean} [viewOnly] The format opens in a viewer and is never written back; the
 *                              page then says so instead of promising an edit and a save.
 * @property {{name: string, caption: string}} [shot] Screenshot in public/shots (name.webp
 *                              plus name-light.webp) and the caption under it. The caption
 *                              says what is actually in the picture: several pages share a
 *                              surface, and a shared shot must not claim to be the format
 *                              the page is about.
 */

/** @type {FormatPage[]} */
export const PAGES = [
  {
    id: "pdf",
    shot: {
      name: "pdf",
      caption:
        "A PDF open in Omnitext: the text on the page is edited in place, and the rest of the file is left as it was.",
    },
    formats: ["pdf"],
    name: "PDF",
    headline: "Edit a PDF in your browser",
    summary:
      "Open a PDF, edit its text, add pages or images, and save it back. Nothing is uploaded: the file stays on your device.",
    lead: "Most sites that edit PDFs ask you to upload the file to their server first. Omnitext does the work in the browser instead, so the document never leaves your machine, and there is no account, no watermark and no page limit.",
    can: [
      "Change the text that is already on the page, keeping the original font where it can be reused",
      "Add, delete, rotate and reorder pages",
      "Place images and draw over the page, with any picture Omnitext opens (a phone's HEIC or WebP photo included)",
      "Play the sounds and videos embedded in the PDF",
      "Cover something up rather than leaving it readable underneath",
      "Fill in and keep form fields",
      "Print, or export back to PDF at full quality",
    ],
    note: "Scanned pages are pictures of text, not text. Omnitext shows and rearranges them, but the words in a scan cannot be retyped until they have been recognised.",
  },
  {
    id: "docx",
    shot: {
      name: "docx",
      caption:
        "A Word document open in Omnitext, with its headings, table and list intact.",
    },
    formats: ["docx", "doc"],
    name: "Word document",
    headline: "Open and edit a .docx without Word",
    summary:
      "Edit Word documents in the browser, keeping the parts you did not touch exactly as they were. No account, no upload.",
    lead: "A .docx is a zip of XML. Omnitext edits the document inside it and writes the archive back, so everything you did not touch stays byte for byte as the original had it, including the parts Omnitext does not itself understand.",
    can: [
      "Edit text with headings, bold, italic, lists, tables and links",
      "See and add comments, with your name from Settings as the author",
      "Insert images",
      "Track what changed against the version you opened",
      "Open password-protected .docx and .doc files, which save locked with the same password",
      "Print or save as PDF",
    ],
    note: "Files in the old binary .doc format open and save back as .doc, rebuilt from the text and its formatting; Omnitext warns before a save that would leave out macros or other content it cannot rebuild. Each file is saved in the format it was opened in: Omnitext does not convert between .doc, .docx and .odt.",
  },
  {
    id: "odt",
    shot: {
      name: "odt",
      caption:
        "An OpenDocument text file open in Omnitext, in the same editor Word documents use.",
    },
    formats: ["odt"],
    name: "OpenDocument text",
    headline: "Open and edit an .odt in your browser",
    summary:
      "Edit OpenDocument text files from LibreOffice or OpenOffice, in the browser, with the rest of the document left intact.",
    lead: "Omnitext opens .odt through the same editor as Word documents, so the two behave alike, and writes the file back in place rather than regenerating it from scratch.",
    can: [
      "Edit text with headings, bold, italic, lists, tables and links",
      "Insert images",
      "Print or save as PDF",
      "Open flat .fodt files and save them back flat, or export an .odt as .fodt and back",
      "Open a password-protected .odt, which saves locked with the same password",
    ],
  },
  {
    id: "pptx",
    shot: {
      name: "pptx",
      caption:
        "A PowerPoint presentation open in Omnitext, with its slides down the side and a slide holding a table open for editing.",
    },
    formats: ["pptx", "ppt", "odp"],
    card: [".pptx", ".ppt", ".odp"],
    name: "PowerPoint presentation",
    headline: "Open, edit and present a .pptx in your browser",
    summary:
      "Edit PowerPoint slides, run the slideshow with a presenter view, and export to PDF. No account, no upload: the file stays on your device.",
    lead: "Opening a presentation someone sent you usually means installing PowerPoint or uploading the file to an online office suite. Omnitext opens the .pptx in the browser, lets you change it and present it, and saves it back as a .pptx, without the file ever leaving your device. Old .ppt files and LibreOffice .odp slides open in the same editor.",
    can: [
      "Edit text, with bold, italic, size, colour, bullets and alignment",
      "Add text boxes, shapes, pictures, tables, video and audio",
      "Add, duplicate, delete and reorder slides, and group them in sections",
      "Write speaker notes, and edit the slide master and its layouts",
      "Present full screen, with a presenter view showing your notes and the next slide",
      "Export to PDF as slides, notes pages or handouts, or one slide as an image",
      "Open a password-protected .pptx or .odp, which saves locked with the same password",
    ],
    note: "PowerPoint 97-2003 .ppt files and LibreOffice Impress .odp files save back in their own format. Before saving, Omnitext lists anything that format cannot hold, and File can export a .pptx copy instead.",
  },
  {
    id: "xlsx",
    shot: {
      name: "sheet",
      caption:
        "An Excel workbook open in Omnitext, with the totals recalculated from the formulas in the file.",
    },
    formats: ["xlsx", "xls"],
    name: "Excel spreadsheet",
    headline: "Edit an .xlsx and keep the formulas working",
    summary:
      "A browser spreadsheet editor that preserves formulas and recalculates them, then writes the workbook back in place.",
    lead: "Most browser spreadsheet viewers show you values and lose the formulas behind them. Omnitext keeps the formulas, recalculates when you change a cell they depend on, and writes the workbook back without disturbing the sheets and settings you never opened.",
    can: [
      "Edit cells across several sheets, with the tabs along the bottom",
      "Keep existing formulas and write new ones, recalculated as you type",
      "Sort and edit large sheets without loading them into a server",
      "Open macro workbooks (.xlsm) and Excel templates; a macro runs only after you turn macros on, and Excel 4.0 macro sheets show read-only",
      "Open, edit and save binary .xlsb workbooks",
      "Save back to .xlsx, or export the sheet as CSV",
      "Open and save older .xls workbooks (Excel 97-2003, and Excel 5 and earlier) with all their sheets, formulas and formatting",
      "Open password-protected .xlsx, .xlsb and .xls workbooks, which save locked with the same password",
      "Open Excel 2003 XML spreadsheets and tables saved as a web page (.xml, .htm, .mht) as spreadsheets, and save them as a new .xlsx beside the original",
    ],
    note: "An .xls is saved as Excel 97-2003 with its charts, shapes and macros. Features that format cannot hold, like tables, sparklines or data bars, are not offered while an .xls is open, and Omnitext asks before saving if anything would be left out.",
  },
  {
    id: "ods",
    shot: {
      name: "ods",
      caption:
        "An OpenDocument spreadsheet open in Omnitext, formulas and all.",
    },
    formats: ["ods"],
    name: "OpenDocument spreadsheet",
    headline: "Edit an .ods spreadsheet in the browser",
    summary:
      "Open OpenDocument spreadsheets, edit cells, keep formulas recalculating, and save the file back.",
    lead: "The same spreadsheet editor that handles .xlsx reads and writes .ods, so a LibreOffice Calc file behaves exactly like an Excel one here.",
    can: [
      "Edit cells across several sheets",
      "Keep and recalculate formulas",
      "Save back to .ods, or to .xlsx by renaming",
      "Open a password-protected .ods, which saves locked with the same password",
    ],
  },
  {
    id: "csv",
    shot: {
      name: "csv",
      caption:
        "A CSV file open as a grid, one column per field.",
    },
    formats: ["csv", "tsv"],
    name: "CSV",
    headline: "Open a CSV as a table, or as text",
    summary:
      "Edit CSV files in a grid or as raw text, with the separator and quoting detected from the file itself.",
    lead: "Omnitext works out the separator, the quoting and the line endings from the file rather than assuming commas, and gives you both a grid to edit in and the raw text underneath.",
    can: [
      "Edit in a grid, with rows and columns you can insert and delete",
      "Switch to the raw text at any time and back",
      "Keep the separator and quoting style the file arrived with",
      "Open files far larger than a spreadsheet page would show comfortably",
    ],
    note: "Tab-separated .tsv files open in the same grid.",
  },
  {
    id: "dwg",
    viewOnly: true,
    shot: {
      name: "dxf",
      caption:
        "The drawing viewer, here with a DXF site plan and its layer list: DWG files open in the same viewer.",
    },
    formats: ["dwg"],
    name: "DWG drawing",
    headline: "Open a DWG drawing without AutoCAD",
    summary:
      "View AutoCAD DWG drawings in the browser: pan, zoom, switch layers on and off, and print the area you mark.",
    lead: "DWG is AutoCAD's own format, and viewing one usually means installing something. Omnitext reads it in the browser, off the main thread so the page stays responsive while a large drawing loads.",
    can: [
      "Pan and zoom around the drawing",
      "Turn individual layers on and off",
      "Mark out a rectangle and print just that area",
      "Open the file on a phone as easily as on a desktop",
    ],
    note: "Drawings open for viewing and printing. Omnitext does not write DWG back.",
  },
  {
    id: "dxf",
    viewOnly: true,
    shot: {
      name: "dxf",
      caption:
        "A DXF site plan open in Omnitext, with its labels, title block and the layer list.",
    },
    formats: ["dxf"],
    name: "DXF drawing",
    headline: "Open a DXF drawing in the browser",
    summary:
      "View DXF CAD drawings with layers, pan and zoom, and print a marked area. Nothing is uploaded.",
    lead: "DXF is the interchange format most CAD tools can export, and Omnitext renders it through the same viewer as DWG, so both behave the same way.",
    can: [
      "Pan and zoom around the drawing",
      "Turn individual layers on and off",
      "Mark out a rectangle and print just that area",
    ],
    note: "Drawings open for viewing and printing. Omnitext does not write DXF back.",
  },
  {
    id: "epub",
    viewOnly: true,
    shot: {
      name: "epub",
      caption:
        "Alice's Adventures in Wonderland open in Omnitext as two pages side by side, with the contents button and a position slider below.",
    },
    formats: ["epub"],
    name: "EPUB book",
    headline: "Read an EPUB in your browser",
    summary: "Open EPUB ebooks and read them page by page, with no reader app and no account.",
    lead: "Omnitext lays an EPUB out as pages you can turn with the buttons, the keyboard or a swipe, rendering the book's own styling.",
    can: [
      "Turn pages with the buttons, the arrow keys or a swipe",
      "Jump to a chapter from the contents, or anywhere with the position slider",
      "Read right-to-left and vertical Japanese books in their own page order, and fixed-layout books as designed",
      "Keep the book on your device: nothing is sent anywhere",
    ],
    note: "Books open for reading. Scripts inside a book never run.",
  },
  {
    id: "srt",
    shot: {
      name: "subtitles",
      caption:
        "The subtitle editor, here with an .srt file: a cue list, the cue you are editing, and a timeline to retime it.",
    },
    formats: ["srt", "ssa", "sbv", "ttml", "lrc", "microdvd", "sami", "mpl2", "ttxt", "ytjson", "spruce"],
    name: "SRT subtitles",
    headline: "Edit .srt subtitles in your browser",
    summary:
      "Edit subtitle timing and text in a proper cue editor, with the video beside it, and save the file back unchanged elsewhere.",
    lead: "Omnitext opens subtitles in an editor built for them: a list of cues, a detail panel for the one you are on, and a waveform timeline you can drag a cue along to retime it.",
    can: [
      "Edit cue text and timings, one cue at a time",
      "Open the video beside the subtitles and watch the current cue follow along",
      "Drag cues on a waveform to retime them against what you can hear",
      "Convert between subtitle formats by saving under another name",
    ],
    note: "The same editor opens the other subtitle formats people run into: SubStation Alpha, YouTube's .sbv and caption JSON, TTML and DFXP from broadcast, LRC lyrics, MicroDVD, SAMI, MPL2, 3GPP timed text and Spruce .stl.",
  },
  {
    id: "vtt",
    shot: {
      name: "subtitles",
      caption:
        "The subtitle editor, shown here with SRT cues; WebVTT files open exactly the same way.",
    },
    formats: ["vtt"],
    name: "WebVTT subtitles",
    headline: "Edit .vtt subtitles in your browser",
    summary:
      "Open WebVTT subtitle files, fix timings and text with the video beside them, and save the file back.",
    lead: "WebVTT is the subtitle format the web itself uses. Omnitext edits it in the same cue editor as every other subtitle format, so moving between them is a matter of the name you save under.",
    can: [
      "Edit cue text and timings",
      "Watch the video beside the cue list, with the current cue highlighted",
      "Drag cues on a waveform to retime them",
      "Save as .srt or .ass instead, when a player wants one of those",
    ],
  },
  {
    id: "ass",
    shot: {
      name: "ass",
      caption:
        "An ASS file with three styles over its video, a line of dialogue on screen, and the style controls of the selected cue below.",
    },
    formats: ["ass"],
    name: "ASS/SSA subtitles",
    headline: "Edit .ass subtitles, styles and all",
    summary:
      "Edit Advanced SubStation subtitles in the browser, with styles preserved and the video rendered as it will look.",
    lead: "ASS carries styling, not just text, and a plain text editor is the wrong tool for it. Omnitext keeps the styles, lets you pick which one a cue uses, and renders the preview the way a player will.",
    can: [
      "Edit cue text and timings without disturbing the style definitions",
      "Assign a style to a cue from the ones the file defines",
      "Preview the video with the subtitles drawn as a player would draw them",
      "Drag cues on a waveform to retime them",
    ],
  },
  {
    id: "geojson",
    shot: {
      name: "map",
      caption:
        "A GeoJSON survey file open in the map editor: the features drawn over the map, with the drawing and measuring tools above.",
    },
    formats: ["geojson", "topojson", "shp", "wkt"],
    name: "GeoJSON",
    headline: "Edit GeoJSON on a map, in the browser",
    summary:
      "Open GeoJSON on an interactive map, move and edit features, and save the file back without reformatting it.",
    lead: "Omnitext draws GeoJSON on a map you can edit directly, and writes changes back into the original text rather than reprinting the whole file, so the parts you did not touch keep their formatting.",
    can: [
      "See the features on a map and pan and zoom around them",
      "Move, edit and delete features on the map itself",
      "Edit the raw JSON when that is quicker",
      "Save without your file being reformatted end to end",
    ],
    note: "TopoJSON, shapefiles (.shp) and WKT open on the same map, read-only: export them as GeoJSON, KML or GPX to edit. A .shp opened on its own shows the shapes without the attributes kept in its .dbf.",
  },
  {
    id: "kml",
    shot: {
      name: "map",
      caption:
        "The map editor, here with a GeoJSON file; KML and KMZ open the same way.",
    },
    formats: ["kml", "kmz"],
    name: "KML",
    headline: "Open a KML file on a map",
    summary:
      "View and edit KML and KMZ from Google Earth on an interactive map, in the browser, with nothing uploaded.",
    lead: "KML is what Google Earth exports. Omnitext puts it on a map you can work with directly, and reads the zipped KMZ form as well.",
    can: [
      "See placemarks, paths and shapes on a map",
      "Move and edit features directly on the map",
      "Open .kmz without unzipping it first",
    ],
  },
  {
    id: "gpx",
    shot: {
      name: "map",
      caption:
        "The map editor, here with a GeoJSON file; a GPX track opens the same way.",
    },
    formats: ["gpx"],
    name: "GPX track",
    headline: "Open a GPX track from your watch or GPS",
    summary:
      "View GPX tracks and waypoints on a map in the browser, edit them, and save the file back.",
    lead: "GPX is what a running watch, a bike computer or a handheld GPS writes. Omnitext shows the track on a map without you signing up to a fitness service to look at your own data.",
    can: [
      "See the track and its waypoints on a map",
      "Edit and delete points",
      "Keep the file on your device rather than uploading it to a platform",
    ],
  },
  {
    id: "images",
    shot: {
      name: "image",
      caption:
        "A photo in the image editor, with its filters below; the viewer reads the text in a picture and switches to this editor in one click.",
    },
    formats: ["png", "jpeg", "gif", "webp", "avif", "jxl", "bmp", "icon", "wmf", "emf"],
    // The card names the formats people know rather than the first few extensions (.apng, .jpeg).
    card: [".png", ".jpg", ".gif", ".webp", ".avif", ".jxl"],
    name: "picture",
    headline: "View and edit a picture in your browser",
    summary:
      "Open PNG, JPEG, GIF, WebP and other pictures, read the text in them, and crop, rotate or touch them up, with nothing uploaded.",
    lead: "Pictures open at once, fitted to the window, with zoom one click away. Omnitext can read the text in a photo or a scan, decode a QR code or barcode in it, and switch to an editor to crop, rotate, resize, filter or annotate, then save the picture back.",
    can: [
      "Zoom in and out, and see the picture at its real size",
      "Watch animated GIF, WebP and PNG pictures play",
      "View Windows WMF and EMF drawings (.wmz and .emz too), drawn sharp at any zoom",
      "Read the text in a photo or scan (OCR), and translate it, on your device",
      "Decode a QR code or barcode shown in the picture",
      "Crop, rotate, flip, resize, adjust, filter and draw on it, then save",
      "Turn a photo of printed sheet music into a score",
    ],
    note: "Editing saves the picture again: an animated GIF keeps only its first frame, and a format the editor can't write (AVIF, JPEG XL, ICO) is saved as PNG. WMF and EMF drawings are view only. Text recognition and translation download their small models the first time, after asking.",
  },
  {
    id: "svg",
    shot: {
      name: "svg",
      caption:
        "An SVG drawing open in the vector editor, with the shape tools on the left.",
    },
    formats: ["svg"],
    name: "SVG",
    headline: "Edit an SVG in your browser",
    summary:
      "Open SVG vector graphics in a real vector editor, or edit the markup directly, and save the file back.",
    lead: "Omnitext opens SVG in a vector editor with shapes, paths and text, and keeps the underlying markup a click away for when editing it by hand is faster.",
    can: [
      "Draw and edit shapes, paths and text",
      "Edit the markup directly and see the result",
      "Export to PNG",
    ],
  },
  {
    id: "eml",
    viewOnly: true,
    shot: {
      name: "email",
      caption:
        "An .eml message open in Omnitext: headers, body, and attachments, with remote content blocked.",
    },
    formats: ["eml"],
    name: "Email message",
    headline: "Open an .eml file without an email client",
    summary:
      "Read .eml email files in the browser, with attachments, and with remote images blocked so nothing phones home.",
    lead: "An .eml is a saved email. Omnitext shows it as the message it is, and renders the HTML body in a sandbox that blocks remote content, so tracking pixels never load and opening the file tells the sender nothing.",
    can: [
      "Read the message with its sender, recipients, date and subject",
      "Save the attachments",
      "Read HTML mail without any of its remote images loading",
    ],
  },
  {
    id: "msg",
    viewOnly: true,
    shot: {
      name: "email",
      caption:
        "A message open in Omnitext, here from an .eml file; Outlook .msg files are shown the same way.",
    },
    formats: ["msg"],
    name: "Outlook message",
    headline: "Open an Outlook .msg file without Outlook",
    summary:
      "Read Outlook .msg files in the browser, with attachments listed, and no remote content loaded.",
    lead: "A .msg is Outlook's own format and usually needs Outlook to open. Omnitext reads it directly and shows the message, with the same sandbox that keeps remote images from loading.",
    can: [
      "Read the message with its sender, recipients and subject",
      "See what was attached",
      "Read it on a machine with no mail client installed",
    ],
  },
  {
    id: "sqlite",
    viewOnly: true,
    shot: {
      name: "sqlite",
      caption:
        "A SQLite database open in Omnitext: the tables on the left, the rows on the right, and a query box above them.",
    },
    formats: ["sqlite"],
    name: "SQLite database",
    headline: "Browse a SQLite database in your browser",
    summary:
      "Open a .sqlite or .db file, look through its tables, and run queries, without installing a database tool.",
    lead: "Omnitext opens a SQLite file and lets you look inside it: the tables it holds, the rows in them, and whatever a query returns. The file stays on your device.",
    can: [
      "List the tables and browse their rows",
      "Run SQL queries against the file",
      "Open a database from an app backup without any tooling",
    ],
  },
  {
    id: "ipynb",
    viewOnly: true,
    shot: {
      name: "notebook",
      caption:
        "A Jupyter notebook open in Omnitext, with its markdown, code and saved output.",
    },
    formats: ["ipynb"],
    name: "Jupyter notebook",
    headline: "Read a Jupyter notebook without Jupyter",
    summary:
      "Open .ipynb notebooks in the browser and read the code, the prose and the saved output together.",
    lead: "A notebook is JSON, and reading one as raw JSON is miserable. Omnitext renders the cells, the markdown and the output that was saved with them, so you can read a notebook someone sent you without starting a kernel.",
    can: [
      "Read code cells, markdown and saved output in order",
      "See charts and tables that were saved with the notebook",
      "Fall back to the raw JSON when you need it",
    ],
    note: "Notebooks open for reading. Nothing is executed, which is also why opening one is safe.",
  },
  {
    id: "parquet",
    viewOnly: true,
    shot: {
      name: "parquet",
      caption:
        "A Parquet file of tide readings open as a table, with each column's type.",
    },
    formats: ["parquet", "arrow"],
    name: "Parquet",
    headline: "Look inside a Parquet file in the browser",
    summary:
      "Open Apache Parquet data files and browse the rows and columns, with no database and no upload.",
    lead: "Parquet is a columnar data format that normally needs a data stack to inspect. Omnitext reads it in the browser and shows you the contents as a table.",
    can: [
      "Browse rows and columns",
      "Check what is actually in a file before wiring it into a pipeline",
      "Keep the data on your machine while you look at it",
    ],
    note: "Apache Arrow and Feather files (.arrow, .feather) open as a table the same way.",
  },
  {
    id: "power-bi",
    viewOnly: true,
    shot: {
      name: "pbix",
      caption:
        "A made-up bakery's sales report, a Power BI project, open in Omnitext: cards, charts, a table and a year slicer, with every figure worked out from the report's own DAX formulas.",
    },
    formats: ["pbix"],
    name: "Power BI report",
    headline: "Open a Power BI report without Power BI",
    summary:
      "View a .pbix report's pages, data and DAX formulas in the browser, on a Mac, Linux or a phone. Nothing is uploaded.",
    lead: "Power BI Desktop only runs on Windows, and the online service wants an account and an upload. Omnitext reads the .pbix file in the browser: it draws the report pages and works out every figure from the data and the DAX formulas stored in the file.",
    can: [
      "Browse the report pages, with charts, tables, matrices, cards, maps and gauges",
      "Click slicers, bars and rows to filter the page, drill down and drill through, follow page and bookmark buttons",
      "See the tables inside the file, sort them and save any of them as CSV",
      "Read every measure and calculated column, and try a DAX formula of your own against the data",
      "Ask a question in words, and use the key influencers and decomposition tree visuals",
      "Read the Power Query steps behind each table",
      "See the report as one of its security roles would",
    ],
    note: "Omnitext shows the data saved in the file and never connects to the report's sources, so it cannot refresh it. The figures are worked out here, not by Power BI, and a rare formula may come out differently. Templates (.pbit) have no data. A Power BI project (.pbip) opens when you drop its folder, or as a zip. Files protected with a sensitivity label cannot be opened. Pictures and map places from the web are fetched only after you allow it.",
  },
  {
    id: "chemistry",
    viewOnly: true,
    shot: {
      name: "chemistry",
      caption:
        "A made-up SDF collection of flavour compounds: each molecule drawn, with its formula, molar mass and data fields.",
    },
    formats: ["molfile", "sdf", "rxn", "smiles"],
    card: [".mol", ".sdf", ".rxn", ".smi"],
    name: "Chemical structure",
    headline: "View molfiles, SDF and SMILES as structures",
    summary:
      "Open .mol, .sdf, .rxn and SMILES files and see the molecules drawn, with formula and molar mass. In the browser, nothing uploaded.",
    lead: "Molfiles and SDF collections are plain text that only make sense once drawn. Omnitext draws them in the browser, without a chemistry suite to install and without sending a compound library anywhere.",
    can: [
      "See a molfile drawn with its own coordinates (V2000 and V3000), or laid out when it has none",
      "Read each molecule's formula and molar mass",
      "Browse an SDF collection as cards, with each record's data fields",
      "Read a reaction (.rxn, or reaction SMILES) as reactants, arrow and products",
      "Open a SMILES list, one molecule a line with its name",
      "Switch to the source text when you need it",
    ],
    note: "The drawings come from OpenChemLib, inside the app. A .smi file is also the extension of SAMI captions: one that reads as SMILES opens as structures, otherwise it opens in the subtitle editor. Chemistry written in LaTeX with chemfig or mhchem is drawn by the LaTeX preview.",
  },
  {
    id: "psd",
    viewOnly: true,
    shot: {
      name: "psd",
      caption:
        "A layered Photoshop file shown as its composite, with the layer list beside it.",
    },
    formats: ["psd"],
    name: "Photoshop document",
    headline: "Open a .psd without Photoshop",
    summary: "View Photoshop PSD files in the browser to see what is in them, with nothing uploaded.",
    lead: "Omnitext renders a PSD so you can see the artwork without a Photoshop licence, which is usually all you need when someone sends you one.",
    can: [
      "See the composed image",
      "Check a file you were sent before asking for another format",
      "Export what you see as an image",
    ],
    note: "PSD opens for viewing. Editing layers is Photoshop's job.",
  },
  {
    id: "heic",
    viewOnly: true,
    shot: {
      name: "heic",
      caption:
        "An iPhone HEIC photo decoded and shown in Omnitext.",
    },
    formats: ["heic"],
    name: "HEIC photo",
    headline: "Open a HEIC photo from an iPhone",
    summary:
      "View HEIC and HEIF photos in the browser and convert them to JPEG or PNG, without uploading your pictures.",
    lead: "iPhones save photos as HEIC, and plenty of software still cannot open them. Omnitext decodes them in the browser, so converting a photo does not mean handing it to a website.",
    can: [
      "See the photo",
      "Save it as JPEG or PNG instead",
      "Convert your own pictures without uploading them anywhere",
    ],
  },
  {
    id: "dicom",
    viewOnly: true,
    shot: {
      name: "dicom",
      caption:
        "A synthetic test phantom saved as DICOM, with the scan's tags beside it.",
    },
    formats: ["dicom"],
    name: "DICOM image",
    headline: "Open a DICOM medical image",
    summary:
      "View DICOM (.dcm) medical images in the browser. The file never leaves your device, which for medical data is the point.",
    lead: "DICOM is what a scanner writes to the disc a hospital hands you. Omnitext displays it without installing a viewer, and without the file going anywhere: for medical images that matters more than convenience.",
    can: [
      "See the image and its metadata",
      "Open the file straight from the disc or the folder you were given",
      "Look at your own scan without uploading it to a service",
    ],
    note: "This is a viewer for looking at a file, not a diagnostic tool.",
  },
  {
    id: "traces",
    viewOnly: true,
    shot: {
      name: "trace",
      caption:
        "Perfetto's public Android 14 cold-start trace: an app's main thread and render thread, each with its running and sleeping states above its slices.",
    },
    formats: ["perfetto", "chrometrace", "systrace", "ctrace", "fuchsia", "ninjalog", "strace", "logcat"],
    name: "Performance trace",
    headline: "Open a Perfetto or Chrome trace on your phone",
    summary:
      "View Android system traces, Chrome traces, systrace and ftrace captures, Fuchsia traces, ninja build logs, strace output and logcat as a timeline, without uploading them anywhere.",
    lead: "A trace from Android's System Tracing, Chrome's tracing or systrace usually means a desktop and a web tool. Omnitext reads the file on the device you recorded it on and draws it as a timeline you can pan and pinch.",
    can: [
      "See CPU scheduling, each thread's running, runnable and sleeping states, process tracks, counters and logcat",
      "Follow flow arrows from one slice to the next, across threads and processes",
      "Search slice names and logcat lines, and filter the rows by process or thread",
      "Read Perfetto protobuf traces (compressed ones too), Chrome JSON traces, systrace text, HTML or compressed (.ctrace), Linux ftrace text (trace-cmd report, the function and function_graph tracers) and Fuchsia FXT traces",
      "See a ninja build log as its build steps packed on parallel workers, with the slowest steps and the time spent per output type",
      "See strace output (with -f, -tt or -ttt and -T) as each thread's system calls, with signals, exits and a per-call summary",
      "Read adb logcat text (threadtime, time or brief): the lines in a filterable table and on each thread's row",
      "Open a zip or tar of traces, such as a Perfetto trace with its logcat, on one timeline",
    ],
    note: "Traces open for viewing. Omnitext does not run SQL queries or metrics on them, as Perfetto's own tools do.",
  },
  {
    id: "profiles",
    viewOnly: true,
    shot: {
      name: "profile",
      caption:
        "Perfetto's public simpleperf profile of Google Maps on Android, as a flame graph coloured by code type: native libraries, ART-compiled and DEX code, with the call under the pointer timed.",
    },
    formats: ["pprof", "perfscript", "collapsed", "geckoprofile", "cpuprofile", "speedscope", "simpleperf"],
    name: "CPU profile",
    headline: "Open a CPU profile as a flame graph on your phone",
    summary:
      "View pprof, perf, Firefox Profiler, Chrome and Node .cpuprofile, speedscope, simpleperf and collapsed-stack profiles as a flame graph and a call tree, without uploading them anywhere.",
    lead: "A sampling profile answers one question: where did the time go? Omnitext reads the profile on the device you have it on and shows the answer as a flame graph you can tap into, a call tree and a table of the hottest functions.",
    can: [
      "Zoom into any frame of the flame graph with a click or a tap, pinch and pan, and see each function's own and total time on hover",
      "Turn the graph upside down to see who calls the hottest functions, and search to highlight a function everywhere it appears",
      "Sort the call tree and the functions table by total or self time, and expand a function to see its callers",
      "Pick a thread or a process, a sample type (CPU, wall time, allocations), and a time range from the samples-over-time strip",
      "Read pprof (gzipped or not), perf script and simpleperf text, Firefox Profiler and samply JSON with their markers, Chrome and Node .cpuprofile, speedscope files, simpleperf protobuf and Brendan Gregg's collapsed stacks",
    ],
    note: "Profiles open for viewing. Omnitext does not symbolize raw addresses: a profile shows the names it was saved with.",
  },
  {
    id: "archives",
    shot: {
      name: "archive",
      caption:
        "A zip archive open in Omnitext: every entry listed, ready to open in place or extract.",
    },
    name: "archive",
    formats: ["zip", "7z", "rar", "tar", "xz", "bzip2", "jar", "cbz"],
    headline: "Open a ZIP, 7z or RAR in your browser",
    summary:
      "Look inside an archive without unpacking it: list the contents, open one file from within it, or extract just that file.",
    lead: "Opening an archive usually means unpacking the whole thing onto your disk to find out what is in it. Omnitext lists the contents in the browser and lets you open a single file straight from inside, in the editor that suits it, without extracting anything.",
    can: [
      "See what is inside before you commit to unpacking it",
      "Open one file from within the archive, in the right editor, with nothing written to disk",
      "Edit it and save it straight back into the archive (zip, tar and 7z)",
      "Step to the previous or next file without going back to the list, in an archive or a dropped folder",
      "Extract a single file instead of all of them",
      "Open password-protected zip and 7z archives, and save an edited file back with the same password",
      "Read file names written by older Windows tools (Shift_JIS, GBK, CP437 and others), with a File name encoding choice if the guess is wrong",
      "Open 7z, RAR, xz and bzip2, not only zip",
      "Look inside a .jar, or read a .cbz comic page by page",
    ],
    note: "Edit a file from inside a zip, tar or 7z and it saves back into the archive. RAR opens for reading only, since no free RAR compressor exists. Compressed tarballs (.tar.gz, .tgz, .tar.xz, .tar.bz2) are recognised too, and an .xz or .bz2 holding a single file opens as that file.",
  },
  {
    id: "video",
    viewOnly: true,
    shot: {
      name: "video",
      caption:
        "A video playing in Omnitext, with the player's own controls: timeline, clock, volume, speed, subtitles and fullscreen.",
    },
    name: "video",
    formats: ["mp4", "mkv", "mov", "avi", "webmv", "wmv", "mpeg", "ogv", "3gp", "mpegts"],
    headline: "Play a video file in your browser",
    summary:
      "Play MP4, MKV, MOV, AVI and more in the browser, with subtitles, and without uploading the file anywhere.",
    lead: "Omnitext plays a video straight from your disk, streaming it as it goes, so a film-sized file never has to be loaded into memory or handed to a website. When the browser cannot play the container, it repackages the stream on the fly rather than giving up, without re-encoding and without touching the original.",
    can: [
      "Play a file straight from your disk, however large it is",
      "Watch containers the browser will not open on its own, repackaged as they play",
      "Play old AVI and WMV files, such as DivX, Xvid and camera videos, which browsers cannot play",
      "Play MPG files, television recordings and the VOB files of an unprotected DVD, joined into one film",
      "Show subtitles, both the ones embedded in the file and a separate subtitle file",
      "Hear audio tracks the browser cannot decode by itself, including Dolby AC-3",
      "Open the subtitle file itself, in the same app, to fix a line or the timing",
    ],
    note: "Video opens for playing, not editing. Nothing is uploaded and nothing is converted on a server: the file stays on your device the whole time.",
  },
  {
    id: "audio",
    viewOnly: true,
    shot: {
      name: "audio",
      caption:
        "An audio file open in Omnitext, with the player controls over the stage."
    },
    name: "audio",
    formats: ["mp3", "flac", "wav", "m4a", "aac", "oga", "weba", "mka", "wma"],
    headline: "Play an audio file in your browser",
    summary:
      "Play MP3, FLAC, WAV, M4A and more in the browser. Nothing is uploaded, and nothing needs installing.",
    lead: "Omnitext plays audio from your disk without an app, a plugin or an upload, including formats a browser will not normally take, such as Apple Lossless.",
    can: [
      "Play a file straight from your disk",
      "Play lossless formats, including FLAC and Apple Lossless",
      "Open a file someone sent you without installing a player for it",
    ],
  },
  {
    id: "musicxml",
    shot: {
      name: "score-page",
      caption:
        "A song for voice and piano (Schubert, from the OpenScore collection) open in the score editor's page view.",
    },
    formats: ["musicxml", "mxl"],
    name: "MusicXML",
    headline: "Open, play and edit MusicXML in your browser",
    summary:
      "Read, play and edit MusicXML and compressed .mxl scores in the browser, then save them back or export them. No account, no upload.",
    lead: "MusicXML is how notation programs pass scores to each other. Omnitext engraves it on the page, plays it, and lets you edit it with real note entry, on a computer or a phone, without installing a notation program.",
    can: [
      "See the score as pages, as one long line to play along with, or as falling notes over a keyboard",
      "Play it with a built-in sound at once, or with recorded instruments, downloaded the first time after asking",
      "Enter and change notes from the computer keyboard, an on-screen piano or fretboard, or a MIDI keyboard",
      "Add marks, dynamics, lyrics, chord symbols and text, change key, time and clef, add bars and instruments, and transpose",
      "Practise with a MIDI keyboard: the score waits for your notes, or runs in time and tells you how it went",
      "Show only your own part when the score has several, and a tab staff for guitar",
      "Save as .musicxml or .mxl, or export as Guitar Pro, MIDI, PDF, MP3 or WAV",
    ],
    note: "A PDF exported from Omnitext carries the score inside it, so opening that PDF again gives back the exact score, ready to edit.",
  },
  {
    id: "mscz",
    shot: {
      name: "score-play",
      caption:
        "The score editor playing a song in its line view, here a MusicXML song; MuseScore files open the same way.",
    },
    formats: ["mscz", "mscx"],
    name: "MuseScore",
    headline: "Open and edit a MuseScore file without MuseScore",
    summary:
      "Open .mscz and .mscx scores from MuseScore 3 and 4 in the browser, play them, edit them and save them back. Nothing is uploaded.",
    lead: "A MuseScore file normally needs MuseScore to open. Omnitext reads it in the browser, plays it, and saves your edits back into the same file, rewriting only the bars you changed so the rest stays as MuseScore wrote it.",
    can: [
      "Read a score someone sent you on a phone or a computer with no notation program",
      "Play it, slower if you like, with the notes lit as they sound",
      "Edit notes, marks, lyrics, chords and instruments, and save straight back to .mscz",
      "Switch to the page, a single long line, or falling notes over a keyboard",
      "Practise your part with a MIDI keyboard",
      "Start a new score from the New dialog, with its title, instruments, key and time",
      "Export as MusicXML, Guitar Pro, MIDI, PDF, MP3 or WAV",
    ],
    note: "Scores from MuseScore 3 and 4 can be edited and saved. Older MuseScore 2 files open for playing and exporting only. If a save cannot carry something over, Omnitext says what.",
  },
  {
    id: "guitarpro",
    shot: {
      name: "score-tab",
      caption:
        "A guitar arrangement of Greensleeves with its tab staff under the notation.",
    },
    formats: ["guitarpro"],
    name: "Guitar Pro",
    headline: "Open a Guitar Pro tab in your browser",
    summary:
      "Read and play Guitar Pro 3 to 7 tabs in the browser, with notation and tab together, and edit Guitar Pro 7 files. No install, no upload.",
    lead: "Omnitext opens Guitar Pro files from version 3 to 7, shows the notation with the tab underneath, and plays them, so a tab someone sent you does not mean buying or installing anything.",
    can: [
      "Read the tab and the notation together, or turn the tab staff off",
      "Play it, with a fretboard under the score showing where the notes are",
      "Slow it down to learn a passage",
      "Edit a Guitar Pro 7 file, entering notes on the fretboard, and save it back",
      "Export any of them as Guitar Pro 7, MusicXML, MIDI, PDF, MP3 or WAV",
    ],
    note: "Files from Guitar Pro 3 to 6 (.gp3, .gp4, .gp5, .gpx) open for playing and exporting; export as Guitar Pro 7 to edit them. A .gpx that is a GPS track still opens on the map.",
  },
  {
    id: "midi",
    shot: {
      name: "score-keys",
      caption:
        "A MIDI file (a Schumann song, exported from the OpenScore collection) as falling notes over the keyboard.",
    },
    formats: ["midi"],
    name: "MIDI",
    headline: "Open a MIDI file as a score, or as falling notes",
    summary:
      "Play MIDI files in the browser as sheet music or as falling notes over a keyboard, practise them with a MIDI keyboard, edit them and save them back.",
    lead: "Omnitext turns a MIDI file into something to read and play along with. A file exported from a score opens as notation; one played in by hand opens as notes falling onto a keyboard, which reads better than notation for a performance.",
    can: [
      "Play it with a built-in sound, or with recorded instruments after you allow the download",
      "Switch between the page, one long line, and falling notes over a keyboard",
      "Practise along with a MIDI keyboard, with the music waiting for you or running in time",
      "Slow it down, and show only the parts you want",
      "Edit notes, tempo, key and time in the page view, and save straight back to the .mid file",
      "Export it as MusicXML, Guitar Pro, PDF, MP3 or WAV",
    ],
    note: "Saving keeps the performance: notes you did not touch keep their exact timing and loudness, and controllers, pedals and pitch bends stay as they were. Notes you add or change land on the beat. Marks a MIDI file cannot hold, such as staccato dots or lyrics, are not saved, and Omnitext says which.",
  },
  {
    id: "abc",
    shot: {
      name: "score-page",
      caption:
        "The score editor in its page view, here with a MusicXML song; ABC tunes open in the same viewer.",
    },
    formats: ["abc"],
    name: "ABC",
    headline: "See and hear ABC notation in your browser",
    summary:
      "Open ABC tunes as engraved sheet music, play them, and export them as MusicXML, MIDI, PDF or audio. Nothing to install.",
    lead: "ABC is the plain-text notation folk musicians trade tunes in. Omnitext engraves it as sheet music and plays it, and the text itself is one click away when you want to change a note.",
    can: [
      "See the tunes in the file engraved as sheet music",
      "Play it, slower if you are learning it",
      "Edit the ABC text in the text view",
      "Export the tune as MusicXML, Guitar Pro, MIDI, PDF, MP3 or WAV",
    ],
    note: "The score view shows and plays ABC; edits are made in the text.",
  },
  {
    id: "sheet-music-pdf",
    shot: {
      name: "score-page",
      caption:
        "The score editor in its page view, here with a MusicXML song; a PDF from notation software opens in the same editor.",
    },
    formats: ["score-pdf", "pdf"],
    name: "score PDFs",
    headline: "Turn a sheet music PDF back into an editable score",
    summary:
      "Open a score PDF from MuseScore, Sibelius, Finale, LilyPond or Dorico as a score you can play, edit and export, in the browser.",
    lead: "A PDF of sheet music is usually a dead end: you can print it, not play or change it. When a PDF was made by notation software, Omnitext reads the notation back out of it and opens it as a real score, without asking you which kind of PDF it is.",
    can: [
      "Open PDFs engraved by MuseScore, Sibelius, Finale, LilyPond or Dorico as scores",
      "Play them, and practise with a MIDI keyboard",
      "Edit the notes, then save a newly engraved PDF",
      "Export as MusicXML, Guitar Pro, MIDI, MP3 or WAV to keep working elsewhere",
      "Reopen a PDF exported from Omnitext exactly as the score it came from",
      "Read a photo or scan of printed music with the OCR button in the image viewer",
    ],
    note: "Reading a PDF from notation software is not guesswork, but it can miss details. A photo or scan is different: the OCR button recognises sheet music and gives a draft to correct, and its recognition model is downloaded the first time, after asking. Any other PDF opens in the PDF editor as usual.",
  },
  {
    id: "code",
    shot: {
      name: "code",
      caption:
        "A Python file open in the code editor, with highlighting and folding.",
    },
    name: "source code",
    // Every format the code editor opens natively that has no page of its own, read from the app.
    formatsByEditor: "codemirror",
    formats: [],
    headline: "Open a code file with syntax highlighting",
    summary:
      "Read and edit source code in the browser with syntax highlighting for 70+ languages. No upload, no account, works offline.",
    lead: "Omnitext opens source files in a real code editor rather than a plain text box: syntax highlighting, bracket matching, folding and search, for over seventy languages. It runs entirely in the browser, which matters when the file has credentials or customer data in it and pasting it into an online viewer is not an option.",
    can: [
      "Read and edit with highlighting, folding, bracket matching and search",
      "Open a language you did not install anything for",
      "Work on a file with secrets in it without it leaving your machine",
      "Open a log or a diff and have it highlighted too",
      "Keep working with the page offline once it has loaded",
    ],
    note: "Anything Omnitext does not have a language for still opens as plain text, so no source file fails to open.",
  },
  {
    id: "markdown",
    shot: {
      name: "markdown",
      caption:
        "A Markdown file open as rich text; the raw Markdown is one click away in the View switcher.",
    },
    formats: ["markdown", "pmd"],
    name: "Markdown",
    headline: "Write Markdown in your browser",
    summary:
      "A Markdown editor that shows formatting as you type, works offline, and saves plain .md back to your disk.",
    lead: "Omnitext edits Markdown with the formatting rendered as you type, and saves plain Markdown back, so the file stays readable by everything else you use.",
    can: [
      "Write with headings, lists, links, tables and code blocks rendered live",
      "Write maths as $…$, $$…$$ or a math block, typeset in the preview",
      "Add footnotes with [^label], numbered and linked both ways in the preview",
      "See Mermaid and Graphviz code blocks drawn as diagrams, under their code in the rich view and in place in the preview",
      "Edit the raw text when you prefer it",
      "Print or save as PDF",
      "Work entirely offline once the page has loaded",
    ],
    note: "Portable Markdown (.pmd) files open in an experimental viewer that lays them out as fixed pages; the text editor edits them as they are.",
  },
  {
    id: "html",
    formats: ["html"],
    name: "HTML",
    headline: "Open and edit an HTML page in your browser",
    summary:
      "Edit a web page as rich text or as source, and see it rendered safely, with nothing uploaded and no account.",
    lead: "An .html file opens as a formatted page you can type into. Its source is one click away in a real code editor, and a preview shows the page as a browser draws it, with its scripts switched off, so a file from somewhere you don't trust can't run anything.",
    can: [
      "Edit the page as rich text: headings, bold, lists, links",
      "Edit the source with highlighting, folding and search, byte for byte",
      "Preview the page rendered, with its scripts kept off",
      "Open bookmarks exported from a browser as folders and links, to rename, rearrange and delete",
      "Print or save as PDF",
    ],
    note: "Rich text suits simple pages: once you edit there, the HTML is rewritten to what a text editor supports, and anything else (scripts, forms, layout) is dropped. Edit in the source view to keep the page exactly as it was. Opening a page and only reading it changes nothing.",
  },
  {
    id: "latex",
    shot: {
      name: "latex",
      caption:
        "A made-up water survey in the LaTeX preview: an mhchem equation, a chemfig reaction scheme, a table and a TikZ chart, all drawn in the browser.",
    },
    formats: ["latex"],
    name: "LaTeX",
    headline: "Edit and preview LaTeX in the browser",
    summary:
      "Write LaTeX with a live preview of the typeset document, tables, TikZ drawings and chemistry included. No TeX to install, no account.",
    lead: "Omnitext edits .tex with the document rendered beside it, which covers reading and correcting a paper without installing a full TeX distribution first. The preview reads real documents, not only tidy examples: where a package is missing, it shows the rest of the page and names what it left out.",
    can: [
      "Edit the source with a live preview",
      "See the maths typeset, aligned equations and the document's own macros included",
      "See equations numbered as TeX numbers them (per chapter or section where the document asks), with \\ref and \\eqref pointing at them, in the text and inside formulas",
      "Read tables (tabular, tabularx, longtable, \\multicolumn and \\multirow, booktabs rules and \\rowcolors), figures with captions, footnotes, theorems and proofs, and the bibliography",
      "See TikZ pictures, circuits and pgfplots charts drawn",
      "See chemfig molecules and reaction schemes drawn, and mhchem formulas such as \\ce{H2SO4} typeset",
      "Read units from siunitx, coloured text and boxes, minipages side by side, and Chinese, Japanese or Korean text",
      "Read a .tex someone sent you without setting up TeX",
      "Print or save as PDF",
    ],
    note: "The preview is drawn in the browser, not by TeX, so the spacing and page breaks are not those of a PDF build. A command or package it does not know is left out and named above the preview, and the rest of the document still shows.",
  },
  {
    id: "asciidoc",
    shot: {
      name: "asciidoc",
      caption:
        "A made-up runbook in the AsciiDoc preview: table of contents, a note, a numbered list and latexmath formulas.",
    },
    formats: ["asciidoc"],
    name: "AsciiDoc",
    headline: "Edit and preview AsciiDoc in the browser",
    summary:
      "Write AsciiDoc with highlighting and a preview rendered by Asciidoctor, maths included. Offline, nothing to install, no account.",
    lead: "Omnitext edits .adoc as text with its markup highlighted, and a preview renders it the way Asciidoctor does: titles, admonitions, tables, code blocks with callouts and a table of contents.",
    can: [
      "Edit the source with highlighting for titles, attributes, blocks, tables, callouts and inline markup",
      "Read the rendered document, with the text size you like",
      "See latexmath formulas typeset, inline and in stem blocks, chemistry with \\ce{...} included",
      "See [mermaid] and [graphviz] blocks drawn as diagrams",
      "Read tables with their alignment, frames and grids, verse, checklists, keyboard, button and menu macros, and coloured or underlined text roles",
      "Play audio and video linked by web address",
      "Print or save as PDF",
    ],
    note: "The preview never reads other files: include:: lines show as a link, and pictures stored beside the document don't appear. AsciiMath, the default for stem, shows as written; set :stem: latexmath to see formulas typeset. Other diagram blocks (PlantUML and the like) show their source.",
  },
  {
    id: "mermaid",
    shot: {
      name: "mermaid",
      caption:
        "A made-up bakery's order flow, a Mermaid flowchart, drawn from its .mmd file.",
    },
    formats: ["mermaid"],
    name: "Mermaid diagram",
    headline: "Open and edit Mermaid diagrams in the browser",
    summary:
      "See .mmd and .mermaid files drawn as flowcharts, sequence diagrams and charts, and edit the text. Offline, nothing uploaded.",
    lead: "Mermaid describes a diagram in a few lines of text. Omnitext draws it when the file opens and keeps the text one click away, with no account, no online editor and nothing sent anywhere.",
    can: [
      "See the diagram drawn: flowcharts, sequence, class, state and entity diagrams, Gantt charts, pie charts, mind maps, timelines and more",
      "Edit the text and switch back to the drawing",
      "Read the diagrams inside Markdown (rich view and preview), AsciiDoc and Jupyter notebooks the same way",
      "Print or save as PDF",
    ],
    note: "The diagram follows the light or dark theme. A wide one shrinks to fit, then scrolls. Clicks and links set in the diagram are switched off, and icons that would be fetched from the web are not shown.",
  },
  {
    id: "graphviz",
    shot: {
      name: "graphviz",
      caption:
        "A made-up greenhouse's sensor wiring, a Graphviz graph with a cluster and styled nodes, drawn from its .gv file.",
    },
    formats: ["graphviz"],
    name: "Graphviz graph",
    headline: "Open Graphviz .dot and .gv graphs in the browser",
    summary:
      "See DOT graphs drawn by Graphviz itself, and edit the text, with nothing to install. Offline, nothing uploaded.",
    lead: "Build tools, compilers and databases write their dependency and call graphs as DOT. Omnitext draws them with Graphviz, compiled to run in the browser, so a .dot file opens as a picture instead of a page of arrows.",
    can: [
      "See the graph drawn with Graphviz's own layout: clusters, shapes, colours, labels and record nodes",
      "Edit the text and switch back to the drawing",
      "Read Graphviz blocks inside Markdown, AsciiDoc and Jupyter notebooks the same way",
      "Print or save as PDF",
    ],
    note: "Graphs are drawn with the dot layout unless the file asks for another (neato, fdp, circo, twopi and the rest are there). Links set in the graph are not followed, and pictures it would read from disk are left out. .dot is also the extension of old Word templates; those open as raw content.",
  },
  {
    id: "json",
    shot: {
      name: "json",
      caption:
        "A JSON file open as a tree, with each value editable on its own line.",
    },
    formats: ["json"],
    name: "JSON",
    headline: "Open and edit JSON in your browser",
    summary:
      "A JSON editor with syntax highlighting and validation that tells you where the file is broken, offline.",
    lead: "Omnitext edits JSON with highlighting and error reporting, and opens files that are too large to paste into an online formatter comfortably. Nothing is uploaded, which matters when the JSON has keys or customer data in it.",
    can: [
      "Edit with highlighting, folding and bracket matching",
      "See exactly where a malformed file breaks",
      "Work on files containing secrets without pasting them into a website",
    ],
  },
  {
    id: "3d-models",
    viewOnly: true,
    shot: {
      name: "model3d",
      caption:
        "An STL lighthouse in the 3D viewer, keeping the colours stored in its faces.",
    },
    formats: ["model3d"],
    name: "3D model",
    headline: "View an STL, OBJ or glTF model in your browser",
    summary:
      "Open STL, OBJ, PLY, glTF and GLB 3D models in the browser and turn them around. No install, no upload.",
    lead: "Checking a model before you print it, or seeing what a download actually contains, should not mean installing a 3D package. Omnitext opens the common model formats in the browser, centres the model and lets you turn it over in your hands.",
    can: [
      "Rotate the model freely, zoom and pan",
      "See it centred, lit and standing on a grid from the moment it opens",
      "Keep the colours stored in STL faces and PLY vertices",
      "Check the triangle count before sending a model to a slicer",
    ],
    note: "Models open for viewing only. A .gltf that points to separate .bin or texture files may not load in full: the single-file .glb is the safer choice.",
  },
  {
    id: "camera-raw",
    viewOnly: true,
    shot: {
      name: "raw",
      caption:
        "A Canon CR2 photo: the preview stored in the file, with the camera, lens and exposure beside it.",
    },
    formats: ["raw"],
    name: "camera RAW photo",
    headline: "Look inside a camera RAW file without an editor",
    summary:
      "See the preview and shooting settings of a camera RAW file (CR2, NEF, ARW, DNG and more) in the browser, without uploading it.",
    lead: "A RAW file normally needs the camera maker's software or a photo editor before you can tell which shot it is. Omnitext shows the preview the camera stored inside the file, with the settings the picture was taken with.",
    can: [
      "See the preview image the camera embedded in the file",
      "Read the camera, lens, ISO, aperture, shutter speed and focal length",
      "Check the date taken and the image dimensions",
      "Sort through a card's worth of RAW files without copying them anywhere",
    ],
    note: "This is a quick look, not a RAW developer: Omnitext shows the embedded preview, which is often small, and does not process the sensor data. Not every camera's files carry a preview it can find; when there is none it says so and still shows the settings.",
  },
  {
    id: "calendar-contacts",
    shot: {
      name: "calendar",
      caption:
        "An .ics file open in Omnitext: the events on the left, the chosen one ready to edit.",
    },
    formats: ["ics", "vcf"],
    name: "calendar and contact",
    headline: "Open and edit .ics calendars and .vcf contacts",
    summary:
      "Read and edit calendar files (.ics) and contact cards (.vcf) in the browser, without importing them into anything first.",
    lead: "An .ics attachment or a .vcf card usually goes straight into your calendar or address book the moment you open it. Omnitext shows you what is inside first, so you can correct it, or decide whether you want it there at all.",
    can: [
      "Edit a contact's name, photo, phones, emails, addresses, birthday and notes",
      "Edit an event's title, dates, time zone, place, repeats, reminders and notes",
      "Tick off tasks and change their due date",
      "Add, delete and search among many contacts or events in one file",
      "Send one event to Google Calendar, Outlook or the phone's calendar, or one contact to the phone's contacts",
      "Save back in place: what you did not change stays exactly as it was",
    ],
    note: "A repeating event is edited as a whole series. Changing an invitation only changes the file: nobody is told.",
  },
  {
    id: "fonts",
    viewOnly: true,
    shot: {
      name: "font",
      caption:
        "Playfair Display open in Omnitext: sample text at five sizes, then the glyphs.",
    },
    formats: ["font"],
    name: "font",
    headline: "Preview a font file before you install it",
    summary:
      "Open TTF, OTF, WOFF and WOFF2 fonts in the browser: sample text at several sizes, every glyph, and the licence inside the file.",
    lead: "Installing a font just to see what it looks like clutters your system. Omnitext shows it in the browser instead, along with what the file says about who made it and how it may be used.",
    can: [
      "See sample text at five sizes, from headline to small print",
      "Browse the glyphs in the font, with each one's name",
      "Read the family, style, version, designer and copyright",
      "Read the licence the font carries before you use it in a project",
    ],
    note: "Font collections (.ttc, and WOFF2 files holding several fonts) do not open yet.",
  },
  {
    id: "kindle-ebooks",
    viewOnly: true,
    shot: {
      name: "ebook",
      caption:
        "A FictionBook e-book open in the reader, a page at a time.",
    },
    formats: ["ebook"],
    name: "Kindle and FictionBook e-book",
    headline: "Read a MOBI, AZW3 or FB2 e-book in your browser",
    summary:
      "Read Kindle (.mobi, .azw, .azw3) and FictionBook (.fb2) e-books in the browser, page by page, without a reader app.",
    lead: "Not every e-book comes as an EPUB. Omnitext reads the Kindle and FictionBook formats too, laid out as pages rather than dumped as text.",
    can: [
      "Read page by page, with buttons, the arrow keys or a swipe",
      "Jump to a chapter from the contents, and see how far through the book you are",
      "See the book's title, read from the file itself",
    ],
    note: "Only DRM-free files open: books bought from the Kindle store are locked to Amazon's apps.",
  },
  {
    id: "keepass",
    shot: {
      name: "keepass",
      caption:
        "A KeePass password file, unlocked: the list of entries, and one entry open with its password hidden.",
    },
    formats: ["kdbx"],
    name: "KeePass password file",
    headline: "Open and edit a KeePass file in your browser",
    summary:
      "Unlock a .kdbx password file with its password or key file, find and edit entries, and save it back. Nothing leaves your device.",
    lead: "A KeePass file keeps your passwords encrypted in one file that you can carry between apps and devices. Omnitext unlocks it in the browser, lets you find and change entries, and writes the file back in the same format, so KeePass and the apps that read it keep working with it.",
    can: [
      "Unlock with a password, a key file, or both",
      "Search entries, browse groups, copy a user name or a password (the clipboard is cleared after a while)",
      "Add, edit, move and delete entries and groups, with tags, expiry dates, custom fields and attached files",
      "Generate strong passwords and show one-time codes (TOTP)",
      "Restore an earlier version of an entry from its history",
      "Merge the changes made in another copy of the file, as KeePass does",
      "Create a new password file",
    ],
    note: "This is new and has not had an outside security review yet: keep another KeePass app too, and try it on a copy first. The file locks itself after five minutes. Nothing readable is kept in Omnitext's recovery or history, and before each save Omnitext checks the file on disk, merges what changed there and keeps an encrypted backup. KDBX 3.1 files stay KDBX 3.1 unless you choose to upgrade them to KDBX 4.",
  },
  {
    id: "wallet-passes",
    viewOnly: true,
    shot: {
      name: "wallet",
      caption:
        "A ferry boarding pass from a .pkpass file, its QR code redrawn so it can be scanned from the screen.",
    },
    formats: ["pkpass", "bcbp", "healthcard"],
    name: "wallet passes",
    headline: "Open a .pkpass ticket or boarding pass without an iPhone",
    summary:
      "See Apple Wallet passes, boarding passes and SMART Health Cards in the browser, with their barcodes, on any device.",
    lead: "A .pkpass ticket arrives by email and only an iPhone knows what to do with it. Omnitext draws the pass the way Wallet would, barcode included, on whatever device you have.",
    can: [
      "See the pass as Wallet shows it: logo, colours, the front fields and the details on the back",
      "Scan the barcode straight from the screen: QR, PDF417, Aztec and Code 128 are redrawn",
      "Open a .pkpasses bundle with every pass in it",
      "Read a boarding pass barcode file, one card per flight",
      "Read a SMART Health Card and check its signature against the issuer",
    ],
    note: "Checking a health card's signature is the one time Omnitext goes online: it fetches the issuer's public key, and only when you press the button.",
  },
  {
    id: "tiff",
    viewOnly: true,
    shot: {
      name: "tiff",
      caption:
        "A scanned three-page TIFF log, every page shown one under the other.",
    },
    formats: ["tiff"],
    name: "TIFF image",
    headline: "Open a TIFF, every page of it, in the browser",
    summary:
      "View TIFF images in the browser, including multi-page scans and faxes, without installing an image viewer.",
    lead: "Browsers do not show TIFF on their own, and scanners and fax services still produce it, often with several pages in one file. Omnitext decodes every page and shows them one under the other.",
    can: [
      "See every page of a multi-page TIFF",
      "Check each page's size in pixels",
      "See transparent areas on a checkerboard",
    ],
  },
  {
    id: "illustrator",
    viewOnly: true,
    shot: {
      name: "illustrator",
      caption:
        "An Illustrator file with two artboards, a logo and a business card.",
    },
    formats: ["ai"],
    name: "Illustrator",
    headline: "Open an Illustrator .ai file without Illustrator",
    summary:
      "See what an Adobe Illustrator .ai file contains, every artboard, in the browser and without an Adobe licence.",
    lead: "A designer sends an .ai file and you only need to see it. Omnitext shows its artboards in the browser, so there is no subscription to buy just to look.",
    can: [
      "See every artboard in the file",
      "Check a logo or a layout before asking for another format",
    ],
    note: "Omnitext reads the PDF copy Illustrator saves inside the file when “Create PDF Compatible File” is on, which is the default. A file saved without it, or from a version older than CS, shows a message asking for it to be saved that way.",
  },
  {
    id: "torrent",
    viewOnly: true,
    shot: {
      name: "torrent",
      caption:
        "A .torrent file's contents: the info hash, the trackers and the files it would download.",
    },
    formats: ["torrent"],
    name: "torrent",
    headline: "See what is inside a .torrent file before you download",
    summary:
      "Open a .torrent file in the browser and list its files, sizes, trackers and info hash, without starting a download.",
    lead: "A .torrent file is a small description of a download. Omnitext reads that description and shows you what you would get, without downloading any of it.",
    can: [
      "List every file and its size, in folders",
      "See the total size, the piece size and the creation details",
      "Read the tracker list and whether the torrent is private",
      "Get the info hash, worked out on your device",
    ],
  },
];
