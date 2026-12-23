// Round-trip cases: a small file, how to tell the editor is ready, one edit, and how to read
// the saved file back. `keeps` is content the edit must not touch.

import { makePdf } from "./make-pdf.mjs";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const PKG_RELS = `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
const DOCX_TYPES = `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;

const ODT_MANIFEST = `<?xml version="1.0"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>`;
const ODT_NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.2"';

const xmlText = (xml) => xml.replace(/<[^>]+>/g, " ");

/** Click into the last paragraph of a rich document and type at its end. */
async function typeAtEnd(page, blocks, text) {
  const last = page.locator(blocks).last();
  await last.scrollIntoViewIfNeeded();
  await last.click();
  await page.keyboard.press("End");
  await page.keyboard.type(` ${text}`);
}

export const cases = [
  {
    name: "txt",
    file: "notes.txt",
    keeps: ["First line", "Third line"],
    make: () => "First line\r\nSecond line\r\nThird line\r\n",
    ready: (page) => page.waitForSelector(".cm-content"),
    async edit(page, mark) {
      await page.click(".cm-content");
      await page.keyboard.press("Control+End");
      await page.keyboard.type(mark);
    },
    read: (bytes) => new TextDecoder().decode(bytes),
    shown: (page) => page.locator(".cm-content").innerText(),
  },
  {
    name: "md",
    file: "readme.md",
    keeps: ["Title", "kept paragraph"],
    make: () => "# Title\n\nA kept paragraph with **bold**.\n\nLast paragraph.\n",
    // The code view shows first; the Markdown editor replaces it once loaded.
    ready: (page) => page.waitForSelector(".ProseMirror:visible"),
    edit: (page, mark) => typeAtEnd(page, ".ProseMirror:visible > p", mark),
    read: (bytes) => new TextDecoder().decode(bytes),
    shown: (page) => page.locator(".ProseMirror:visible").innerText(),
  },
  {
    name: "docx",
    file: "letter.docx",
    keeps: ["Opening paragraph", "Closing paragraph"],
    make: ({ zipSync, strToU8 }) =>
      zipSync({
        "[Content_Types].xml": strToU8(DOCX_TYPES),
        "_rels/.rels": strToU8(PKG_RELS),
        "word/document.xml": strToU8(
          `<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:r><w:t>Opening paragraph</w:t></w:r></w:p><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Bold middle</w:t></w:r></w:p><w:p><w:r><w:t>Closing paragraph</w:t></w:r></w:p></w:body></w:document>`,
        ),
      }),
    ready: (page) => page.waitForSelector(".docxedit-pagecard"),
    edit: (page, mark) => typeAtEnd(page, ".docxedit-doc > p", mark),
    read: (bytes, { unzipSync, strFromU8 }) => xmlText(strFromU8(unzipSync(bytes)["word/document.xml"])),
    shown: (page) => page.locator(".docxedit-doc").innerText(),
  },
  {
    name: "odt",
    file: "memo.odt",
    keeps: ["Opening paragraph", "Closing paragraph"],
    make: ({ zipSync, strToU8 }) =>
      zipSync({
        mimetype: [strToU8("application/vnd.oasis.opendocument.text"), { level: 0 }],
        "META-INF/manifest.xml": strToU8(ODT_MANIFEST),
        "content.xml": strToU8(
          `<?xml version="1.0"?><office:document-content ${ODT_NS}><office:body><office:text><text:p>Opening paragraph</text:p><text:p>Middle</text:p><text:p>Closing paragraph</text:p></office:text></office:body></office:document-content>`,
        ),
      }),
    ready: (page) => page.waitForSelector(".docxedit-pagecard"),
    edit: (page, mark) => typeAtEnd(page, ".docxedit-doc > p", mark),
    read: (bytes, { unzipSync, strFromU8 }) => xmlText(strFromU8(unzipSync(bytes)["content.xml"])),
    shown: (page) => page.locator(".docxedit-doc").innerText(),
  },
];

