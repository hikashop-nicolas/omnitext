// The HTML around Quill: it edits a body's content only and writes every space as &nbsp;.

const BODY_OPEN = /<body\b[^>]*>/i;
const BODY_CLOSE = /<\/body\s*>/gi;

/** Where a page's body content starts and ends, or null for a fragment without one. */
function bodyRange(html: string): [number, number] | null {
  const open = BODY_OPEN.exec(html);
  if (!open) return null;
  const start = open.index + open[0].length;
  let end = -1;
  for (const m of html.matchAll(BODY_CLOSE)) if (m.index >= start) end = m.index;
  return end < 0 ? null : [start, end];
}

/** What Quill gets: the body's content, so the head (title, styles, scripts) never becomes text. */
export function bodyOf(html: string): string {
  const r = bodyRange(html);
  return r ? html.slice(r[0], r[1]) : html;
}

/** The edited body put back into the page it came from; everything outside it stays as it was. */
export function spliceBody(original: string, body: string): string {
  const r = bodyRange(original);
  return r ? `${original.slice(0, r[0])}\n${body}\n${original.slice(r[1])}` : body;
}

/**
 * Quill writes every space as &nbsp;. Put ordinary spaces back wherever one renders the same:
 * alternate in a run, and keep &nbsp; at a run's ends next to a tag, where a space could vanish.
 */
export function relaxSpaces(html: string): string {
  return html.replace(/(?:&nbsp;)+/g, (run, at: number) => {
    const n = run.length / 6;
    const afterTag = at === 0 || html[at - 1] === ">";
    const beforeTag = at + run.length >= html.length || html[at + run.length] === "<";
    let out = "";
    for (let i = 0; i < n; i++) {
      const edge = (i === 0 && afterTag) || (i === n - 1 && beforeTag);
      out += i % 2 === 0 && !edge ? " " : "&nbsp;";
    }
    return out;
  });
}
