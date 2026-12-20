// @vitest-environment happy-dom
import fs from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { NEW_DIALOG_FORMATS as NEW_FORMATS } from "../app/modules";
import { unzlibSync } from "fflate";
import { blankTemplate } from "../formats/blank-templates";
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

  it("matches by name too: a picture, a Word document", () => {
    expect(ids(matchNewFormats(options, "image"))).toContain("png");
    expect(ids(matchNewFormats(options, "photo"))).toContain("png");
    expect(ids(matchNewFormats(options, "word"))).toContain("docx");
    expect(ids(matchNewFormats(options, "word"))).not.toContain("png");
  });
});

describe("a blank picture", () => {
  const read = (b: Uint8Array) => {
    const v = new DataView(b.buffer, b.byteOffset);
    const chunks: Record<string, Uint8Array> = {};
    for (let at = 8; at < b.length; ) {
      const n = v.getUint32(at);
      chunks[String.fromCharCode(...b.subarray(at + 4, at + 8))] = b.subarray(at + 8, at + 8 + n);
      at += 12 + n;
    }
    const ih = new DataView(chunks.IHDR!.buffer, chunks.IHDR!.byteOffset);
    return { w: ih.getUint32(0), h: ih.getUint32(4), type: chunks.IHDR![9], pixels: unzlibSync(chunks.IDAT!), end: "IEND" in chunks };
  };

  it("is a PNG of the chosen size, white or transparent", async () => {
    const white = read((await blankTemplate("png", "a4", "portrait", "ltr", { w: 3, h: 2, transparent: false }))!);
    expect(white).toMatchObject({ w: 3, h: 2, type: 2, end: true });
    expect([...white.pixels]).toEqual([0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255]);
    const clear = read((await blankTemplate("png", "a4", "portrait", "ltr", { w: 2, h: 1, transparent: true }))!);
    expect(clear).toMatchObject({ w: 2, h: 1, type: 6 });
    expect([...clear.pixels]).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it("starts at 1920 x 1080 and stays small", async () => {
    const b = (await blankTemplate("png"))!;
    expect(read(b)).toMatchObject({ w: 1920, h: 1080 });
    expect(b.length).toBeLessThan(16 * 1024);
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

  it("asks a picture's size and background, and passes them on", async () => {
    create.mockClear();
    dialog.open();
    input().value = "png";
    input().dispatchEvent(new Event("input"));
    document.querySelector<HTMLElement>('#new-format-list li[data-id="png"]')!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    expect(document.getElementById("new-image-opts")!.hidden).toBe(false);
    expect(document.getElementById("new-format-opts")!.hidden).toBe(true);
    (document.getElementById("new-image-size") as HTMLSelectElement).value = "512x512";
    (document.getElementById("new-image-bg") as HTMLSelectElement).value = "transparent";
    document.getElementById("new-create")!.click();
    await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
    expect(create.mock.calls[0]![0]).toMatchObject({ formatId: "png", image: { w: 512, h: 512, transparent: true } });
  });
});
