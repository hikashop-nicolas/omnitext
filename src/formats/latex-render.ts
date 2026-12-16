import { parse, HtmlGenerator } from "latex.js";
import katex from "katex";
import "katex/contrib/mhchem";
import { balanced } from "./latex-tolerant";
import { TEXT_DEFS } from "./latex-compat";

// The LaTeX.js renders the preview uses. KaTeX never throws (throwOnError is off), so math cannot
// cause an error, and it is most of the time a large document takes: the repair attempts skip it
// (draftLatex), and the preview typesets it after the text shows (lazyLatex, then typesetMath).

type MathFn = (this: HtmlGenerator, math: string, display: boolean) => Node;
const realMath = (HtmlGenerator.prototype as unknown as { parseMath: MathFn }).parseMath;

type Macros = Record<string, string>;

// What a macro body needs that only exists in text mode
const TEXT_ONLY = /\\(\(|\)|par\b|normalfont|(bf|it|tt|rm|sf|sc|sl|md|up)(series|shape|family)\b|marginpar|(sub)*section|chapter|hfill|vspace|hspace|begin\{(itemize|enumerate|description|center|flush|quote|tabular|minipage))|\$/;

/** The document's own macros, for KaTeX: LaTeX.js knows them, but hands math to KaTeX as it is. */
export function mathMacros(src: string): Macros {
  const macros: Macros = { ...STAND_INS };
  const re = /\\(?:new|renew|provide)command\*?\s*(?:\{\s*(\\[A-Za-z@]+|\\.)\s*\}|(\\[A-Za-z@]+))\s*(?:\[\s*(\d)\s*\])?\s*(\[)?/g;
  for (let m; (m = re.exec(src)); ) {
    const name = m[1] ?? m[2];
    // an optional argument is beyond KaTeX's macros
    if (m[4]) continue;
    let i = re.lastIndex;
    while (/\s/.test(src[i] ?? "")) i++;
    if (src[i] !== "{") continue;
    const end = balanced(src, i);
    if (end === null) continue;
    const body = src.slice(i + 1, end - 1);
    re.lastIndex = end;
    if (TEXT_DEFS.has(name) || TEXT_ONLY.test(body) || /@/.test(name)) continue;
    macros[name] = body;
  }
  // \def\name#1#2{body}: KaTeX counts the arguments from the body
  const def = /\\[gex]?def\s*(\\[A-Za-z]+)((?:#\d)*)\s*\{/g;
  for (let m; (m = def.exec(src)); ) {
    const end = balanced(src, def.lastIndex - 1);
    if (end === null) continue;
    const body = src.slice(def.lastIndex, end - 1);
    def.lastIndex = end;
    if (!TEXT_DEFS.has(m[1]) && !TEXT_ONLY.test(body)) macros[m[1]] = body;
  }
  // \DeclareMathOperator{\name}{text}, starred for limits under and over
  const op = /\\DeclareMathOperator(\*?)\s*(?:\{\s*(\\[A-Za-z]+)\s*\}|(\\[A-Za-z]+))\s*\{/g;
  for (let m; (m = op.exec(src)); ) {
    const end = balanced(src, op.lastIndex - 1);
    if (end === null) continue;
    macros[m[2] ?? m[3]] = `\\operatorname${m[1]}{${src.slice(op.lastIndex, end - 1)}}`;
    op.lastIndex = end;
  }
  return macros;
}

/** Array column specs as KaTeX reads them: *{n}{cols} spelled out, @{} !{} >{} <{} dropped,
 *  p{} m{} b{} as l. */
export function arraySpecs(math: string): string {
  const head = /\\begin\{(?:array|subarray)\}\s*(?:\[[a-z]\])?\s*\{/g;
  let out = "", from = 0;
  while (head.exec(math)) {
    const open = head.lastIndex - 1;
    const end = balanced(math, open);
    if (end === null) continue;
    let spec = math.slice(open + 1, end - 1);
    for (let n = 0, prev = ""; prev !== spec && n < 5; n++) {
      prev = spec;
      spec = spec.replace(/\*\s*\{?\s*(\d+)\s*\}?\s*(?:\{((?:[^{}]|\{[^{}]*\})*)\}|([a-z|]))/g, (_, k: string, cols?: string, one?: string) => (cols ?? one ?? "").repeat(Math.min(+k, 50)));
    }
    spec = spec.replace(/[@!<>]\s*\{(?:[^{}]|\{[^{}]*\})*\}/g, "").replace(/[pmb]\s*\{[^{}]*\}/g, "l");
    out += math.slice(from, open + 1) + spec + "}";
    from = head.lastIndex = end;
  }
  return out + math.slice(from);
}

// Common package commands KaTeX lacks, close enough; a document's own definitions win
const UNITS: Record<string, string> = {
  second: "s", meter: "m", metre: "m", gram: "g", kilogram: "kg", hour: "h", minute: "min", hertz: "Hz",
  byte: "B", bit: "bit", volt: "V", ampere: "A", watt: "W", joule: "J", newton: "N", pascal: "Pa",
  kelvin: "K", litre: "L", liter: "L", mole: "mol", candela: "cd", ohm: "\\Omega", percent: "\\%",
  degree: "{}^{\\circ}", celsius: "{}^{\\circ}\\mathrm{C}", kilo: "k", mega: "M", giga: "G", tera: "T",
  milli: "m", micro: "\\mu", nano: "n", centi: "c", per: "/", squared: "^2", cubed: "^3",
};
const STAND_INS: Macros = {
  // \ensuremath in math (siunitx's \SI inside $...$) is its argument
  "\\ensuremath": "{#1}",
  "\\mbox": "\\text{#1}",
  "\\mathds": "\\mathbb{#1}",
  "\\nicefrac": "{}^{#1}\\!/\\!{}_{#2}",
  "\\iiiint": "\\int\\!\\!\\!\\iiint",
  "\\qed": "\\quad\\square",
  "\\boxempty": "\\square",
  // siunitx
  "\\num": "#1",
  "\\si": "\\mathrm{#1}",
  "\\unit": "\\mathrm{#1}",
  "\\SI": "#1\\,\\mathrm{#2}",
  "\\qty": "#1\\,\\mathrm{#2}",
  ...Object.fromEntries(Object.entries(UNITS).map(([k, v]) => [`\\${k}`, v])),
};

// Each placeholder's macros, for typesetMath
const placeholderMacros = new WeakMap<Element, Macros>();
const placeholderRefs = new WeakMap<Element, { anchors: Node[]; refs: (Node | undefined)[] }>();

type Lengths = { applyLengthsAndGeometryToDom(el: HTMLElement): void; length(name: string): { px?: number; value: string } };

function withMath(src: string, parseMath: MathFn): DocumentFragment {
  const g = new HtmlGenerator({ hyphenate: false });
  (g as unknown as { parseMath: MathFn }).parseMath = parseMath;
  const frag = parse(src, { generator: g }).domFragment();
  applyLengths(g as unknown as Lengths, frag);
  boxWidths(g as unknown as Lengths, frag);
  return frag;
}

// The lengths the preamble sets (\setlength\parindent...) as CSS variables on the body. The page
// geometry stays out: the preview has its own width.
function applyLengths(g: Lengths, frag: DocumentFragment): void {
  const body = frag.querySelector<HTMLElement>(".body");
  if (!body) return;
  const probe = document.createElement("div");
  g.applyLengthsAndGeometryToDom(probe);
  for (const name of [...probe.style]) {
    if (!/^--(textwidth|margin(left|right|par)width)$/.test(name)) body.style.setProperty(name, probe.style.getPropertyValue(name));
  }
}

// A box of "0.45\\textwidth" takes that share of the preview's column, not of the paper's.
function boxWidths(g: Lengths, frag: DocumentFragment): void {
  const full = parseFloat(g.length("textwidth").value);
  if (!(full > 0)) return;
  for (const box of frag.querySelectorAll<HTMLElement>(".parbox")) {
    if (box.parentElement?.closest(".parbox, table, li, .frame, .multicols")) continue;
    const share = parseFloat(box.style.width) / full;
    // a width in cm hardly ever is a round share
    if (Math.abs(share * 200 - Math.round(share * 200)) < 0.01 && share <= 1) box.style.width = `${+(share * 100).toFixed(1)}%`;
  }
}

export function renderLatex(src: string): DocumentFragment {
  const macros = mathMacros(src);
  return withMath(src, function (source, display) {
    const { math, anchors, refs } = numberAndRefer(this, source);
    const f = document.createDocumentFragment();
    katex.render(arraySpecs(math), f as unknown as HTMLElement, { ...KATEX, displayMode: display, macros: { ...macros } });
    fillRefs(f, refs);
    // the size wrapper LaTeX.js puts around a formula
    const out = realMath.call(this, "", display);
    if (out.nodeType !== 1) return f;
    (out as HTMLElement).replaceChildren(...anchors, f);
    return out;
  });
}

export function draftLatex(src: string): DocumentFragment {
  return withMath(src, () => document.createTextNode(""));
}

/** Like renderLatex, with each formula left as a placeholder holding its source, for typesetMath. */
export function lazyLatex(src: string): DocumentFragment {
  const macros = mathMacros(src);
  return withMath(src, function (source, display) {
    // numbered and referred to now, in document order; drawn later
    const { math, anchors, refs } = numberAndRefer(this, source);
    // the real wrapper (a font size, if any) around an empty formula
    const out = realMath.call(this, "", display);
    const box = out.nodeType === 1 ? (out as HTMLElement) : document.createElement("span");
    if (box !== out) box.append(out);
    box.dataset.otTex = math;
    placeholderMacros.set(box, macros);
    if (anchors.length || refs.length) placeholderRefs.set(box, { anchors, refs });
    box.prepend(...anchors);
    if (display) box.dataset.otDisplay = "";
    return box;
  });
}

/** Typesets the placeholders of lazyLatex, a slice at a time so the page stays responsive. */
export async function typesetMath(root: ParentNode, alive: () => boolean = () => true): Promise<void> {
  const boxes = [...root.querySelectorAll<HTMLElement>("[data-ot-tex]")];
  let slice = performance.now();
  for (const box of boxes) {
    if (performance.now() - slice > 40) {
      await new Promise((ok) => setTimeout(ok, 0));
      if (!alive()) return;
      slice = performance.now();
    }
    const macros = { ...placeholderMacros.get(box) };
    katex.render(arraySpecs(box.dataset.otTex ?? ""), box, { ...KATEX, displayMode: "otDisplay" in box.dataset, macros });
    const extra = placeholderRefs.get(box);
    if (extra) {
      fillRefs(box, extra.refs);
      box.prepend(...extra.anchors);
    }
    delete box.dataset.otTex;
    delete box.dataset.otDisplay;
  }
}

// \htmlData carries a reference's place through KaTeX, and nothing else is trusted
const KATEX = {
  throwOnError: false,
  trust: (c: { command: string }) => c.command === "\\htmlData",
  strict: (code: string) => (code === "htmlExtension" ? "ignore" : "warn"),
};

type Gen = {
  stepCounter(name: string): void;
  refCounter(name: string): Node;
  hasCounter?(name: string): boolean;
  setLabel(key: string): void;
  ref(key: string): Node | undefined;
  _labels: Map<string, unknown>;
  _refs: Map<string, Node[]>;
  _define(labels: Map<string, unknown>, refs: Map<string, Node[]>, key: string, value: { id: string; label: Node }): void;
  _stack: { top: { currentlabel?: { label?: Node } } };
};
let tagSeq = 0;

/** The formula with its row marks as \tag{number}, each label set as LaTeX.js would, and each
 *  \ref a placeholder for LaTeX.js's live reference; the anchors the labels link to. */
function numberAndRefer(gen: HtmlGenerator, source: string): { math: string; anchors: Node[]; refs: (Node | undefined)[] } {
  const g = gen as unknown as Gen;
  const anchors: Node[] = [], refs: (Node | undefined)[] = [];
  let math = source.replace(/\\otEq\s*\{([^{}]*)\}|\\otTag(\*?)\s*\{([^{}]*)\}\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g,
    (_, eqKey?: string, star?: string, tagKey?: string, tagText?: string) => {
      if (eqKey !== undefined) {
        try {
          g.stepCounter("equation");
          anchors.push(g.refCounter("equation"));
        } catch {
          return "";
        }
        if (eqKey && !g._labels.has(eqKey)) g.setLabel(eqKey);
        return `\\tag{${g._stack.top.currentlabel?.label?.textContent ?? ""}}`;
      }
      if (tagKey && !g._labels.has(tagKey)) {
        const a = document.createElement("a");
        a.id = `ot-tag-${++tagSeq}`;
        anchors.push(a);
        const label = document.createElement("span");
        katex.render(`\\text{${tagText}}`, label, { throwOnError: false });
        g._define(g._labels, g._refs, tagKey, { id: a.id, label });
      }
      return `\\tag${star}{${tagText}}`;
    });
  math = math.replace(/\\label\s*\{[^{}]*\}/g, "").replace(/\\(eq)?ref\s*\{([^{}]*)\}/g, (_, eq?: string, key?: string) => {
    refs.push(g.ref(key!.trim()));
    const box = `\\htmlData{otref=${refs.length - 1}}{\\text{??}}`;
    return eq ? `(${box})` : box;
  });
  return { math, anchors, refs };
}

// Puts each reference where KaTeX drew its ?? placeholder
function fillRefs(root: ParentNode, refs: (Node | undefined)[]): void {
  for (const el of Array.from(root.querySelectorAll<HTMLElement>("[data-otref]"))) {
    const ref = refs[Number(el.dataset.otref)];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      if (ref && t.nodeValue === "??") {
        t.parentNode!.replaceChild(ref, t);
        break;
      }
    }
  }
}
