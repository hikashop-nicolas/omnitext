import { describe, expect, it } from "vitest";
import type { EditorManifest, FormatDescriptor } from "../core/types";
import { buildFormatRows, matchFormatRows } from "./formats-catalogue";
import { FORMAT_WORDS } from "./format-words";

// The website's format pages: their names must stay searchable here.
const { PAGES } = await import("../../scripts/format-pages.data.mjs");

const fmt = (id: string, extensions: string[], over: Partial<FormatDescriptor["manifest"]> = {}): FormatDescriptor =>
  ({ manifest: { kind: "format", id, extensions, ...over } }) as unknown as FormatDescriptor;
const ed = (id: string, readOnly = false): EditorManifest => ({ kind: "editor", id, consumesViews: [], readOnly }) as unknown as EditorManifest;

const rows = buildFormatRows({
  formats: [fmt("docx", ["docx"]), fmt("doc", [".doc"]), fmt("heic", ["heic", "heif"]), fmt("pdfscore", ["pdf"], { readOnly: true }), fmt("nothing", [])],
  editorOf: (f) => (f.manifest.id === "heic" ? ed("heicviewer", true) : ed(f.manifest.id === "doc" ? "doc" : "docx")),
  editable: (f) => f.manifest.id !== "heic",
  creatable: new Set(["docx", "heic"]),
  viewLabel: (id) => ({ docx: "DOCX", doc: "Word", heicviewer: "Image" })[id] ?? id,
});

describe("supported formats catalogue", () => {
  it("says what each format allows, never creating from opening alone", () => {
    const cap = Object.fromEntries(rows.map((r) => [r.id, r.cap]));
    expect(cap).toEqual({ docx: "create", doc: "edit", heic: "view", pdfscore: "view" });
  });

  it("lists formats with an extension, sorted by it, with dots", () => {
    expect(rows.map((r) => r.exts[0])).toEqual([".doc", ".docx", ".heic", ".pdf"]);
    expect(rows.find((r) => r.id === "heic")!.exts).toEqual([".heic", ".heif"]);
  });

  it("finds a format by extension with or without its dot, or by the view it opens in", () => {
    expect(matchFormatRows(rows, ".heif").map((r) => r.id)).toEqual(["heic"]);
    expect(matchFormatRows(rows, "HEIF").map((r) => r.id)).toEqual(["heic"]);
    expect(matchFormatRows(rows, "word").map((r) => r.id)).toEqual(["doc", "docx"]);
    expect(matchFormatRows(rows, "  ")).toHaveLength(4);
  });

  it("finds formats by name, product or family, every word counting", () => {
    expect(matchFormatRows(rows, "office").map((r) => r.id)).toEqual(["doc", "docx"]);
    expect(matchFormatRows(rows, "Word document").map((r) => r.id)).toEqual(["doc", "docx"]);
    expect(matchFormatRows(rows, "photo").map((r) => r.id)).toEqual(["heic"]);
    expect(matchFormatRows(rows, "word photo")).toHaveLength(0);
    expect(matchFormatRows(rows, "ord")).toHaveLength(0);
  });

  it("knows each format page's name for the formats it covers", () => {
    for (const page of PAGES as { name: string; formats?: string[] }[]) {
      for (const id of page.formats ?? []) expect(FORMAT_WORDS[id]?.toLowerCase(), id).toContain(page.name.toLowerCase());
    }
  });
});