const XLSX_TYPES = `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`;
const SS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const inline = (ref, text) => `<c r="${ref}" t="inlineStr"><is><t>${text}</t></is></c>`;

/** A one-sheet workbook: a header row, two rows of data and a sum. */
export const makeXlsx = ({ zipSync, strToU8 }) =>
  zipSync({
    "[Content_Types].xml": strToU8(XLSX_TYPES),
    "_rels/.rels": strToU8(PKG_RELS.replace("word/document.xml", "xl/workbook.xml")),
    "xl/workbook.xml": strToU8(`<?xml version="1.0"?><workbook ${SS}><sheets><sheet name="Budget" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(
      `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    ),
    "xl/worksheets/sheet1.xml": strToU8(
      `<?xml version="1.0"?><worksheet ${SS}><sheetData><row r="1">${inline("A1", "Item")}${inline("B1", "Cost")}</row><row r="2">${inline("A2", "Paper")}<c r="B2"><v>12</v></c></row><row r="3">${inline("A3", "Ink")}<c r="B3"><v>30</v></c></row><row r="4">${inline("A4", "Total")}<c r="B4"><f>SUM(B2:B3)</f><v>42</v></c></row></sheetData></worksheet>`,
    ),
  });

const ODS_NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:of="urn:oasis:names:tc:opendocument:xmlns:of:1.2" office:version="1.2"';
const odsText = (t) => `<table:table-cell office:value-type="string"><text:p>${t}</text:p></table:table-cell>`;
const odsNum = (n) => `<table:table-cell office:value-type="float" office:value="${n}"><text:p>${n}</text:p></table:table-cell>`;

/** The same workbook as makeXlsx, as OpenDocument. */
const makeOds = ({ zipSync, strToU8 }) =>
  zipSync({
    mimetype: [strToU8("application/vnd.oasis.opendocument.spreadsheet"), { level: 0 }],
    "META-INF/manifest.xml": strToU8(ODT_MANIFEST.replace("opendocument.text", "opendocument.spreadsheet")),
    "content.xml": strToU8(
      `<?xml version="1.0"?><office:document-content ${ODS_NS}><office:body><office:spreadsheet><table:table table:name="Budget">` +
        `<table:table-row>${odsText("Item")}${odsText("Cost")}</table:table-row>` +
        `<table:table-row>${odsText("Paper")}${odsNum(12)}</table:table-row>` +
        `<table:table-row>${odsText("Ink")}${odsNum(30)}</table:table-row>` +
        `<table:table-row>${odsText("Total")}<table:table-cell table:formula="of:=SUM([.B2:.B3])" office:value-type="float" office:value="42"><text:p>42</text:p></table:table-cell></table:table-row>` +
        `</table:table></office:spreadsheet></office:body></office:document-content>`,
    ),
  });

/** Type into a cell by its address, then leave it. */
async function setCell(page, ref, text) {
  await page.click(`.sheetedit-table input[aria-label="${ref}"]`);
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

const sheetCase = (name, file, make, parts) => ({
  name,
  file,
  keeps: ["Paper", "Total"],
  make,
  ready: (page) => page.waitForSelector('.sheetedit-table input[aria-label="A1"]'),
  async edit(page, mark) {
    await setCell(page, "A5", mark);
    await setCell(page, "B2", "20"); // the total becomes 50
  },
  read: (bytes, { unzipSync, strFromU8 }) => {
    const files = unzipSync(bytes);
    return Object.keys(files).filter((f) => parts.test(f)).map((f) => xmlText(strFromU8(files[f]))).join(" ");
  },
  check: (content) => (/\b50\b/.test(content) ? null : "the saved total was not recalculated to 50"),
  shown: (page) => page.$$eval(".sheetedit-table input[aria-label]", (cells) => cells.map((c) => c.value).join(" ")),
});

cases.push(
  sheetCase("xlsx", "budget.xlsx", makeXlsx, /^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/),
  sheetCase("ods", "budget.ods", makeOds, /^content\.xml$/),
);

cases.push({
  ...sheetCase("csv", "budget.csv", () => "Item;Cost\r\nPaper;12\r\nInk;30\r\nTotal;42\r\n", /$^/),
  read: (bytes) => new TextDecoder().decode(bytes),
  check: (content) => (content.includes(";20\r\n") ? null : "the saved file lost its separator, line endings or the edit"),
});

/** The text of every page, read by pdf.js as a viewer would. */
async function pdfText(bytes) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const fonts = new URL("../../node_modules/pdfjs-dist/standard_fonts/", import.meta.url).pathname;
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, standardFontDataUrl: fonts });
  const doc = await task.promise;
  let out = "";
  for (let i = 1; i <= doc.numPages; i++) out += (await (await doc.getPage(i)).getTextContent()).items.map((it) => it.str).join(" ") + "\n";
  await task.destroy();
  return out;
}

