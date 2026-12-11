import { requestWebPictures } from "../remote-consent";

// Pictures a document pulls from the web (an <img> with an https address, a CSS url()) are held
// back until the user allows those sites: loading one tells the site the reader's address.
// Players and links are left alone, since nothing happens until they are clicked.

const REMOTE = /^\s*(?:https?:)?\/\//i;
const CSS_URL = /url\(\s*['"]?\s*((?:https?:)?\/\/[^'")\s]+)/gi;
const CSS_IMPORT = /@import\s+['"]((?:https?:)?\/\/[^'"]+)/gi;
const CSS_URL_TOKEN = /url\(\s*(['"]?)\s*(?:https?:)?\/\/[^)]*\)/gi;
const CSS_IMPORT_RULE = /@import\s+(?:url\()?\s*['"]?\s*(?:https?:)?\/\/[^;]*;?/gi;
const HAS_CSS_URL = /url\(\s*['"]?\s*(?:https?:)?\/\//i;

/** Attributes that fetch as soon as the element is shown, by element. */
const FETCHING: [string, string[]][] = [
  ["img", ["src", "srcset"]],
  ["picture source", ["srcset"]],
  ["video", ["poster"]],
  ["input", ["src"]],
  ["image, use, feImage", ["href", "xlink:href"]],
  ['link[rel~="stylesheet" i], link[rel~="icon" i]', ["href"]],
];

const HELD = "data-ot-held-";

export function hostOf(url: string): string | null {
  try {
    return new URL(url.trim().startsWith("//") ? "https:" + url.trim() : url.trim()).hostname || null;
  } catch {
    return null;
  }
}

function srcsetHosts(value: string): string[] {
  return value.split(",").map((part) => part.trim().split(/\s+/)[0]).filter((u) => REMOTE.test(u)).map(hostOf).filter((h): h is string => !!h);
}

/** Every web host the pictures of this tree would fetch from, without touching it. */
export function webPictureHosts(root: ParentNode): string[] {
  const hosts = new Set<string>();
  const add = (h: string | null) => { if (h) hosts.add(h); };
  for (const [sel, attrs] of FETCHING) {
    for (const el of Array.from(root.querySelectorAll(sel))) {
      for (const a of attrs) {
        const v = el.getAttribute(a);
        if (!v) continue;
        if (a === "srcset") srcsetHosts(v).forEach(add);
        else if (REMOTE.test(v)) add(hostOf(v));
      }
    }
  }
  for (const el of Array.from(root.querySelectorAll("[style], style"))) {
    const css = el.tagName.toLowerCase() === "style" ? el.textContent ?? "" : el.getAttribute("style") ?? "";
    for (const m of css.matchAll(CSS_URL)) add(hostOf(m[1]));
    for (const m of css.matchAll(CSS_IMPORT)) add(hostOf(m[1]));
  }
  return [...hosts].sort();
}

/** The web hosts of the pictures a Markdown text shows: ![alt](url) and <img src>. */
export function markdownPictureHosts(text: string): string[] {
  const hosts = new Set<string>();
  for (const m of text.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)|<img\b[^>]*\bsrc\s*=\s*["']?([^"'\s>]+)/gi)) {
    const url = m[1] ?? m[2];
    const h = REMOTE.test(url) ? hostOf(url) : null;
    if (h) hosts.add(h);
  }
  return [...hosts].sort();
}

/** A gate for an editor that asks for picture addresses one at a time (Milkdown's image proxy).
 *  The first web picture asks about every site the text uses, in one question. */
export function pictureGate(text: string, doc: string): (url: string) => Promise<boolean> {
  const answers = new Map<string, Promise<boolean>>();
  let first = true;
  return (url) => {
    const host = REMOTE.test(url) ? hostOf(url) : null;
    if (!host) return Promise.resolve(true);
    if (!answers.has(host)) {
      const hosts = first ? [...new Set([...markdownPictureHosts(text), host])].sort() : [host];
      first = false;
      const answer = requestWebPictures(hosts, doc);
      for (const h of hosts) answers.set(h, answer);
    }
    return answers.get(host)!;
  };
}

/** Milkdown's image proxy: answers at once (a local address as is, a web one as a placeholder
 *  naming it), then swaps the real picture in under root once its site is allowed. */
export function heldPictureProxy(text: string, doc: string, root: () => ParentNode | null): (url: string) => string {
  const allowed = pictureGate(text, doc);
  const known = new Set<string>();
  return (url) => {
    const host = REMOTE.test(url) ? hostOf(url) : null;
    if (!host || known.has(host)) return url;
    const held = heldAddress(url);
    void allowed(url).then((ok) => {
      if (!ok) return;
      known.add(host);
      for (const img of Array.from(root()?.querySelectorAll("img") ?? [])) {
        if (img.getAttribute("src") === held) img.setAttribute("src", url);
      }
    });
    return held;
  };
}

/** Shown in place of a web picture that was not allowed. */
export const HELD_PICTURE =
  "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="64" viewBox="0 0 96 64"><rect x="1" y="1" width="94" height="62" rx="6" fill="none" stroke="#8a8f98" stroke-dasharray="4 3"/><path d="M34 42l10-12 8 9 5-6 9 9z" fill="#8a8f98"/><circle cx="58" cy="24" r="4" fill="#8a8f98"/></svg>');

/** A placeholder address that still carries the real one, so a save can put it back. */
export function heldAddress(url: string): string {
  return HELD_PICTURE + "#ot-held=" + encodeURIComponent(url);
}

/** The real address behind a placeholder, or null for any other address. */
export function realAddress(src: string): string | null {
  return src.startsWith(HELD_PICTURE + "#ot-held=") ? decodeURIComponent(src.slice(HELD_PICTURE.length + 9)) : null;
}

/** Puts the real addresses back into HTML written from a tree that held them. */
export function restoreHeldAddresses(html: string): string {
  return html.split(HELD_PICTURE + "#ot-held=").map((part, i) => {
    if (i === 0) return part;
    const end = part.search(/["'\s>]/);
    const enc = end < 0 ? part : part.slice(0, end);
    return decodeURIComponent(enc).replace(/&/g, "&amp;").replace(/"/g, "&quot;") + part.slice(enc.length);
  }).join("");
}

/** For an editor fed HTML text (Quill): swaps web picture addresses for placeholders. */
export function holdHtmlPictures(html: string): { html: string; hosts: string[] } {
  const page = new DOMParser().parseFromString(html, "text/html");
  const hosts = new Set<string>();
  for (const img of Array.from(page.querySelectorAll("img[src]"))) {
    const src = img.getAttribute("src")!;
    const h = REMOTE.test(src) ? hostOf(src) : null;
    if (!h) continue;
    hosts.add(h);
    img.setAttribute("src", heldAddress(src));
  }
  return hosts.size ? { html: page.body.innerHTML, hosts: [...hosts].sort() } : { html, hosts: [] };
}

/** Takes the web addresses off a tree not yet in the page, and returns their hosts. */
export function holdWebPictures(root: ParentNode): string[] {
  const hosts = webPictureHosts(root);
  if (!hosts.length) return hosts;
  for (const [sel, attrs] of FETCHING) {
    for (const el of Array.from(root.querySelectorAll(sel))) {
      for (const a of attrs) {
        const v = el.getAttribute(a);
        if (!v) continue;
        const remote = a === "srcset" ? srcsetHosts(v).length > 0 : REMOTE.test(v);
        if (!remote) continue;
        el.setAttribute(HELD + a.replace(":", "-"), v);
        el.removeAttribute(a);
        el.classList.add("ot-held-picture");
      }
    }
  }
  for (const el of Array.from(root.querySelectorAll("style"))) {
    const css = el.textContent ?? "";
    const held = css.replace(CSS_IMPORT_RULE, "").replace(CSS_URL_TOKEN, "url(data:,)");
    if (held === css) continue;
    el.setAttribute(HELD + "text", css);
    el.textContent = held;
  }
  for (const el of Array.from(root.querySelectorAll("[style]"))) {
    const css = el.getAttribute("style") ?? "";
    if (!HAS_CSS_URL.test(css)) continue;
    el.setAttribute(HELD + "style", css);
    el.removeAttribute("style");
  }
  return hosts;
}

/** Puts back what holdWebPictures took off. */
export function releaseWebPictures(root: ParentNode): void {
  for (const el of Array.from(root.querySelectorAll(`.ot-held-picture, [${HELD}style], [${HELD}text]`))) {
    for (const attr of Array.from(el.attributes)) {
      if (!attr.name.startsWith(HELD)) continue;
      if (attr.name === HELD + "text") {
        el.removeAttribute(attr.name);
        el.textContent = attr.value;
        continue;
      }
      const name = attr.name.slice(HELD.length).replace(/^xlink-/, "xlink:");
      el.removeAttribute(attr.name);
      el.setAttribute(name, attr.value);
    }
    el.classList.remove("ot-held-picture");
  }
}

/** Holds a tree's web pictures, inserts it, and releases them once the user allows the sites. */
export function showWithWebPictures(frag: DocumentFragment, into: HTMLElement, doc: string): void {
  const hosts = holdWebPictures(frag);
  into.append(frag);
  if (!hosts.length) return;
  void requestWebPictures(hosts, doc).then((ok) => { if (ok) releaseWebPictures(into); });
}
