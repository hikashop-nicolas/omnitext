/** Typed in any script: Arabic and Persian digits, full-width forms, and the dashes and commas of other keyboards. */
function plain(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/[\u2010-\u2015\u2212\u301c~]/g, "-")
    .replace(/[,;\u060c\u061b\u3001]/g, ",");
}

/** Spans of 1-based pages from "1, 3, 7-18"; empty text means every page (an empty list), null a text that is no such list. */
export function parsePages(text: string): [from: number, to: number][] | null {
  const list = plain(text).trim();
  if (!list) return [];
  const spans: [number, number][] = [];
  for (const part of list.replace(/\s*-\s*/g, "-").split(/[,\s]+/)) {
    if (!part) continue;
    const m = /^(\d{1,7})(?:-(\d{1,7}))?$/.exec(part);
    if (!m) return null;
    const a = Number(m[1]);
    const b = m[2] === undefined ? a : Number(m[2]);
    if (!a || !b) return null;
    spans.push([Math.min(a, b), Math.max(a, b)]);
  }
  return spans.length ? spans : null;
}

/** The 0-based pages the spans name, in document order, or null when they go past the last page. */
export function pageIndices(spans: readonly (readonly [number, number])[], count: number): number[] | null {
  const pages = new Set<number>();
  for (const [from, to] of spans) {
    if (to > count) return null;
    for (let p = from; p <= to; p++) pages.add(p - 1);
  }
  return [...pages].sort((a, b) => a - b);
}