cases.push({
  name: "pdf",
  file: "flyer.pdf",
  keeps: ["Opening paragraph"],
  make: () => makePdf(["Opening paragraph", "Closing paragraph"]),
  ready: (page) => page.waitForSelector('button[aria-label="Edit this PDF"], button[aria-label="Stop editing and go back to reading"]'),
  // Left open unless `finish`: Save and switching must commit a text box still being typed in.
  async edit(page, mark, { finish = false } = {}) {
    const editing = page.locator('button[aria-label="Stop editing and go back to reading"]');
    if (!(await editing.count())) await page.click('button[aria-label="Edit this PDF"]');
    // The page canvas: click the second line (baseline 692 pt up a 792 pt page, 72 pt in).
    const canvas = page.locator("canvas").first();
    await canvas.waitFor();
    const box = (await canvas.boundingBox());
    await page.mouse.click(box.x + (150 / 612) * box.width, box.y + ((792 - 698) / 792) * box.height);
    // A block still selected from an earlier edit opens its text box on that click.
    const area = page.locator("textarea.ot-pc-edit");
    const button = page.locator('button[aria-label="Edit text"]');
    await area.or(button).first().waitFor();
    if (!(await area.isVisible())) await button.click();
    await area.focus();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(` ${mark}`);
    if (finish) await page.click('.ot-pc-edit-bar button[aria-label="Done"]');
  },
  read: (bytes) => pdfText(bytes),
  // Drawn on a canvas: ask Find for each string instead of reading the page.
  async shown(page, needles) {
    const found = [];
    const input = page.locator('input[placeholder="Find"]');
    if (!(await input.isVisible())) await page.click('button[aria-label="Find"]');
    for (const n of needles) {
      await input.fill(n);
      await input.press("Enter");
      await page.waitForTimeout(400);
      const count = await input.evaluate((el) => el.parentElement?.querySelector("span")?.textContent ?? "");
      if (/^\d+ \/ \d+$/.test(count.trim())) found.push(n);
    }
    await input.blur(); // the editor ignores its shortcuts while a field has the keys
    return found.join(" ");
  },
});

const LOCKED = new URL("../../src/formats/locked/__fixtures__/", import.meta.url).pathname;

/** The deck LibreOffice saved locked for the unit tests, unlocked (its password is in locked.test.ts). */
async function libreOfficeDeck() {
  const { readFileSync } = await import("node:fs");
  const { lockedFile } = await import("../../src/formats/locked/index.ts");
  return (await lockedFile(readFileSync(`${LOCKED}pres.pptx`)).unlock("open sesame")).bytes;
}

/** Ask the deck's Find and replace how many times `text` occurs. */
async function deckCount(page, text) {
  await page.click('button[aria-label="Find and replace"]');
  const card = page.locator(".ot-pcd-card").last();
  await card.locator("input[type=text], input:not([type])").first().fill(text);
  await card.locator("button.primary").click();
  const note = page.locator(".ot-pcd-card .ot-pcd-note").last();
  await note.waitFor();
  const n = Number((await note.innerText()).match(/\d+/)?.[0] ?? 0);
  await page.locator(".ot-pcd-card button.primary").last().click();
  return n;
}

