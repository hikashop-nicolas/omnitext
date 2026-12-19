// Writes the phone benchmark files into argv[2] (see bench.mjs).
import { register } from "node:module";
register("../ts-resolve-hook.mjs", import.meta.url);
import fs from "node:fs";
const fflate = await import("fflate");
const { cases, makeXlsx } = await import("../e2e/cases.mjs");
const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });
const put = (n, b) => fs.writeFileSync(`${out}/${n}`, typeof b === "string" ? b : Buffer.from(b));
const ext = (c) => c.file.slice(c.file.lastIndexOf(".") + 1);
const all = [...cases.filter((c) => !/crlf/.test(c.name)).map((c) => [c.name === "md-crlf" ? "md" : ext(c), () => c.make(fflate)]), ["xlsx", () => makeXlsx(fflate)], ["csv", () => "id,item,price\n1,Paper,12\n2,Ink,30\n"]];
// timed opens: 10 copies of five formats (5 cold, 5 warm)
for (const e of ["txt", "docx", "xlsx", "pdf", "pptx"]) {
  const mk = all.find(([x]) => x === e)[1];
  for (let i = 0; i < 10; i++) put(`omnitext-bench-${e}${i}.${e}`, await mk());
}
// 30 mixed documents: 15 formats twice
const mix = all.slice(0, 15);
let n = 0;
for (let r = 0; r < 2; r++) for (const [e, mk] of mix) put(`omnitext-bench-mix${String(n++).padStart(2, "0")}.${e}`, await mk());
// bigger files for scrolling and typing: 2 MB of code, a 300-paragraph docx
put("omnitext-bench-long.txt", Array.from({ length: 40000 }, (_, i) => `${i}\tconst value${i} = compute(${i}, "some text to fill the line");`).join("\n"));
const p = (t) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
const { zipSync, strToU8 } = fflate;
put("omnitext-bench-long.docx", zipSync({
  "[Content_Types].xml": strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
  "_rels/.rels": strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
  "word/document.xml": strToU8(`<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${Array.from({ length: 300 }, (_, i) => p(`Paragraph ${i}: the quick brown fox jumps over the lazy dog, again and again, to fill a line or two of text on the page.`)).join("")}</w:body></w:document>`),
}));
console.log(fs.readdirSync(out).length, "files");
