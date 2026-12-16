// The reader's text size, for books that fix their own sizes: scaling the page's root only moves
// text sized in em, rem or %, so every absolute size in the book is made a multiple of a variable.

const SCALE = "var(--ot-text-size, 1)";
// The browser's keyword sizes, in px at its usual 16.
const KEYWORDS: Record<string, number> = { "xx-small": 9, "x-small": 10, small: 13, medium: 16, large: 18, "x-large": 24, "xx-large": 32, "xxx-large": 48 };
const FONT_TAG = [10, 13, 16, 18, 24, 32, 48]; // <font size=1..7>

/** The book-page CSS that sets the size. The root waits for its own size to be read (scaleBookText). */
export function textSizeCss(pct: number): string {
  return `html { --ot-text-size: ${pct / 100}; } html[style*="--ot-root-size"] { font-size: calc(var(--ot-root-size) * ${SCALE}) !important; }`;
}

/** An absolute CSS size as a multiple of the reader's, or null for one that follows its parent already. */
export function scaledSize(value: string): string | null {
  const v = value.trim().toLowerCase();
  if (v in KEYWORDS) return `calc(${KEYWORDS[v]}px * ${SCALE})`;
  return /^\d*\.?\d+(px|pt|pc|in|cm|mm|q)$/.test(v) && parseFloat(v) > 0 ? `calc(${v} * ${SCALE})` : null;
}

function scaleStyle(style: CSSStyleDeclaration): void {
  for (const prop of ["font-size", "line-height"]) {
    const to = scaledSize(style.getPropertyValue(prop));
    if (to) style.setProperty(prop, to, style.getPropertyPriority(prop));
  }
}

function scaleRules(sheet: { cssRules: CSSRuleList }): void {
  let rules: CSSRuleList;
  try {
    rules = sheet.cssRules;
  } catch {
    return; // a sheet from elsewhere cannot be read
  }
  for (const rule of Array.from(rules)) {
    const r = rule as CSSStyleRule & CSSImportRule & CSSGroupingRule;
    if (r.style) scaleStyle(r.style);
    if (r.styleSheet) scaleRules(r.styleSheet);
    if (r.cssRules) scaleRules(r);
  }
}

/** Ties a loaded page's text sizes to the reader's. */
export function scaleBookText(doc: Document): void {
  const root = doc.documentElement;
  const own = doc.defaultView?.getComputedStyle(root).fontSize;
  for (const sheet of Array.from(doc.styleSheets)) scaleRules(sheet);
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>("[style]"))) if (el.style) scaleStyle(el.style);
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>("font[size]"))) {
    const size = el.getAttribute("size")!.trim();
    const n = /^[+-]/.test(size) ? 3 + parseInt(size, 10) : parseInt(size, 10);
    if (n && !el.style.fontSize) el.style.fontSize = scaledSize(`${FONT_TAG[Math.min(7, Math.max(1, n)) - 1]}px`)!;
  }
  if (own) root.style.setProperty("--ot-root-size", own);
}
