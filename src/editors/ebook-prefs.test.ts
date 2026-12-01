// @vitest-environment happy-dom
import { bookKey, loadPosition, loadTextSize, savePosition, saveTextSize, stepTextSize } from "./ebook-prefs";

describe("ebook reader memory", () => {
  beforeEach(() => localStorage.clear());

  it("keys a book by identifier, else by name and size", () => {
    expect(bookKey(" urn:isbn:1 ", "a.epub", 10)).toBe("id:urn:isbn:1");
    expect(bookKey(undefined, "a.epub", 10)).toBe("file:a.epub:10");
  });

  it("remembers the latest position per book and drops the oldest past 100", () => {
    savePosition("a", "epubcfi(/6/2)");
    savePosition("a", "epubcfi(/6/4)");
    expect(loadPosition("a")).toBe("epubcfi(/6/4)");
    for (let i = 0; i < 100; i++) savePosition(`b${i}`, "x");
    expect(loadPosition("a")).toBeUndefined();
    expect(loadPosition("b99")).toBe("x");
  });

  it("survives corrupt storage", () => {
    localStorage.setItem("omnitext:ebook-positions", "{not json");
    expect(loadPosition("a")).toBeUndefined();
    localStorage.setItem("omnitext:ebook-text-size", "93");
    expect(loadTextSize()).toBe(100);
  });

  it("steps the text size within its list", () => {
    saveTextSize(125);
    expect(loadTextSize()).toBe(125);
    expect(stepTextSize(100, 1)).toBe(110);
    expect(stepTextSize(80, -1)).toBe(80);
    expect(stepTextSize(200, 1)).toBe(200);
  });
});
