import { describe, expect, it } from "vitest";
import { dropEmptyLineMarkers } from "./milkdown-text";
import { keepsOriginal } from "./embedded-picture";

describe("dropEmptyLineMarkers", () => {
  it("drops the <br /> lines the editor writes for empty lines", () => {
    expect(dropEmptyLineMarkers("a\n\n<br />\n\n<br />\n\nb\n")).toBe("a\n\nb\n");
  });

  it("keeps a <br /> line inside a code fence", () => {
    const md = "```html\n<br />\n\n\n<br />\n```\n\n<br />\n";
    expect(dropEmptyLineMarkers(md)).toBe("```html\n<br />\n\n\n<br />\n```\n");
  });

  it("drops the <br /> of an empty list item or checkbox but keeps its marker", () => {
    expect(dropEmptyLineMarkers("* [ ] <br />\n1. <br />\n")).toBe("* [ ] \n1. \n");
  });

  it("keeps a <br /> written inside a line of text", () => {
    expect(dropEmptyLineMarkers("one<br />two\n")).toBe("one<br />two\n");
  });
});

describe("keepsOriginal", () => {
  it("scales down a large photo but keeps small, vector and animated pictures", () => {
    expect(keepsOriginal("image/jpeg", 4_000_000)).toBe(false);
    expect(keepsOriginal("image/jpeg", 20_000)).toBe(true);
    expect(keepsOriginal("image/gif", 4_000_000)).toBe(true);
    expect(keepsOriginal("image/svg+xml", 4_000_000)).toBe(true);
  });
});