cases.push({
  name: "pptx",
  file: "deck.pptx",
  keeps: ["Secret slide text"],
  make: libreOfficeDeck,
  // The slide counter fills in once the deck is open; the loading cover, shown after 250 ms, can still lie over the slide.
  async ready(page) {
    await page.waitForFunction(() => /\d+\D+\d+/.test(document.querySelector(".ot-px-count")?.textContent ?? ""));
    await page.waitForTimeout(300);
    await page.waitForFunction(() => !document.querySelector(".ot-px .ot-loading"));
  },
  async edit(page, mark, { finish = false } = {}) {
    // The empty title placeholder, drawn on the slide's canvas: double-click it and type.
    const slide = await page.locator(".ot-px-slide").first().boundingBox();
    await page.mouse.dblclick(slide.x + slide.width * 0.5, slide.y + slide.height * 0.12);
    // The keys go to a hidden field, focused once the text is open for editing.
    await page.waitForFunction(() => document.activeElement?.classList.contains("ot-px-input"));
    await page.keyboard.type(mark);
    if (finish) await page.keyboard.press("Escape");
  },
  read: (bytes, { unzipSync, strFromU8 }) => {
    const files = unzipSync(bytes);
    return Object.keys(files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).map((f) => xmlText(strFromU8(files[f]))).join(" ");
  },
  async shown(page, needles) {
    const found = [];
    for (const n of needles) if ((await deckCount(page, n)) > 0) found.push(n);
    return found.join(" ");
  },
});

// The Markdown editor regenerates its text with LF: a CRLF file must still save as CRLF.
const md = cases.find((c) => c.name === "md");
cases.push({
  ...md,
  name: "md-crlf",
  file: "windows.md",
  make: () => "# Title\r\n\r\nA kept paragraph with **bold**.\r\n\r\nLast paragraph.\r\n",
  check: (content) => (/[^\r]\n/.test(content) ? "a line ending lost its CR" : null),
});

/** Everything readable on the page, the values of text fields included. */
const pageText = (page) => page.evaluate(() => document.body.innerText + " " + [...document.querySelectorAll("textarea, input")].map((e) => e.value).join(" "));

cases.push(
  {
    name: "html",
    file: "page.html",
    keeps: ["Hello", "Closing paragraph"],
    make: () => "<!DOCTYPE html>\n<html>\n<head><title>Page title</title></head>\n<body>\n<p>Hello <b>there</b>.</p>\n<p>Closing paragraph.</p>\n</body>\n</html>\n",
    ready: (page) => page.waitForSelector(".ql-editor:visible"),
    edit: (page, mark) => typeAtEnd(page, ".ql-editor:visible > p", mark),
    read: (bytes) => new TextDecoder().decode(bytes),
    check: (content) => (content.includes("<title>Page title</title>") ? null : "the page lost its <title>"),
    shown: (page) => page.locator(".ql-editor:visible").innerText(),
  },
  {
    name: "srt",
    file: "subs.srt",
    keeps: ["Hello there.", "Second line."],
    make: () => "1\n00:00:01,000 --> 00:00:02,500\nHello there.\n\n2\n00:00:03,000 --> 00:00:04,000\nSecond line.\n",
    ready: (page) => page.waitForSelector("textarea:visible"),
    async edit(page, mark) {
      const cue = page.locator("textarea:visible").first();
      await cue.click();
      await page.keyboard.press("ControlOrMeta+End");
      await page.keyboard.type(` ${mark}`);
    },
    read: (bytes) => new TextDecoder().decode(bytes),
    check: (content) => (content.includes("00:00:03,000 --> 00:00:04,000") ? null : "a cue lost its timing"),
    shown: pageText,
  },
);

