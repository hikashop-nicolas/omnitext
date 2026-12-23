import { describe, expect, it } from "vitest";
import { extensionOf, formatRequestUrl, readFailureUrl, REPO_URL } from "./links";

// The binary fallback offers to ask for a format Omnitext could not open. The promise
// attached to that offer is that the request carries the extension and the browser's type
// guess and nothing else, so these check what actually ends up in the URL.

describe("format request link", () => {
  it("asks about the extension on the project's own issue tracker", () => {
    const url = new URL(formatRequestUrl(".foo", "application/x-foo"));
    expect(url.origin + url.pathname).toBe(`${REPO_URL}/issues/new`);
    expect(url.searchParams.get("title")).toContain(".foo");
    expect(url.searchParams.get("body")).toContain("application/x-foo");
  });

  it("names the build that sent it", () => {
    for (const u of [formatRequestUrl(".foo"), readFailureUrl(".docx", "Word", "bad zip")]) {
      expect(new URL(u).searchParams.get("body")).toMatch(/^- Omnitext build: \S+ \((web|app)\)$/m);
    }
  });

  it("asks for the first line of the raw view instead of sending it", () => {
    const body = new URL(formatRequestUrl(".foo")).searchParams.get("body");
    expect(body).toContain("paste the first line of the raw bytes");
    expect(body).toContain("This page is public");
  });

  it("still produces a usable link for a file with no extension or type", () => {
    const url = new URL(formatRequestUrl("", undefined));
    expect(url.searchParams.get("title")).toBe("Support unknown files");
    expect(url.searchParams.get("body")).toContain("(none)");
  });
});

describe("extension of a filename", () => {
  // The point of taking the extension apart here is that the rest of the name, which is the
  // part that can be private, never reaches the link.
  it("keeps the extension and drops the name it came from", () => {
    expect(extensionOf("holiday-budget.foo")).toBe(".foo");
    const url = formatRequestUrl(extensionOf("holiday-budget.foo"));
    expect(url).toContain(".foo");
    expect(url).not.toContain("holiday-budget");
  });

  it("lowercases, takes only the last extension, and tolerates odd names", () => {
    expect(extensionOf("REPORT.FOO")).toBe(".foo");
    expect(extensionOf("archive.tar.gz")).toBe(".gz");
    expect(extensionOf("no-extension")).toBe("");
    expect(extensionOf(".hidden")).toBe(""); // a dotfile is a name, not an extension
    expect(extensionOf("")).toBe("");
  });
});

describe("readFailureUrl", () => {
  it("files a bug with the reader's error, not a format request", () => {
    const url = new URL(readFailureUrl(".xls", "xls", "Unsupported file", "application/vnd.ms-excel"));
    expect(url.searchParams.get("title")).toBe("Cannot open a .xls file");
    expect(url.searchParams.get("labels")).toBe("bug");
    expect(url.searchParams.get("body")).toContain("- Error: Unsupported file");
    expect(url.searchParams.get("body")).toContain("supports xls files");
  });
});
