// @vitest-environment jsdom
// richdoc exports no .doc reader of its own: the test reaches into its build.
import { docToHtml } from "../../../node_modules/richdoc/dist/adapters/doc/read.js";
import { htmlToDoc } from "../../../node_modules/richdoc/dist/adapters/doc/write.js";
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { lockedFile, LockError } from "./index";
import { readCfb, writeCfb } from "./cfb";
import { encryptOoxml } from "./ooxml";
import { getCell, readWorkbook, setCellInput, writeWorkbook } from "sheetedit";

// The fixtures were saved by LibreOffice 26.2 with the password "open sesame".
const PW = "open sesame";
const fixture = (name: string) => new Uint8Array(fs.readFileSync(path.join(__dirname, "__fixtures__", name)));
const text = (zip: Uint8Array): string => Object.entries(unzipSync(zip)).filter(([n]) => /(content|document|sheet\d*|slide\d*|sharedStrings)\.xml$/.test(n)).map(([, d]) => strFromU8(d)).join(" ");

describe("password-protected files", () => {
  it("leaves files without a password alone", () => {
    expect(lockedFile(new TextEncoder().encode("hello"))).toBeNull();
    expect(lockedFile(writeCfb(new Map([["WordDocument", new Uint8Array(64)]])))).toBeNull();
  });

  for (const [name, secret] of [["doc.docx", "Secret text line one."], ["sheet.xlsx", "Ada"], ["pres.pptx", "Secret slide text"]] as const) {
    it(`unlocks ${name} (Office Standard encryption) and locks it again with Agile`, async () => {
      const lock = lockedFile(fixture(name))!;
      expect(lock).toMatchObject({ kind: "office", supported: true });
      await expect(lock.unlock("nope")).rejects.toEqual(new LockError("wrong"));
      const open = await lock.unlock(PW);
      expect(text(open.bytes)).toContain(secret);
      const again = await open.relock(open.bytes);
      expect(readCfb(again).get("EncryptionInfo")!.subarray(0, 4)).toEqual(new Uint8Array([4, 0, 4, 0]));
      const back = lockedFile(again)!;
      await expect(back.unlock("nope")).rejects.toEqual(new LockError("wrong"));
      expect((await back.unlock(PW)).bytes).toEqual(open.bytes);
    }, 30_000);
  }

  for (const [name, secret] of [["doc.odt", "Secret text line one."], ["sheet.ods", "Ada"], ["pres.odp", "Secret slide text"], ["doc-perfile.odt", "Secret text line one."], ["sheet-perfile.ods", "Name"]] as const) {
    it(`unlocks ${name} and locks it again the same way`, async () => {
      const lock = lockedFile(fixture(name))!;
      expect(lock).toMatchObject({ kind: "opendocument", supported: true });
      await expect(lock.unlock("nope")).rejects.toEqual(new LockError("wrong"));
      const open = await lock.unlock(PW);
      const files = unzipSync(open.bytes);
      expect(Object.keys(files)[0]).toBe("mimetype");
      expect(strFromU8(files["META-INF/manifest.xml"]!)).not.toContain("encryption-data");
      expect(text(open.bytes)).toContain(secret);
      const again = await open.relock(open.bytes);
      const outer = unzipSync(again);
      expect(Object.keys(outer)[0]).toBe("mimetype");
      expect(name.includes("perfile") ? "content.xml" in outer : Object.keys(outer).sort()).toEqual(name.includes("perfile") ? true : ["META-INF/manifest.xml", "encrypted-package", "mimetype"]);
      const back = lockedFile(again)!;
      await expect(back.unlock("nope")).rejects.toEqual(new LockError("wrong"));
      expect(text((await back.unlock(PW)).bytes)).toContain(secret);
    }, 60_000);
  }

  it("opens a Word 97 document with its password, and locks the saved one again", async () => {
    const lock = lockedFile(fixture("doc.doc"))!;
    expect(lock).toMatchObject({ kind: "word97", supported: true });
    await expect(lock.unlock("nope")).rejects.toEqual(new LockError("wrong"));
    const open = await lock.unlock(PW);
    expect(lockedFile(open.bytes)).toBeNull();
    expect(docToHtml(open.bytes)).toContain("Secret text line one.");
    const saved = await open.relock(htmlToDoc("<p>Saved again with its password.</p>"));
    const back = lockedFile(saved)!;
    expect(back).toMatchObject({ kind: "word97", supported: true });
    await expect(back.unlock("nope")).rejects.toEqual(new LockError("wrong"));
    expect(docToHtml((await back.unlock(PW)).bytes)).toContain("Saved again with its password.");
  }, 60_000);

  it("says so for a PowerPoint 97 file with a password, and only for that", () => {
    const ppt = (token: number) => {
      const user = new Uint8Array(20);
      new DataView(user.buffer).setUint32(12, token, true);
      return writeCfb(new Map([["PowerPoint Document", new Uint8Array(64)], ["Current User", user]]));
    };
    expect(lockedFile(ppt(0xf3d1c4df))).toMatchObject({ kind: "powerpoint97", supported: false });
    expect(lockedFile(ppt(0xe391c05f))).toBeNull();
  });

  it("leaves a Word 97 document with the old XOR obfuscation as unsupported", async () => {
    const files = readCfb(fixture("doc.doc"));
    const wd = files.get("WordDocument")!.slice();
    wd[11] = wd[11]! | 0x80;
    files.set("WordDocument", wd);
    expect(lockedFile(writeCfb(files))).toMatchObject({ kind: "word97", supported: false });
  });

  it("reads back the compound files it writes, small and large streams alike", () => {
    const big = new Uint8Array(70_000).map((_, i) => i % 251);
    const files = new Map([["A", new Uint8Array([1, 2, 3])], ["Store/B", big], ["Store/Deeper/C", new Uint8Array(5000).fill(7)], ["\u0006DataSpaces/Version", new Uint8Array(12).fill(1)]]);
    const back = readCfb(writeCfb(files));
    expect([...back.keys()].sort()).toEqual([...files.keys()].sort());
    for (const [k, v] of files) expect(back.get(k)).toEqual(v);
  });

  it("encrypts a large package across many segments", async () => {
    const plain = new Uint8Array(20_000).map((_, i) => (i * 7) % 256);
    const lock = lockedFile(await encryptOoxml(plain, "pw"))!;
    expect((await lock.unlock("pw")).bytes).toEqual(plain);
  }, 30_000);

  it("opens a .xlsb with its password, keeps an edit, and locks the saved one again", async () => {
    // sheet.xlsb is built by sheetedit's own .xlsb fixture builder; Excel encrypts .xlsb the same way as .xlsx.
    const lock = lockedFile(await encryptOoxml(fixture("sheet.xlsb"), PW))!;
    expect(lock).toMatchObject({ kind: "office", supported: true });
    await expect(lock.unlock("nope")).rejects.toEqual(new LockError("wrong"));
    const open = await lock.unlock(PW);
    const wb = readWorkbook(open.bytes);
    expect(wb.sheets.map((s) => s.name)).toEqual(["Data", "Other"]);
    setCellInput(wb.sheets[0]!, 9, 1, "Ada");
    const saved = writeWorkbook(wb);
    expect(strFromU8(unzipSync(saved)["[Content_Types].xml"]!)).toContain("sheet.binary.macroEnabled.main");
    const back = lockedFile(await open.relock(saved))!;
    const reopened = readWorkbook((await back.unlock(PW)).bytes);
    expect(getCell(reopened.sheets[0]!, 9, 1)?.value).toBe("Ada");
  }, 30_000);
});
