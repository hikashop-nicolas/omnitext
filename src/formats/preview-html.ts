import DOMPurify from "dompurify";

// Sanitizes converted Markdown/AsciiDoc HTML for the inline preview, and turns an image whose
// address is an audio or video file into a player, so ![clip](https://x/a.mp4) plays.

const VIDEO = /\.(mp4|m4v|webm|ogv|mov)$/i;
const AUDIO = /\.(mp3|m4a|aac|oga|ogg|opus|wav|flac)$/i;

export function mediaKind(src: string | null): "video" | "audio" | null {
  if (!src) return null;
  const path = src.split(/[?#]/, 1)[0];
  return VIDEO.test(path) ? "video" : AUDIO.test(path) ? "audio" : null;
}

/** GitHub's heading anchor: lower case, punctuation dropped, spaces to dashes, repeats numbered. */
export function headingSlug(text: string, seen: Map<string, number>): string {
  const base = text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
  const n = seen.get(base) ?? 0;
  seen.set(base, n + 1);
  return n ? `${base}-${n}` : base;
}

/** Prefix of the heading ids we add, so a heading can never take an id the app itself uses. */
export const HEADING_ID_PREFIX = "ot-";

export function cleanPreviewHtml(html: string, opts: { headingIds?: boolean } = {}): string {
  const tpl = document.createElement("template"); // inert: nothing loads while we rewrite it
  tpl.innerHTML = DOMPurify.sanitize(html, {
    ADD_TAGS: ["video", "audio", "source", "track"],
    ADD_ATTR: ["controls", "poster", "loop", "muted"],
    FORCE_BODY: true, // keeps a leading <style>; the preview scopes it to the document
    SANITIZE_DOM: false, // keeps ids such as "name": a shadow root cannot clobber the app's globals
  });
  const frag = tpl.content;
  for (const img of Array.from(frag.querySelectorAll("img"))) {
    const kind = mediaKind(img.getAttribute("src"));
    if (!kind) continue;
    const media = frag.ownerDocument!.createElement(kind); // the template's inert document
    media.setAttribute("preload", "none");
    media.setAttribute("src", img.getAttribute("src")!);
    const alt = img.getAttribute("alt");
    if (alt) media.setAttribute("title", alt);
    img.replaceWith(media);
  }
  for (const media of Array.from(frag.querySelectorAll("video, audio"))) {
    // A player never starts by itself, and nothing downloads before the user presses play.
    media.removeAttribute("autoplay");
    media.setAttribute("controls", "");
    media.setAttribute("preload", "none");
    // the serialized markup puts preload first, so the parser never sees a src without it
    const src = media.getAttribute("src");
    if (src !== null) { media.removeAttribute("src"); media.setAttribute("src", src); }
  }
  for (const table of Array.from(frag.querySelectorAll("table"))) {
    // nested tables scroll with their parent; AsciiDoc lays admonitions and some lists out in tables
    if (table.parentElement?.closest("table") || table.closest(".admonitionblock, .colist, .hdlist")) continue;
    const box = frag.ownerDocument!.createElement("div"); // a wide table scrolls, not the whole page
    box.className = "ot-table-scroll";
    table.replaceWith(box);
    box.appendChild(table);
  }
  if (opts.headingIds) {
    // [x](#a-heading) links work as on GitHub; the link handler adds the prefix back
    const seen = new Map<string, number>();
    for (const h of Array.from(frag.querySelectorAll("h1, h2, h3, h4, h5, h6"))) {
      if (!h.id) h.id = HEADING_ID_PREFIX + headingSlug(h.textContent ?? "", seen);
    }
  }
  return tpl.innerHTML;
}
