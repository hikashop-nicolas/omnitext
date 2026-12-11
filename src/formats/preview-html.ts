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

export function cleanPreviewHtml(html: string): string {
  const tpl = document.createElement("template"); // inert: nothing loads while we rewrite it
  tpl.innerHTML = DOMPurify.sanitize(html, {
    ADD_TAGS: ["video", "audio", "source", "track"],
    ADD_ATTR: ["controls", "poster", "loop", "muted"],
    FORBID_TAGS: ["style"], // a document's stylesheet would restyle the whole app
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
  return tpl.innerHTML;
}
