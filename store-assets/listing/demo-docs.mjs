// The invented documents shown in the store screenshots, built in one language from its strings.
import { zipSync, strToU8 } from "fflate";

const x = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pack = (files) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(HEAD + v)])));
const rels = (list) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join("")}</Relationships>`;
const types = (list) => `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${list.map(([p, t]) => `<Override PartName="${p}" ContentType="application/vnd.openxmlformats-officedocument.${t}+xml"/>`).join("")}</Types>`;

const ROWS = [[12000, 11400], [8500, 9200], [6400, 5900], [4200, 3800], [1500, 1350], [3600, 3600]];
const TOTAL = [0, 1].map((i) => ROWS.reduce((n, r) => n + r[i], 0));
export const names = (s) => ({ md: `${s.todo}.md`, docx: `${s.report}.docx`, xlsx: `${s.budget}.xlsx`, pdf: `${s.event}.pdf`, pptx: `${s.programme}.pptx` });

export function markdown(s) {
  const done = s.done.map((t) => `- [x] ${t}`);
  const next = s.next.map((t) => `- [ ] ${t}`);
  const rows = s.acts.map((a, i) => `| ${["18:00", "19:30", "22:00"][i]} | ${a} |`);
  return `# ${s.event}\n\n**${s.when}**, ${s.where}\n\n## ${s.todo}\n\n${[...done, ...next].join("\n")}\n\n## ${s.programme}\n\n| ${s.time} | ${s.programme} |\n| --- | --- |\n${rows.join("\n")}\n\n> ${s.tag}\n`;
}

export function docx(s, rtl) {
  const n = (v) => v.toLocaleString(s.tag_bcp);
  const r = (t, o = "") => `<w:r><w:rPr>${o}${rtl ? "<w:rtl/>" : ""}</w:rPr><w:t xml:space="preserve">${x(t)}</w:t></w:r>`;
  const p = (t, pr = "", o = "") => `<w:p><w:pPr>${pr}${rtl ? "<w:bidi/>" : ""}</w:pPr>${r(t, o)}</w:p>`;
  const h = (t) => p(t, '<w:pStyle w:val="Heading1"/>');
  const cell = (t, head) => `<w:tc><w:tcPr><w:tcW w:w="2330" w:type="dxa"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="4F46E5"/>' : ""}</w:tcPr>${p(t, "", head ? '<w:b/><w:color w:val="FFFFFF"/>' : "")}</w:tc>`;
  const row = (c, head) => `<w:tr>${c.map((t) => cell(t, head)).join("")}</w:tr>`;
  const b = ["top", "left", "bottom", "right", "insideH", "insideV"].map((k) => `<w:${k} w:val="single" w:sz="4" w:space="0" w:color="C7C9D9"/>`).join("");
  const body = [
    p(s.event, '<w:pStyle w:val="Title"/>'), p(s.report, "", '<w:color w:val="6B7280"/><w:sz w:val="24"/>'),
    h(s.summary), p(s.para),
    h(s.milestones), ...s.done.map((t) => p(t, '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>')),
    h(s.budget),
    `<w:tbl><w:tblPr>${rtl ? "<w:bidiVisual/>" : ""}<w:tblW w:w="6990" w:type="dxa"/><w:tblBorders>${b}</w:tblBorders><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="2330"/><w:gridCol w:w="2330"/><w:gridCol w:w="2330"/></w:tblGrid>${row([s.category, s.planned, s.spent], true)}${s.items.slice(0, 4).map((t, i) => row([t, n(ROWS[i][0]), n(ROWS[i][1])])).join("")}</w:tbl>`,
    h(s.nextSteps), ...s.next.map((t) => p(t, '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>')),
  ].join("");
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const font = '<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>';
  const style = (id, name, sz, color, before) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="${before}" w:after="120"/></w:pPr><w:rPr><w:b/><w:bCs/><w:color w:val="${color}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr></w:style>`;
  return pack({
    "[Content_Types].xml": types([["/word/document.xml", "wordprocessingml.document.main"], ["/word/styles.xml", "wordprocessingml.styles"], ["/word/numbering.xml", "wordprocessingml.numbering"]]),
    "_rels/.rels": rels([["rId1", "officeDocument", "word/document.xml"]]),
    "word/_rels/document.xml.rels": rels([["rId1", "styles", "styles.xml"], ["rId2", "numbering", "numbering.xml"]]),
    "word/document.xml": `<w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="8391" w:h="11906"/><w:pgMar w:top="700" w:right="700" w:bottom="700" w:left="700" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    "word/styles.xml": `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr>${font}<w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${style("Title", "Title", 48, "4F46E5", 0)}${style("Heading1", "heading 1", 32, "1F2937", 240)}</w:styles>`,
    "word/numbering.xml": `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:pPr><w:ind w:left="500" w:hanging="300"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
  });
}