cases.push({
  name: "json",
  file: "data.json",
  keeps: ["list"],
  make: () => '{\n    "name": "e2e",\n    "list": [1, 2, 3],\n    "flag": true\n}\n',
  ready: (page) => page.waitForSelector(".ot-tree input"),
  async edit(page, mark) {
    const name = page.locator(".ot-tree .ot-leaf").first(); // the value of "name"
    await name.click();
    await page.keyboard.press("End");
    await page.keyboard.type(mark);
    await page.keyboard.press("Tab"); // leave the field
  },
  read: (bytes) => new TextDecoder().decode(bytes),
  check: (content) => {
    const data = JSON.parse(content);
    if (JSON.stringify(data.list) !== "[1,2,3]" || data.flag !== true) return `the other values changed: ${JSON.stringify(data)}`;
    return content.startsWith('{\n    "name"') && content.endsWith("\n") ? null : "the file lost its 4-space indent or final newline";
  },
  shown: pageText,
});

cases.push({
  name: "vcf",
  file: "contact.vcf",
  keeps: ["Ann Example", "ann@example.com"],
  make: () => "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Ann Example\r\nN:Example;Ann;;;\r\nEMAIL:ann@example.com\r\nNOTE:Met at the fair\r\nEND:VCARD\r\n",
  ready: (page) => page.waitForSelector("textarea:visible"),
  async edit(page, mark) {
    await page.locator("textarea:visible").first().click(); // the note
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(` ${mark}`);
    await page.keyboard.press("Tab");
  },
  read: (bytes) => new TextDecoder().decode(bytes),
  check: (content) => (/[^\r]\n/.test(content) ? "a line lost the CRLF vCard requires" : content.includes("N:Example;Ann;;;") ? null : "the structured name changed"),
  shown: pageText,
});

cases.push({
  ...cases.find((c) => c.name === "vcf"),
  name: "ics",
  file: "meeting.ics",
  keeps: ["Meeting"],
  make: () =>
    "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//e2e//EN\r\nBEGIN:VEVENT\r\nUID:1@e2e\r\nDTSTAMP:20261219T090000Z\r\nDTSTART:20261220T090000Z\r\nDTEND:20261220T100000Z\r\nSUMMARY:Meeting\r\nDESCRIPTION:Bring the notes\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n",
  check: (content) => (/[^\r]\n/.test(content) ? "a line lost the CRLF iCalendar requires" : content.includes("DTSTART:20261220T090000Z") ? null : "the start time changed"),
});

cases.push({
  ...sheetCase("tsv", "budget.tsv", () => "Item\tCost\nPaper\t12\nInk\t30\nTotal\t42\n", /$^/),
  read: (bytes) => new TextDecoder().decode(bytes),
  check: (content) => (content.includes("Paper\t20\n") ? null : "the saved file lost its tabs, line endings or the edit"),
});

cases.push({
  ...cases.find((c) => c.name === "json"),
  name: "yaml",
  file: "config.yaml",
  keeps: ["list"],
  make: () => "# Settings\nname: e2e   # the label\nlist:\n  - 1\n  - 2\n  - 3\nflag: true\n",
  check: (content) =>
    content.includes("# Settings\n") && content.includes("   # the label\nlist:\n  - 1\n  - 2\n  - 3\nflag: true\n") ? null : "the comments or untouched lines changed",
});

// Windows line endings through the structured editors, which rebuild the text from a model.
const crlf = (name) => {
  const base = cases.find((c) => c.name === name);
  return {
    ...base,
    name: `${name}-crlf`,
    file: base.file.replace(/(\.\w+)$/, "-crlf$1"),
    make: async (zip) => String(await base.make(zip)).replace(/\r?\n/g, "\r\n"),
    check: (content) => (/(^|[^\r])\n/.test(content) ? "a line lost its CRLF ending" : null),
  };
};
cases.push(crlf("json"), crlf("yaml"), crlf("csv"));

cases.push({
  ...cases.find((c) => c.name === "json"),
  name: "json5",
  file: "settings.json5",
  keeps: ["list"],
  make: () => "// Settings\n{\n  name: 'e2e', // the label\n  list: [1, 2, 3],\n  flag: true,\n}\n",
  check: (content) =>
    content.startsWith("// Settings\n{\n  name: '") && content.includes("', // the label\n  list: [1, 2, 3],\n  flag: true,\n}\n") ? null : "the comments, quotes or untouched lines changed",
});
