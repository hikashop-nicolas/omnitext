// @vitest-environment happy-dom
import fs from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { NEW_FORMATS } from "../app/modules";
import { BLANK_BINARY_FORMATS } from "../formats/blank-templates";
import { buildNewFormatOptions, initNewDialog, matchNewFormats, type NewChoice } from "./new-dialog";

const options = buildNewFormatOptions(NEW_FORMATS);
const ids = (o: readonly { id: string | null }[]) => o.map((x) => x.id);

describe("New dialog format list", () => {
  it("puts plain text first and the rest in label order", () => {
    expect(options[0]!.id).toBeNull();
    const rest = options.slice(1).map((o) => o.label);
    expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b)));
  });

  it("offers binary formats only when they have a blank template", () => {
    expect(ids(options)).toEqual(expect.arrayContaining(["docx", "odt", "xlsx", "ods", "mscz", "markdown", "json"]));
    expect(ids(options)).toEqual(expect.arrayContaining([...BLANK_BINARY_FORMATS]));
    expect(ids(options)).not.toContain("psd");
    expect(ids(options)).not.toContain("mxl");
  });

  it("lists each format once, the long tail of text formats included", () => {
    expect(new Set(ids(options)).size).toBe(options.length);
    expect(options.length).toBeGreaterThan(NEW_FORMATS.length);
  });

  it("matches by id or extension, ignoring case", () => {
    expect(ids(matchNewFormats(options, "DOCX"))).toContain("docx");
    expect(ids(matchNewFormats(options, ".md"))).toContain("markdown");
    expect(matchNewFormats(options, "  ")).toBe(options);
    expect(matchNewFormats(options, "no-such-format")).toEqual([]);
  });

  it("matches by name too: a Word document, a spreadsheet", () => {
    expect(ids(matchNewFormats(options, "word"))).toContain("docx");
    expect(ids(matchNewFormats(options, "excel"))).toContain("xlsx");
    expect(ids(matchNewFormats(options, "word"))).not.toContain("xlsx");
    expect(ids(matchNewFormats(options, "powerpoint"))).toContain("pptx");
  });
});

describe("New dialog", () => {
  const create = vi.fn<(c: NewChoice) => void>();
  let dialog: ReturnType<typeof initNewDialog>;
  beforeAll(() => {
    const html = fs.readFileSync(`${process.cwd()}/index.html`, "utf8");
    const page = new DOMParser().parseFromString(html, "text/html");
    document.body.appendChild(document.importNode(page.getElementById("newdlg")!, true));
    dialog = initNewDialog({ formats: NEW_FORMATS, confirmDiscard: () => true, create });
  });
  const input = () => document.getElementById("new-format-input") as HTMLInputElement;
  const listed = () => [...document.querySelectorAll("#new-format-list li[role=option]")].map((li) => (li as HTMLElement).dataset.id);

  it("opens with every option listed and closes on Cancel", () => {
    dialog.open();
    expect(document.getElementById("newdlg")!.hidden).toBe(false);
    expect(listed().length).toBe(options.length);
    document.getElementById("new-cancel")!.click();
    expect(document.getElementById("newdlg")!.hidden).toBe(true);
    expect(create).not.toHaveBeenCalled();
  });

  it("filters as the user types and creates the highlighted match on Enter", async () => {
    dialog.open();
    input().value = "docx";
    input().dispatchEvent(new Event("input"));
    expect(listed()).toEqual(["docx"]);
    input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
    expect(create.mock.calls[0]![0]).toMatchObject({ formatId: "docx", orient: "portrait", direction: "ltr", score: null });
    expect(document.getElementById("newdlg")!.hidden).toBe(true);
  });

  it("shows the page options only for formats that have pages", () => {
    dialog.open();
    const pick = (id: string) => {
      input().value = id;
      input().dispatchEvent(new Event("input"));
      document.querySelector<HTMLElement>(`#new-format-list li[data-id="${id}"]`)!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    };
    pick("odt");
    expect(document.getElementById("new-format-opts")!.hidden).toBe(false);
    pick("json");
    expect(document.getElementById("new-format-opts")!.hidden).toBe(true);
  });
});
