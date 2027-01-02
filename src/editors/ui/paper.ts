// Print sheets: what an editor hands over when its live surface does not print well.

/** One picture filling a page; a caption (a map's credits) goes below it. */
export async function pictureSheet(src: HTMLCanvasElement | string, caption = ""): Promise<HTMLElement> {
  const sheet = document.createElement("div");
  sheet.className = "ot-paper-picture";
  const img = document.createElement("img");
  img.alt = "";
  img.src = typeof src === "string" ? src : src.toDataURL("image/png");
  await img.decode().catch(() => {}); // printing does not wait for a picture still being read
  sheet.append(img);
  if (caption) {
    const note = document.createElement("div");
    note.textContent = caption;
    sheet.append(note);
  }
  return sheet;
}

/** A plain table, every row in it. */
export function tableSheet(rows: readonly (readonly string[])[]): HTMLElement {
  const table = document.createElement("table");
  table.className = "ot-paper-table";
  const body = table.createTBody();
  for (const cells of rows) {
    const tr = body.insertRow();
    for (const cell of cells) tr.insertCell().textContent = cell;
  }
  return table;
}

/** A page's markup for a locked frame, or the address of one of the app's own blobs. */
export interface PageSource {
  html?: string;
  url?: string;
  /** The user let this page load things from the web. */
  web?: boolean;
  /** Size of a fixed-layout page, in CSS pixels. */
  size?: { width: number; height: number };
}

