import { describe, expect, it } from "vitest";
import {
  addBookmark, attr, editBookmark, hrefOf, isBookmarkFile, moveBookmark, parseBookmarks, pathTo, removeBookmark, titleOf, writeBookmarks,
  type Folder, type Link, type Node,
} from "./bookmarks-doc";

const CHROME = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<!-- This is an automatically generated file.
     It will be read and overwritten.
     DO NOT EDIT! -->
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><H3 ADD_DATE="1" LAST_MODIFIED="2" PERSONAL_TOOLBAR_FOLDER="true">Bar</H3>
    <DL><p>
        <DT><A HREF="https://a.example/?x=1&y=2" ADD_DATE="3" ICON="data:image/png;base64,AA>BB==">A &amp; B</A>
        <DT><H3 ADD_DATE="4">Empty</H3>
        <DL><p>
        </DL><p>
    </DL><p>
    <DT><A HREF="https://c.example/">C</A>
    <DT><A HREF="https://d.example/">D</A>
</DL><p>
`;
const FIREFOX = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks Menu</H1>

<DL><p>
    <DT><A HREF="https://a.example/" TAGS="x">A</A>
    <DD>A description
    <HR>    <DT><H3>F</H3>
    <DD>About the folder
    <DL><p>
        <DT><A HREF="place:sort=8">Recent</A>
    </DL><p>
</DL>
`;
const SAFARI = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
\t<HTML>
\t<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
\t<Title>Bookmarks</Title>
\t<H1>Bookmarks</H1>
\t<DT><H3 FOLDED>Favorites</H3>
\t<DL><p>
\t\t<DT><A HREF="https://a.example/">A</A>
\t</DL><p>
\t<DT><A HREF="https://b.example/">B</A>
</HTML>
`;

const outline = (f: Folder): unknown[] =>
  f.children.map((n) => (n.kind === "separator" ? "-" : n.kind === "link" ? titleOf(n) : { [titleOf(n)]: outline(n) }));
const find = (root: Folder, title: string): Node => {
  const go = (f: Folder): Node | undefined => {
    for (const c of f.children) {
      if (c.kind !== "separator" && titleOf(c) === title) return c;
      const sub = c.kind === "folder" ? go(c) : undefined;
      if (sub) return sub;
    }
    return undefined;
  };
  return go(root)!;
};

describe("bookmark files", () => {
  it.each([["Chrome", CHROME], ["Firefox", FIREFOX], ["Safari", SAFARI], ["CRLF", CHROME.replace(/\n/g, "\r\n")], ["one line", CHROME.replace(/\n\s*/g, "")]])(
    "writes an untouched %s file back as it was", (_, text) => {
      expect(isBookmarkFile(text)).toBe(true);
      expect(writeBookmarks(parseBookmarks(text))).toBe(text);
    });

  it("reads each browser's tree", () => {
    expect(outline(parseBookmarks(CHROME))).toEqual([{ Bar: ["A & B", { Empty: [] }] }, "C", "D"]);
    expect(outline(parseBookmarks(FIREFOX))).toEqual(["A", "-", { F: ["Recent"] }]);
    expect(outline(parseBookmarks(SAFARI))).toEqual([{ Favorites: ["A"] }, "B"]);
    const a = find(parseBookmarks(CHROME), "A & B") as Link;
    expect(hrefOf(a)).toBe("https://a.example/?x=1&y=2");
    expect(attr(a, "ICON")).toBe("data:image/png;base64,AA>BB==");
  });

  it("changes only the name or the address", () => {
    const root = parseBookmarks(CHROME);
    const id = find(root, "C").id;
    expect(writeBookmarks(editBookmark(root, id, { title: "C <new>" }))).toBe(CHROME.replace(">C<", ">C &lt;new&gt;<"));
    expect(writeBookmarks(editBookmark(root, id, { href: 'https://c.example/?a=1&b="2"&amp;' }))).toBe(
      CHROME.replace("https://c.example/", "https://c.example/?a=1&b=%222%22&amp;amp;"));
    expect(hrefOf(find(editBookmark(root, id, { href: "https://x/?a&lt;b" }), "C") as Link)).toBe("https://x/?a&lt;b");
    expect(writeBookmarks(editBookmark(root, id, { title: "C", href: "https://c.example/" }))).toBe(CHROME);
    expect(writeBookmarks(editBookmark(root, find(root, "A & B").id, { title: "A & B" }))).toBe(CHROME);
  });

  it("keeps a $ in a new address", () => {
    const root = parseBookmarks(CHROME);
    expect(hrefOf(find(editBookmark(root, find(root, "C").id, { href: "https://c/$&$1" }), "C") as Link)).toBe("https://c/$&$1");
  });

  it("removes an entry with its line, and a description with its entry", () => {
    const root = parseBookmarks(CHROME);
    expect(writeBookmarks(removeBookmark(root, find(root, "C").id))).toBe(CHROME.replace('\n    <DT><A HREF="https://c.example/">C</A>', ""));
    const f = parseBookmarks(FIREFOX);
    expect(writeBookmarks(removeBookmark(f, find(f, "A").id))).not.toContain("A description");
  });

  it("keeps a comment that stood before a removed entry", () => {
    const text = CHROME.replace("    <DT><A HREF=\"https://d", "    <!-- mine -->\n    <DT><A HREF=\"https://d");
    const root = parseBookmarks(text);
    const out = writeBookmarks(removeBookmark(root, find(root, "D").id));
    expect(out).toContain("<!-- mine -->\n</DL>");
    expect(outline(parseBookmarks(out))).toEqual([{ Bar: ["A & B", { Empty: [] }] }, "C"]);
  });

  it("reorders within a folder", () => {
    const root = parseBookmarks(CHROME);
    const up = moveBookmark(root, find(root, "D").id, 0, 0);
    expect(outline(up)).toEqual(["D", { Bar: ["A & B", { Empty: [] }] }, "C"]);
    expect(outline(moveBookmark(root, find(root, "Bar").id, 0, 3))).toEqual(["C", "D", { Bar: ["A & B", { Empty: [] }] }]);
    expect(moveBookmark(root, find(root, "C").id, 0, 1)).toBe(root);
    expect(moveBookmark(root, find(root, "C").id, 0, 2)).toBe(root);
    // and back again is the file as it was
    expect(writeBookmarks(moveBookmark(up, find(up, "D").id, 0, 3))).toBe(CHROME);
  });

  it("moves a folder into another with its lines indented for the new place", () => {
    const root = parseBookmarks(CHROME);
    const into = moveBookmark(root, find(root, "Bar").id, find(root, "Empty").id, 0);
    expect(into).toBe(root); // not into itself
    const empty = moveBookmark(root, find(root, "Empty").id, 0, 0);
    expect(writeBookmarks(empty)).toContain('<DL><p>\n    <DT><H3 ADD_DATE="4">Empty</H3>\n    <DL><p>\n    </DL><p>\n    <DT><H3 ADD_DATE="1"');
    const bar = moveBookmark(empty, find(empty, "Bar").id, find(empty, "Empty").id, 0);
    expect(writeBookmarks(bar)).toContain("\n        <DL><p>\n            <DT><A HREF=\"https://a.example/");
    expect(outline(parseBookmarks(writeBookmarks(bar)))).toEqual([{ Empty: [{ Bar: ["A & B"] }] }, "C", "D"]);
  });

  it("adds a bookmark and a folder, in an empty folder too", () => {
    const root = parseBookmarks(CHROME);
    const a = addBookmark(root, find(root, "Empty").id, 0, { title: "N & M", href: "https://n.example/" }, 5000);
    expect(writeBookmarks(a.root)).toContain('<DL><p>\n            <DT><A HREF="https://n.example/" ADD_DATE="5">N &amp; M</A>\n        </DL><p>');
    const b = addBookmark(a.root, 0, 99, { title: "New" }, 5000);
    expect(writeBookmarks(b.root)).toContain('\n    <DT><H3 ADD_DATE="5">New</H3>\n    <DL><p>\n    </DL><p>\n</DL><p>\n');
    expect(pathTo(b.root, b.id)).toHaveLength(2);
    const crlf = parseBookmarks(CHROME.replace(/\n/g, "\r\n"));
    expect(writeBookmarks(addBookmark(crlf, 0, 0, { title: "New" }).root)).not.toMatch(/[^\r]\n/);
  });

  it("gives a folder without a list one when something goes in", () => {
    const text = "<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<DL><p>\n    <DT><H3>Bare</H3>\n    <DT><A HREF=\"https://a/\">A</A>\n</DL><p>\n";
    const root = parseBookmarks(text);
    expect(writeBookmarks(root)).toBe(text);
    const out = writeBookmarks(moveBookmark(root, find(root, "A").id, find(root, "Bare").id, 0));
    expect(outline(parseBookmarks(out))).toEqual([{ Bare: ["A"] }]);
  });

  it("reads damaged and empty files without losing anything", () => {
    for (const text of ["", "<!DOCTYPE NETSCAPE-Bookmark-file-1>", CHROME.slice(0, 420), CHROME.slice(0, 560), CHROME.replaceAll("</A>", ""), CHROME.replaceAll("</DL><p>", ""), `${CHROME}<DT><A HREF="x`]) {
      expect(writeBookmarks(parseBookmarks(text))).toBe(text);
    }
    expect(outline(parseBookmarks(CHROME.replaceAll("</A>", "")))).toEqual([{ Bar: ["A & B", { Empty: [] }] }, "C", "D"]);
  });

  it("reads a big file quickly", () => {
    const rows = Array.from({ length: 20000 }, (_, i) => `    <DT><A HREF="https://e.example/${i}" ICON="data:image/png;base64,${"A".repeat(300)}">Entry ${i}</A>\n`).join("");
    const text = CHROME.replace("<DL><p>\n", () => `<DL><p>\n${rows}`);
    const t0 = performance.now();
    const root = parseBookmarks(text);
    expect(root.children).toHaveLength(20003);
    expect(writeBookmarks(root)).toBe(text);
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});
