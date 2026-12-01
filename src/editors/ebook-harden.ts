// foliate-js renders book pages in iframes with allow-scripts (a WebKit workaround), so its
// sandbox does not stop a book's own JavaScript; it expects the host page's CSP to. Each
// HTML page instead gets its own policy, and SVG pages lose their scripts.

export const BOOK_CSP = "script-src 'none'; object-src 'none'; frame-src 'none'; form-action 'none'";
const META = `<meta http-equiv="Content-Security-Policy" content="${BOOK_CSP}"/>`;

/** Puts the CSP meta first in the document head (creating a head when there is none). */
export function addBookCsp(html: string): string {
  const head = /<head(\s[^>]*)?>/i.exec(html);
  if (head) return html.slice(0, head.index + head[0].length) + META + html.slice(head.index + head[0].length);
  const root = /<html(\s[^>]*)?>/i.exec(html);
  if (root) return html.slice(0, root.index + root[0].length) + `<head>${META}</head>` + html.slice(root.index + root[0].length);
  return META + html;
}

/** foliate rewrites src to the book's own files but not srcset (an upstream TODO), and a
 *  srcset still pointing into the book wins over src and loads nothing. */
export function dropSrcset(html: string): string {
  return html.replace(/\s(?:srcset|imagesrcset)\s*=\s*("[^"]*"|'[^']*')/gi, "");
}

/** Drops script elements, on* handlers and javascript: links from an SVG page. */
export function stripSvgScripts(svg: string): string {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  if (doc.querySelector("parsererror")) return '<svg xmlns="http://www.w3.org/2000/svg"/>';
  doc.querySelectorAll("script, foreignObject iframe").forEach((n) => n.remove());
  for (const el of Array.from(doc.querySelectorAll("*"))) {
    for (const a of Array.from(el.attributes)) {
      if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) el.removeAttribute(a.name);
    }
  }
  return new XMLSerializer().serializeToString(doc);
}

interface Section {
  load?: () => string | Promise<string>;
  unload?: () => void;
}

/** Wraps each section's loader so the iframe gets a hardened, image-fixed copy of the page. */
export function hardenSections(sections: Section[] | undefined, urls: Set<string>): void {
  for (const s of sections ?? []) {
    const load = s.load?.bind(s);
    if (!load) continue;
    const unload = s.unload?.bind(s);
    const mine: string[] = [];
    s.load = async () => {
      const url = await load();
      if (!url) return url;
      const blob = await (await fetch(url)).blob();
      const type = blob.type || "application/xhtml+xml";
      let text: string;
      if (/svg/i.test(type)) text = stripSvgScripts(await blob.text());
      else if (/html|xml/i.test(type)) text = addBookCsp(dropSrcset(await blob.text()));
      else return url; // an image spine item
      const out = URL.createObjectURL(new Blob([text], { type }));
      mine.push(out);
      urls.add(out);
      return out;
    };
    s.unload = () => {
      for (const u of mine.splice(0)) URL.revokeObjectURL(u), urls.delete(u);
      unload?.();
    };
  }
}
