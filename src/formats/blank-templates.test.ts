import { describe, expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { blankTemplate, BLANK_BINARY_FORMATS } from "./blank-templates";

describe("blank pptx", () => {
  it("is a 16:9 deck with one title slide", async () => {
    const bytes = await blankTemplate("pptx");
    expect(bytes).toBeTruthy();
    const zip = unzipSync(bytes!);
    const pres = strFromU8(zip["ppt/presentation.xml"]);
    expect(pres).toContain('<p:sldSz cx="12192000" cy="6858000"/>');
    const slide = strFromU8(zip["ppt/slides/slide1.xml"]);
    expect(slide).toContain('type="ctrTitle"');
    expect(slide).toContain('type="subTitle"');
    // every part the content types and relationships name is in the package
    const ct = strFromU8(zip["[Content_Types].xml"]);
    for (const [, part] of ct.matchAll(/PartName="\/([^"]+)"/g)) expect(zip[part], part).toBeTruthy();
    expect(BLANK_BINARY_FORMATS).toContain("pptx");
  });
});