const local = (url: string, web: boolean): boolean => /^\s*(?:data|blob):/i.test(url) || (web && /^\s*(?:https?:)?\/\//i.test(url));
const ROOT_PX = 16;

/** CSS as the browser read it (so no escaped spelling survives), fetching nothing that is not allowed. */
export function paperCss(css: string, web: boolean, rem = ROOT_PX): string {
  let out = css
    .replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi, (all, a, b, c) => (local(a ?? b ?? c ?? "", web) || /^\s*#/.test(a ?? b ?? c ?? "") ? all : 'url("data:,")'))
    .replace(/(^|[\s,(+>~}])(:root)(?![\w-])/g, "$1html");
  if (!web) out = out.replace(/(?:-webkit-)?image-set\(/gi, "none(");
  if (rem !== ROOT_PX) out = out.replace(/(-?\d*\.?\d+)rem\b/g, (_, n: string) => `${Number(n) * rem}px`);
  return out;
}

function rulesOf(sheet: CSSStyleSheet, fonts: CSSFontFaceRule[]): string {
  let out = "";
  let rules: CSSRuleList;
  try {
    rules = sheet.cssRules;
  } catch {
    return ""; // another site's stylesheet
  }
  for (const rule of Array.from(rules)) {
    const kind = rule.constructor.name;
    if (kind === "CSSFontFaceRule") fonts.push(rule as CSSFontFaceRule);
    else if (kind === "CSSImportRule") {
      const inner = (rule as CSSImportRule).styleSheet;
      if (inner) out += rulesOf(inner, fonts);
    } else if (kind !== "CSSPageRule") out += rule.cssText + "\n";
  }
  const media = sheet.media.mediaText;
  return media ? `@media ${media}{${out}}` : out;
}

const DROP = "script, noscript, iframe, object, embed, frame, frameset, link, meta, base, style, template, audio, animate, set, animateMotion, animateTransform";

/** Takes out of a copied page all that could run or fetch. */
export function cleanPage(root: Element, web: boolean, rem = ROOT_PX): void {
  root.querySelectorAll(DROP).forEach((n) => n.remove());
  for (const el of [root, ...Array.from(root.querySelectorAll("*"))]) {
    for (const { name, value } of Array.from(el.attributes)) {
      const n = name.toLowerCase();
      if (n.startsWith("on") || n === "srcset" || n === "autofocus") el.removeAttribute(name);
      else if (n === "style") el.setAttribute(name, paperCss((el as HTMLElement).style?.cssText ?? "", web, rem));
      else if (n === "href" || n === "xlink:href") {
        const link = /^a$/i.test(el.localName);
        if (!(link ? /^\s*(?:https?:|mailto:)/i.test(value) : local(value, web) || value.startsWith("#"))) el.removeAttribute(name);
      } else if (["src", "poster", "background", "data", "action", "formaction"].includes(n) && !local(value, web)) el.removeAttribute(name);
      else if (/url\(|image-set\(/i.test(value)) el.setAttribute(name, paperCss(value, web, rem));
    }
  }
}

let pageFonts: FontFace[] = [];

/** Fonts a page brings work from the document only, not from a shadow root. Kept until the next print. */
async function useFonts(rules: CSSFontFaceRule[], web: boolean): Promise<void> {
  await Promise.all(rules.map(async ({ style }) => {
    const src = paperCss(style.getPropertyValue("src"), web);
    const family = style.getPropertyValue("font-family").replace(/^["']|["']$/g, "");
    if (!family || !src || src.includes("data:,")) return;
    try {
      const face = new FontFace(family, src, {
        weight: style.getPropertyValue("font-weight") || "normal",
        style: style.getPropertyValue("font-style") || "normal",
        unicodeRange: style.getPropertyValue("unicode-range") || "U+0-10FFFF",
      });
      await face.load();
      document.fonts.add(face);
      pageFonts.push(face);
    } catch {
      /* the next font in the page's list is used */
    }
  }));
}

/**
 * A web page (an HTML file, a mail, a book's chapter) as an element that prints over as many
 * paper pages as it takes. A frame prints only what shows in its box, so the page is read in a
 * locked frame, where nothing runs, and its content and styles are copied to a shadow root.
 */
export async function webSheet(source: PageSource): Promise<HTMLElement> {
  const web = !!source.web;
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin"); // readable from here; no scripts
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = `position:fixed;left:-9999px;top:0;width:${source.size?.width ?? 720}px;height:1000px;border:0;visibility:hidden`;
  const host = document.createElement("div");
  host.className = "ot-paper-web";
  try {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 20_000); // a picture that never arrives
      frame.onload = () => (clearTimeout(timer), resolve());
      if (source.url) frame.src = source.url;
      else frame.srcdoc = source.html ?? "";
      document.body.append(frame);
    });
    const page = frame.contentDocument;
    if (!page?.documentElement) return host;
    const rem = parseFloat(frame.contentWindow!.getComputedStyle(page.documentElement).fontSize) || ROOT_PX;
    const fonts: CSSFontFaceRule[] = [];
    const css = Array.from(page.styleSheets).filter((s) => !s.disabled).map((s) => rulesOf(s, fonts)).join("\n");
    const copy = page.documentElement.cloneNode(true) as Element;
    copy.querySelector("head")?.remove();
    cleanPage(copy, web, rem);
    await useFonts(fonts, web);

    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = `:host{display:block;position:relative;color:#000;font:16px serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}\n${paperCss(css, web, rem)}\n` +
      (source.size ? "html,body{width:100%;height:100%}" : "html,body{height:auto!important;min-height:0!important;max-height:none!important;overflow:visible!important;writing-mode:horizontal-tb!important}") +
      "img,svg,video{max-width:100%;max-height:100vh}pre{white-space:pre-wrap;overflow-wrap:anywhere}";
    shadow.append(style, document.importNode(copy, true));
    if (source.size) {
      const { width, height } = source.size;
      const zoom = Math.min(700 / width, 1000 / height); // a fixed page fits A4 and Letter within the margins
      host.style.cssText = `width:${width}px;height:${height}px;overflow:hidden;zoom:${zoom}`;
    }
    await Promise.all(Array.from(shadow.querySelectorAll("img")).map((i) => (i.src ? i.decode().catch(() => {}) : null)));
  } finally {
    frame.remove();
  }
  return host;
}

/** Starts a new print: the fonts of the page printed before go. */
export function dropPageFonts(): void {
  for (const f of pageFonts) document.fonts.delete(f);
  pageFonts = [];
}
