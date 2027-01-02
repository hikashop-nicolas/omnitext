import { pageIndices, parsePages } from "../core/page-range";
import { formDialog } from "../editors/ui/dialogs";
import { t } from "../i18n";

export interface PdfSource {
  /** The document's own PDF; null when the person backed out, undefined when it has none. */
  own?(): Promise<Uint8Array | null | undefined>;
  /** What printing the document gives, on paper of that orientation. */
  printed(landscape: boolean): Promise<Uint8Array>;
}

/** The chosen pages of a PDF as a PDF of their own, or null when it has fewer pages than that. */
export async function pickPages(bytes: Uint8Array, spans: [number, number][]): Promise<{ bytes: Uint8Array } | { total: number }> {
  const { PDFDocument } = await import("pdf-lib");
  const from = await PDFDocument.load(bytes, { updateMetadata: false });
  const total = from.getPageCount();
  const pages = pageIndices(spans, total);
  if (!pages) return { total };
  if (pages.length === total) return { bytes };
  const to = await PDFDocument.create();
  for (const page of await to.copyPages(from, pages)) to.addPage(page);
  const title = from.getTitle();
  if (title) to.setTitle(title);
  return { bytes: await to.save() };
}

/** Cuts the gap between two pages off the foot of each one; `trim` in CSS pixels. */
export async function trimPages(bytes: Uint8Array, trim: number): Promise<Uint8Array> {
  if (trim < 1) return bytes;
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const cut = trim * 0.75;
  for (const page of doc.getPages()) {
    const box = page.getMediaBox();
    page.setMediaBox(box.x, box.y + cut, box.width, box.height - cut);
  }
  return doc.save();
}

/** Asks which pages, then makes the PDF. Null when dismissed. */
export async function exportPdf(root: HTMLElement, source: PdfSource, fixedPaper: boolean): Promise<Uint8Array | null> {
  let pages = "";
  let orientation = "portrait";
  let problem: string | undefined;
  const made = new Map<string, Uint8Array>();
  for (;;) {
    const values = await formDialog(root, {
      title: t("app.exportAs", { format: "PDF" }),
      ok: t("pim.ok"),
      cancel: t("pim.cancel"),
      fields: [
        { key: "pages", label: t("app.pdfPages"), kind: "text", value: pages, placeholder: "1, 3, 7-18" },
        ...(fixedPaper ? [] : [{
          key: "orientation", label: t("app.orientation"), kind: "select" as const, value: orientation,
          options: [["portrait", t("app.orientationPortrait")], ["landscape", t("app.orientationLandscape")]] as [string, string][],
        }]),
      ],
      problem,
      validate: (v) => (parsePages(String(v.pages)) ? null : t("app.pdfPagesInvalid")),
    });
    if (!values) return null;
    pages = String(values.pages);
    orientation = String(values.orientation ?? orientation);
    let bytes = made.get(orientation);
    if (!bytes) {
      const own = await source.own?.();
      if (own === null) return null;
      bytes = own ?? (await source.printed(orientation === "landscape"));
      made.set(orientation, bytes);
    }
    const spans = parsePages(pages)!;
    if (!spans.length) return bytes;
    const picked = await pickPages(bytes, spans);
    if ("bytes" in picked) return picked.bytes;
    problem = t("app.pdfPagesBeyond", { total: String(picked.total) });
  }
}
