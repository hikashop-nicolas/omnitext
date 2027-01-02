// @vitest-environment jsdom
import { PDFDocument } from "pdf-lib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { exportPdf, pickPages, trimPages } from "./export-pdf";

/** A PDF whose page n is 100 + n points wide, so a page can be told from its size. */
async function pdf(count: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= count; i++) doc.addPage([100 + i, 200]);
  return doc.save();
}
const pagesOf = async (bytes: Uint8Array): Promise<number[]> => (await PDFDocument.load(bytes)).getPages().map((p) => p.getWidth() - 100);

describe("pickPages", () => {
  it("keeps the chosen pages in order", async () => {
    const r = await pickPages(await pdf(20), [[7, 9], [1, 1], [3, 3]]);
    expect("bytes" in r && (await pagesOf(r.bytes))).toEqual([1, 3, 7, 8, 9]);
  });

  it("says how many pages there are when one is past the end", async () => {
    expect(await pickPages(await pdf(5), [[2, 2], [99, 99]])).toEqual({ total: 5 });
  });
});

describe("trimPages", () => {
  it("cuts the foot of every page", async () => {
    const doc = await PDFDocument.load(await trimPages(await pdf(2), 24));
    expect(doc.getPages().map((p) => p.getMediaBox())).toEqual([{ x: 0, y: 18, width: 101, height: 182 }, { x: 0, y: 18, width: 102, height: 182 }]);
  });
});

describe("exportPdf", () => {
  let root: HTMLElement;
  beforeEach(() => {
    document.body.replaceChildren((root = document.createElement("div")));
  });
  const answer = (pages: string, orientation?: string): void => {
    root.querySelector("input")!.value = pages;
    if (orientation) root.querySelector("select")!.value = orientation;
    root.querySelector<HTMLButtonElement>("button.primary")!.click();
  };

  it("asks again when a page does not exist, without printing twice", async () => {
    const bytes = await pdf(3);
    const printed = vi.fn(async () => bytes);
    const out = exportPdf(root, { printed }, false);
    answer("two");
    expect(root.querySelector("[role=alert]")!.textContent).not.toBe("");
    answer("2, 9", "landscape");
    await vi.waitFor(() => expect(root.querySelector("[role=alert]")?.textContent).toContain("3"));
    expect(root.querySelector("input")!.value).toBe("2, 9");
    answer("2-3");
    expect(await pagesOf((await out)!)).toEqual([2, 3]);
    expect(printed.mock.calls).toEqual([[true]]);
  });

  it("uses the document's own PDF, offers no orientation for it, and takes empty as every page", async () => {
    const bytes = await pdf(4);
    const printed = vi.fn();
    const out = exportPdf(root, { own: async () => bytes, printed }, true);
    expect(root.querySelector("select")).toBeNull();
    answer("");
    expect(await out).toBe(bytes);
    expect(printed).not.toHaveBeenCalled();
  });

  it("gives nothing when dismissed", async () => {
    const out = exportPdf(root, { printed: vi.fn() }, false);
    root.querySelector<HTMLButtonElement>("button:not(.primary)")!.click();
    expect(await out).toBeNull();
  });
});
