import { TIKZ_ENVS, tikzSetup } from "../formats/latex-tikz";
import type { TikzReply, TikzRequest } from "./tikz.worker";

// Draws the TikZ pictures the LaTeX preview left boxed, one at a time in a worker. A picture
// tikzkit cannot draw, or that takes too long, stays a box.

const TIMEOUT_MS = 20_000;
let worker: Worker | null = null;
let seq = 0;

function draw(source: string, idPrefix: string): Promise<string> {
  worker ??= new Worker(new URL("./tikz.worker.ts", import.meta.url), { type: "module" });
  const w = worker;
  const id = ++seq;
  return new Promise((resolve) => {
    const done = (svg: string) => {
      clearTimeout(timer);
      w.removeEventListener("message", onMessage);
      resolve(svg);
    };
    const onMessage = (e: MessageEvent<TikzReply>) => {
      if (e.data.id === id) done(e.data.svg);
    };
    const timer = setTimeout(() => {
      w.terminate();
      if (worker === w) worker = null;
      done("");
    }, TIMEOUT_MS);
    w.addEventListener("message", onMessage);
    w.postMessage({ id, source, idPrefix } satisfies TikzRequest);
  });
}

/**
 * Replaces each boxed picture under root with its drawing. Returns the environment names
 * that kept at least one box. Stops early once `alive()` turns false (the preview closed).
 */
export async function drawPictures(root: ParentNode, source: string, alive: () => boolean): Promise<Set<string>> {
  const failed = new Set<string>();
  const boxes = Array.from(root.querySelectorAll<HTMLElement>(".ot-latex-skipped[data-tikz]"));
  for (const [i, box] of boxes.entries()) {
    if (!alive()) break;
    const pic = box.dataset.tikz ?? "";
    const at = source.indexOf(pic);
    const svg = await draw(`${tikzSetup(source, at >= 0 ? at : source.length)}\n${pic}`, `ot-tikz${i}-`);
    const el = svg && alive() ? toElement(svg, box.ownerDocument) : null;
    if (!el) {
      failed.add(box.textContent ?? "");
      continue;
    }
    const wrap = box.ownerDocument.createElement("span");
    wrap.className = "ot-latex-drawing";
    wrap.append(el);
    box.replaceWith(wrap);
  }
  return failed;
}

const SETUP_NAMES = /^\\(usetikzlibrary|usepgfplotslibrary|tikzset|tikzstyle|pgfplotsset|tdplotsetmaincoords)$/;

/** What the preview's "skipped" note still names once the drawings are done. */
export function stillSkipped(skipped: string[], failed: Set<string>): string[] {
  // TikZ setup commands did their job unless a drawing failed
  return skipped.filter((n) => (TIKZ_ENVS.test(n) ? failed.has(n) : SETUP_NAMES.test(n) ? failed.size > 0 : true));
}

const DROP = new Set(["script", "iframe", "object", "embed", "link", "meta", "base", "form", "input", "button", "textarea", "select", "audio", "video", "animate", "set", "animatemotion", "animatetransform", "handler", "listener"]);
const LINK_ATTRS = /^(href|xlink:href|src|action|formaction)$/i;
const SAFE_LINK = /^(#|data:image\/(png|jpeg|gif|webp);)/i;
const REMOTE_URL = /url\(\s*(?!['"]?\s*(#|data:))[^)]*\)/gi;

/** Parses tikzkit's SVG, strips anything active, and moves its fonts to the page. */
export function toElement(svg: string, doc: Document): SVGSVGElement | null {
  const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
  const root = parsed.documentElement;
  if (root.localName !== "svg" || parsed.querySelector("parsererror")) return null;
  // nothing drawn: leave the box
  if (!root.querySelector("path,line,text,circle,rect,polygon,polyline,ellipse,use,foreignObject")) return null;
  for (const el of Array.from(root.querySelectorAll("*"))) {
    if (DROP.has(el.localName.toLowerCase())) {
      el.remove();
      continue;
    }
    for (const a of Array.from(el.attributes)) {
      if (/^on/i.test(a.name) || (LINK_ATTRS.test(a.name) && !SAFE_LINK.test(a.value.trim()))) el.removeAttribute(a.name);
      else if (a.name === "style") {
        const clean = a.value.replace(REMOTE_URL, "none");
        if (clean !== a.value) el.setAttribute("style", clean);
      }
    }
  }
  for (const style of Array.from(root.querySelectorAll("style"))) {
    if (style.classList.contains("tikzkit-default-font-style")) {
      addFonts(style.textContent ?? "", doc);
      style.remove();
    } else style.textContent = (style.textContent ?? "").replace(REMOTE_URL, "none");
  }
  const el = doc.importNode(root, true) as unknown as SVGSVGElement;
  el.removeAttribute("class");
  return el;
}

// tikzkit lays math out with KaTeX, so KaTeX's own fonts (already shipped for the preview's
// math) fit its math exactly; Heros is a Helvetica clone, so the system's Helvetica or Arial.
const KATEX_FONTS = "latexjs/fonts/";
const HELVETICA: Record<string, string> = {
  "normal 400": 'local("Helvetica"), local("Arial"), local("ArialMT"), local("Liberation Sans")',
  "italic 400": 'local("Helvetica Oblique"), local("Arial Italic"), local("Arial-ItalicMT"), local("Liberation Sans Italic")',
  "normal 700": 'local("Helvetica Bold"), local("Arial Bold"), local("Arial-BoldMT"), local("Liberation Sans Bold")',
  "italic 700": 'local("Helvetica Bold Oblique"), local("Arial Bold Italic"), local("Arial-BoldItalicMT"), local("Liberation Sans Bold Italic")',
};
const FONT_FACE = /@font-face\{font-family:([\w-]+);font-style:(\w+);font-weight:(\d+);src:url\('([^']*)'\) format\('(\w+)'\)\}/g;

/** The @font-face rule Omnitext uses for one of tikzkit's, or null to drop it. */
export function fontRule(family: string, style: string, weight: string, url: string, format: string): string | null {
  let src: string | undefined;
  const math = /^TikZKitMath_(\w+)$/.exec(family);
  if (math) {
    const name = math[1] === "AMSCaps" ? "AMS" : math[1];
    const variant = `${weight === "700" ? "Bold" : ""}${style === "italic" ? "Italic" : ""}` || "Regular";
    src = `url("${KATEX_FONTS}KaTeX_${name}-${variant}.woff2") format("woff2")`;
  } else if (family === "TikZKitHeros") {
    src = HELVETICA[`${style} ${weight}`];
  } else if (/^tikzkit\/fonts\/[\w.-]+$/.test(url)) {
    src = `url("${url}") format("${format}")`;
  }
  return src ? `@font-face{font-family:${family};font-style:${style};font-weight:${weight};src:${src}}` : null;
}

// Fonts declared in a shadow root are ignored, so they go to the page, each once.
const added = new Set<string>();
function addFonts(css: string, doc: Document): void {
  let sheet = doc.getElementById("ot-tikz-fonts");
  for (const m of css.matchAll(FONT_FACE)) {
    const key = `${m[1]} ${m[2]} ${m[3]}`;
    if (added.has(key)) continue;
    const rule = fontRule(m[1], m[2], m[3], m[4], m[5]);
    if (!rule) continue;
    added.add(key);
    if (!sheet) {
      sheet = doc.createElement("style");
      sheet.id = "ot-tikz-fonts";
      doc.head.append(sheet);
    }
    sheet.append(rule + "\n");
  }
}