export function xlsx(s, rtl) {
  const S = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  const t = (ref, v, st) => `<c r="${ref}" s="${st}" t="inlineStr"><is><t>${x(v)}</t></is></c>`;
  const n = (ref, v, st) => `<c r="${ref}" s="${st}"><v>${v}</v></c>`;
  const rows = [`<row r="1" ht="26" customHeight="1">${t("A1", s.event, 1)}</row>`, `<row r="2">${t("A2", s.category, 2)}${t("B2", s.planned, 2)}${t("C2", s.spent, 2)}</row>`,
    ...s.items.map((it, i) => `<row r="${i + 3}">${t(`A${i + 3}`, it, 3 + (i % 2) * 2)}${n(`B${i + 3}`, ROWS[i][0], 4 + (i % 2) * 2)}${n(`C${i + 3}`, ROWS[i][1], 4 + (i % 2) * 2)}</row>`),
    `<row r="9">${t("A9", s.total, 7)}<c r="B9" s="8"><f>SUM(B3:B8)</f><v>${TOTAL[0]}</v></c><c r="C9" s="8"><f>SUM(C3:C8)</f><v>${TOTAL[1]}</v></c></row>`];
  const sheet = s.budget.replace(/[\\/*?:[\]']/g, " ").slice(0, 31);
  const cat = `<c:cat><c:strRef><c:f>'${x(sheet)}'!$A$3:$A$8</c:f><c:strCache><c:ptCount val="6"/>${s.items.map((v, i) => `<c:pt idx="${i}"><c:v>${x(v)}</c:v></c:pt>`).join("")}</c:strCache></c:strRef></c:cat>`;
  const ser = (i, col, name, color) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:strRef><c:f>'${x(sheet)}'!$${col}$2</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>${x(name)}</c:v></c:pt></c:strCache></c:strRef></c:tx><c:spPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></c:spPr><c:invertIfNegative val="0"/>${cat}<c:val><c:numRef><c:f>'${x(sheet)}'!$${col}$3:$${col}$8</c:f><c:numCache><c:formatCode>#,##0</c:formatCode><c:ptCount val="6"/>${ROWS.map((r, k) => `<c:pt idx="${k}"><c:v>${r[i]}</c:v></c:pt>`).join("")}</c:numCache></c:numRef></c:val></c:ser>`;
  const font = (o, color, sz = 12) => `<font>${o}<sz val="${sz}"/><color rgb="FF${color}"/><name val="Arial"/></font>`;
  const fill = (c) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/></patternFill></fill>`;
  const xf = (f, fi, num, al = "") => `<xf numFmtId="${num}" fontId="${f}" fillId="${fi}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1"${al ? ` applyAlignment="1"><alignment ${al}/></xf>` : "/>"}`;
  return pack({
    "[Content_Types].xml": types([["/xl/workbook.xml", "spreadsheetml.sheet.main"], ["/xl/worksheets/sheet1.xml", "spreadsheetml.worksheet"], ["/xl/styles.xml", "spreadsheetml.styles"], ["/xl/drawings/drawing1.xml", "drawing"], ["/xl/charts/chart1.xml", "drawingml.chart"]]),
    "_rels/.rels": rels([["rId1", "officeDocument", "xl/workbook.xml"]]),
    "xl/workbook.xml": `<workbook ${S} xmlns:r="${REL}"><sheets><sheet name="${x(sheet)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": rels([["rId1", "worksheet", "worksheets/sheet1.xml"], ["rId2", "styles", "styles.xml"]]),
    "xl/worksheets/sheet1.xml": `<worksheet ${S} xmlns:r="${REL}"><sheetViews><sheetView workbookViewId="0"${rtl ? ' rightToLeft="1"' : ""}><selection activeCell="C9" sqref="C9"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="20" customHeight="1"/><cols><col min="1" max="1" width="17" customWidth="1"/><col min="2" max="3" width="10.5" customWidth="1"/></cols><sheetData>${rows.join("")}</sheetData><drawing r:id="rId1"/></worksheet>`,
    "xl/worksheets/_rels/sheet1.xml.rels": rels([["rId1", "drawing", "../drawings/drawing1.xml"]]),
    "xl/drawings/_rels/drawing1.xml.rels": rels([["rId1", "chart", "../charts/chart1.xml"]]),
    "xl/drawings/drawing1.xml": `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><xdr:twoCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>60000</xdr:colOff><xdr:row>9</xdr:row><xdr:rowOff>120000</xdr:rowOff></xdr:from><xdr:to><xdr:col>3</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>21</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="Chart 1"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="${REL}" r:id="rId1"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`,
    "xl/charts/chart1.xml": `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}"><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:rPr lang="en-US" sz="1300" b="1"/><a:t>${x(s.budget)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/><c:plotArea><c:layout/><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>${ser(0, "B", s.planned, "4F46E5")}${ser(1, "C", s.spent, "22B8CF")}<c:gapWidth val="70"/><c:axId val="1"/><c:axId val="2"/></c:barChart><c:catAx><c:axId val="1"/><c:scaling><c:orientation val="${rtl ? "maxMin" : "minMax"}"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines/><c:numFmt formatCode="#,##0" sourceLinked="0"/><c:crossAx val="1"/></c:valAx></c:plotArea><c:legend><c:legendPos val="b"/></c:legend><c:plotVisOnly val="1"/></c:chart></c:chartSpace>`,
    "xl/styles.xml": `<styleSheet ${S}><fonts count="4">${font("", "1F2937")}${font("<b/>", "4F46E5", 16)}${font("<b/>", "FFFFFF")}${font("<b/>", "1F2937")}</fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill("4F46E5")}${fill("EEF0FF")}${fill("DDE1FF")}</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="9">${xf(0, 0, 0)}${xf(1, 0, 0)}${xf(2, 2, 0, 'horizontal="center"')}${xf(0, 0, 0)}${xf(0, 0, 3)}${xf(0, 3, 0)}${xf(0, 3, 3)}${xf(3, 4, 0)}${xf(3, 4, 3)}</cellXfs></styleSheet>`,
  });
}

export function pptx(s, rtl) {
  const N = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;
  const E = (v) => Math.round(v * 12700);
  const al = rtl ? ' algn="r" rtl="1"' : "";
  let id = 2;
  const box = (px, y, w, h, paras, o = {}) => {
    const left = rtl ? 720 - px - w : px;
    return `<p:sp><p:nvSpPr><p:cNvPr id="${id++}" name="s${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${E(left)}" y="${E(y)}"/><a:ext cx="${E(w)}" cy="${E(h)}"/></a:xfrm><a:prstGeom prst="${o.geom ?? "rect"}"><a:avLst/></a:prstGeom>${o.fill ? `<a:solidFill><a:srgbClr val="${o.fill}"/></a:solidFill>` : "<a:noFill/>"}<a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr wrap="square" anchor="${o.anchor ?? "t"}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${paras.map((t) => `<a:p><a:pPr${al}/>${t === "" ? "" : `<a:r><a:rPr lang="${s.tag_bcp}" sz="${o.sz ?? 2400}"${o.b ? ' b="1"' : ""}><a:solidFill><a:srgbClr val="${o.color ?? "FFFFFF"}"/></a:solidFill><a:latin typeface="Arial"/></a:rPr><a:t>${x(t)}</a:t></a:r>`}</a:p>`).join("")}</p:txBody></p:sp>`;
  };
  const tree = (c) => `<p:cSld>${c.bg ?? ""}<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${c.body ?? ""}</p:spTree></p:cSld>`;
  const bg = (a, b) => `<p:bg><p:bgPr><a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="${a}"/></a:gs><a:gs pos="100000"><a:srgbClr val="${b}"/></a:gs></a:gsLst><a:lin ang="2700000" scaled="0"/></a:gradFill><a:effectLst/></p:bgPr></p:bg>`;
  const slide = (c) => `<p:sld ${N}>${tree(c)}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
  const acts = s.acts.map((a, i) => box(50, 190 + i * 100, 160, 76, [["18:00", "19:30", "22:00"][i]], { fill: ["4F46E5", "7C3AED", "0891B2"][i], geom: "roundRect", anchor: "ctr", sz: 3000, b: 1 }) + box(225, 190 + i * 100, 460, 76, [a], { color: "1F2937", anchor: "ctr", sz: 3000 })).join("");
  const s1 = slide({ bg: bg("4F46E5", "0EA5C6"), body: box(430, -90, 380, 380, [""], { fill: "FBBF24", geom: "ellipse" }) + box(50, 170, 620, 170, [s.event], { sz: 6000, b: 1, anchor: "b" }) + box(50, 350, 620, 90, [s.tag], { sz: 2600 }) + box(50, 450, 620, 50, [s.when], { sz: 2400, b: 1 }) });
  const s2 = slide({ bg: bg("F8FAFF", "E6EAFF"), body: box(50, 60, 620, 90, [s.programme], { color: "4F46E5", sz: 5000, b: 1 }) + acts });
  const ml = "presentationml";
  const clr = ["dk1:000000", "lt1:FFFFFF", "dk2:1F2937", "lt2:EEF0FF", "accent1:4F46E5", "accent2:0891B2", "accent3:7C3AED", "accent4:FBBF24", "accent5:10B981", "accent6:EF4444", "hlink:4F46E5", "folHlink:7C3AED"].map((c) => { const [k, v] = c.split(":"); return `<a:${k}><a:srgbClr val="${v}"/></a:${k}>`; }).join("");
  const f3 = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3);
  const fnt = '<a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/>';
  return pack({
    "[Content_Types].xml": types([["/ppt/presentation.xml", `${ml}.presentation.main`], ["/ppt/slideMasters/slideMaster1.xml", `${ml}.slideMaster`], ["/ppt/slideLayouts/slideLayout1.xml", `${ml}.slideLayout`], ["/ppt/slides/slide1.xml", `${ml}.slide`], ["/ppt/slides/slide2.xml", `${ml}.slide`], ["/ppt/theme/theme1.xml", "theme"]]),
    "_rels/.rels": rels([["rId1", "officeDocument", "ppt/presentation.xml"]]),
    "ppt/presentation.xml": `<p:presentation ${N}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"/></p:sldIdLst><p:sldSz cx="${E(720)}" cy="${E(540)}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    "ppt/_rels/presentation.xml.rels": rels([["rId1", "slideMaster", "slideMasters/slideMaster1.xml"], ["rId2", "slide", "slides/slide1.xml"], ["rId3", "slide", "slides/slide2.xml"], ["rId4", "theme", "theme/theme1.xml"]]),
    "ppt/slides/slide1.xml": s1, "ppt/slides/slide2.xml": s2,
    "ppt/slides/_rels/slide1.xml.rels": rels([["rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"]]),
    "ppt/slides/_rels/slide2.xml.rels": rels([["rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"]]),
    "ppt/slideLayouts/slideLayout1.xml": `<p:sldLayout ${N} type="blank">${tree({})}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
    "ppt/slideLayouts/_rels/slideLayout1.xml.rels": rels([["rId1", "slideMaster", "../slideMasters/slideMaster1.xml"]]),
    "ppt/slideMasters/slideMaster1.xml": `<p:sldMaster ${N}>${tree({})}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`,
    "ppt/slideMasters/_rels/slideMaster1.xml.rels": rels([["rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"], ["rId2", "theme", "../theme/theme1.xml"]]),
    "ppt/theme/theme1.xml": `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Demo"><a:themeElements><a:clrScheme name="Demo">${clr}</a:clrScheme><a:fontScheme name="Demo"><a:majorFont>${fnt}</a:majorFont><a:minorFont>${fnt}</a:minorFont></a:fontScheme><a:fmtScheme name="Demo"><a:fillStyleLst>${f3}</a:fillStyleLst><a:lnStyleLst>${'<a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${"<a:effectStyle><a:effectLst/></a:effectStyle>".repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${f3}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`,
  });
}

/** The poster, printed to PDF by the browser so every script gets its fonts. */
export const posterHtml = (s, rtl) => `<!doctype html><html lang="${s.tag_bcp}" dir="${rtl ? "rtl" : "ltr"}"><meta charset="utf-8"><style>@page{size:148mm 210mm;margin:0}*{box-sizing:border-box;margin:0}html{width:148mm;height:210mm;overflow:hidden}body{width:148mm;height:210mm;font-family:Arial,"Noto Sans",sans-serif;color:#7c2d12;background:linear-gradient(160deg,#fef3c7,#fde047 45%,#f59e0b);padding:16mm 13mm;position:relative;overflow:hidden;-webkit-print-color-adjust:exact}.sun{position:absolute;inset-inline-end:-22mm;top:-18mm;width:86mm;height:86mm;border-radius:50%;background:#fb923c;opacity:.75}h1{word-break:${{ ja: "auto-phrase", ko: "keep-all" }[s.ui] ?? "normal"};font-size:40pt;line-height:1.1;position:relative;margin-top:34mm}p{font-size:16pt;line-height:1.4;margin-top:7mm;position:relative;max-width:108mm}.card{position:absolute;left:13mm;right:13mm;bottom:15mm;background:#fff;border-radius:4mm;padding:7mm 8mm;font-size:15pt;line-height:1.75;font-weight:bold}.wave{position:absolute;left:-10mm;right:-10mm;bottom:48mm;height:22mm;background:#ea580c;opacity:.28;transform:rotate(-5deg)}</style><div class="sun"></div><div class="wave"></div><h1>${x(s.event)}</h1><p>${x(s.tag)}</p><div class="card">${x(s.when)}<br>${x(s.where)}<br>${x(s.entry)}</div></html>`;
