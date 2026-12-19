import { describe, expect, it } from "vitest";
import { bodyOf, relaxSpaces, spliceBody } from "./quill-html";

const PAGE = '<!DOCTYPE html>\n<html>\n<head><title>T</title><style>p{color:red}</style></head>\n<body class="x">\n<p>Old</p>\n</body>\n</html>\n';

describe("HTML around the rich text editor", () => {
  it("edits only a page's body and writes the rest back untouched", () => {
    expect(bodyOf(PAGE)).toBe("\n<p>Old</p>\n");
    expect(spliceBody(PAGE, "<p>New</p>")).toBe('<!DOCTYPE html>\n<html>\n<head><title>T</title><style>p{color:red}</style></head>\n<body class="x">\n<p>New</p>\n</body>\n</html>\n');
  });

  it("treats a fragment as all body", () => {
    expect(bodyOf("<p>Hi</p>")).toBe("<p>Hi</p>");
    expect(spliceBody("<p>Hi</p>", "<p>Bye</p>")).toBe("<p>Bye</p>");
    expect(bodyOf("<body><p>no end")).toBe("<body><p>no end");
  });

  it("takes the last closing body tag, not one quoted in a script", () => {
    const page = '<html><body><script>const s = "</body>";</script><p>A</p></body></html>';
    expect(bodyOf(page)).toBe('<script>const s = "</body>";</script><p>A</p>');
  });

  it("puts ordinary spaces back where they render the same", () => {
    expect(relaxSpaces("<p>Hello&nbsp;<strong>there</strong>.&nbsp;Bye</p>")).toBe("<p>Hello&nbsp;<strong>there</strong>. Bye</p>");
    expect(relaxSpaces("<p>a&nbsp;b&nbsp;&nbsp;c&nbsp;&nbsp;&nbsp;d</p>")).toBe("<p>a b &nbsp;c &nbsp; d</p>");
    expect(relaxSpaces("<p>&nbsp;lead&nbsp;and&nbsp;trail&nbsp;</p>")).toBe("<p>&nbsp;lead and trail&nbsp;</p>");
    expect(relaxSpaces("<p>&nbsp;&nbsp;x</p>")).toBe("<p>&nbsp;&nbsp;x</p>");
  });
});
