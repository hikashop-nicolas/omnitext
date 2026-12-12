import { chemfigSvg } from "./chemfig";
import { balanced } from "./latex-tolerant";

// Chemistry in the LaTeX preview: chemfig molecules become drawings (marks the preview shows as
// SVG), its reaction schemes KaTeX arrows, and mhchem/chemmacros formulas (\ce, \ch) KaTeX's mhchem.

export interface ChemMark {
  label: string;
  svg: string;
  /** \chemname's caption, as plain text. */
  name?: string;
}

const SETUP = /\\(setchemfig|setatomsep|setcrambond|setbondoffset|setdoublesep|setangleincrement|setnodestyle|setbondstyle|setlewis|setlewisdist|enablebondjoin|disablebondjoin|chemmove|definesubmol|resetchemfig)(?![A-Za-z@])/;

/** text with its chemistry replaced; mark stores a drawing and returns the token standing for it. */
export function chemistry(text: string, mark: (m: ChemMark) => string): string {
  const chemfig = /\\chemfig(?![A-Za-z@])/.test(text);
  const formulas = /\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\b(mhchem|chemmacros|chemformula)\b/.test(text);
  if (!chemfig && !formulas) return text;
  let out = text;
  if (chemfig) {
    const begin = /\\begin\s*\{document\}/.exec(out);
    let sep = 3;
    const setSep = /\\setatomsep\s*\{\s*([\d.]+)\s*em\s*\}|atom\s+sep\s*=\s*([\d.]+)\s*em/.exec(out);
    if (setSep) sep = Number(setSep[1] ?? setSep[2]) || 3;
    const px = Math.max(14, Math.min(48, sep * 12));
    out = submols(out);
    out = replaceCommand(out, "chemname", begin?.index ?? 0, (args) => {
      const inner = /^\s*\\chemfig\s*\*?\s*(?:\[[^\]]*\])?\s*\{([\s\S]*)\}\s*$/.exec(args[0]);
      if (!inner) return null;
      return mark({ label: "chemfig", svg: chemfigSvg(inner[1], px), name: plain(args[1]) });
    }, 2, true);
    out = replaceCommand(out, "chemfig", begin?.index ?? 0, (args) => mark({ label: "chemfig", svg: chemfigSvg(args[0], px) }), 1, false);
    out = schemes(out);
    out = out.replace(/\\(lewis|Lewis)\s*\{[^{},]*,([^{}]*)\}/g, "$2");
    // the setup commands and their arguments
    for (let m; (m = SETUP.exec(out)); ) {
      let j = m.index + m[0].length;
      while (j < out.length && /[\s*]/.test(out[j])) j++;
      while (out[j] === "{" || out[j] === "[") {
        const k = balanced(out, j);
        if (k === null) break;
        j = k;
        while (out[j] === " ") j++;
      }
      out = out.slice(0, m.index) + out.slice(j);
    }
  }
  if (formulas || /\\(ce|ch)\s*\{/.test(out)) out = formulasAsMath(out);
  return out;
}

// \definesubmol{x}{code}: !x in a molecule is that code
function submols(text: string): string {
  const defs = new Map<string, string>();
  for (const m of text.matchAll(/\\definesubmol\s*(?:\{\s*(\\?[A-Za-z0-9]+)\s*\}|(\\[A-Za-z]+))\s*(?:\[[^\]]*\])?\s*\{/g)) {
    const at = m.index + m[0].length - 1;
    const end = balanced(text, at);
    if (end !== null) defs.set(m[1] ?? m[2], text.slice(at + 1, end - 1));
  }
  if (!defs.size) return text;
  let out = text;
  for (let k = 0; k < 3; k++) {
    out = out.replace(/!(?:\{(\\?[A-Za-z0-9]+)\}|(\\[A-Za-z]+|[A-Za-z0-9]+))/g, (all, a?: string, b?: string) => defs.get(a ?? b ?? "") ?? all);
  }
  return out;
}

// Each \name{...}{...} (and \name*, \name[opt]) in the body, through what make returns
function replaceCommand(text: string, name: string, from: number, make: (args: string[]) => string | null, count: number, optAfter: boolean): string {
  const re = new RegExp(`\\\\${name}(?![A-Za-z@])`, "g");
  let out = text;
  re.lastIndex = from;
  for (let m; (m = re.exec(out)); ) {
    let j = m.index + m[0].length;
    const skip = () => { while (out[j] === " " || out[j] === "\n") j++; };
    skip();
    if (out[j] === "*") j++;
    skip();
    if (!optAfter && out[j] === "[") j = balanced(out, j) ?? j;
    if (optAfter && out[j] === "[") j = balanced(out, j) ?? j;
    const args: string[] = [];
    for (let a = 0; a < count; a++) {
      skip();
      if (out[j] !== "{") break;
      const k = balanced(out, j);
      if (k === null) break;
      args.push(out.slice(j + 1, k - 1));
      j = k;
    }
    if (args.length < count) continue;
    const rep = make(args);
    if (rep === null) continue;
    out = out.slice(0, m.index) + rep + out.slice(j);
    re.lastIndex = m.index + rep.length;
  }
  return out;
}

// \chemname's caption: what it reads as, without commands
function plain(s: string): string {
  return s.replace(/\\\\/g, " ").replace(/\\[A-Za-z]+\*?/g, "").replace(/[{}$]/g, "").replace(/\s+/g, " ").trim();
}

const ARROWS: [RegExp, string][] = [
  [/^<=>>|^<<=>|^<=>/, "\\xrightleftharpoons"],
  [/^<->/, "\\xleftrightarrow"],
  [/^<-/, "\\xleftarrow"],
  [/^=>/, "\\xRightarrow"],
  [/^-\/>/, "\\xrightarrow"],
  [/^->/, "\\xrightarrow"],
];

// \schemestart ... \arrow{->[above][below]} ... \+ ... \schemestop as text and KaTeX arrows
function schemes(text: string): string {
  let out = text.replace(/\\(schemestart|schemestop)(?![A-Za-z@])/g, " ");
  out = out.replace(/\\subscheme\s*(?:\[[^\]]*\])?\s*\{/g, "{");
  out = out.replace(/\\chemsign\s*(?:\[[^\]]*\])?\s*\{?\s*\+\s*\}?|\\\+(?:\s*\{[^{}]*\})?/g, " $+$ ");
  const re = /\\arrow(?![A-Za-z@])/g;
  for (let m; (m = re.exec(out)); ) {
    let j = m.index + m[0].length;
    let spec = "->";
    while (out[j] === " ") j++;
    if (out[j] === "(") {
      const k = out.indexOf(")", j);
      if (k > 0) j = k + 1;
      while (out[j] === " ") j++;
    }
    if (out[j] === "{") {
      const k = balanced(out, j);
      if (k !== null) {
        spec = out.slice(j + 1, k - 1).trim() || "->";
        j = k;
      }
    }
    // [angle,length,...] after the arrow places it: not shown
    while (out[j] === "[") {
      const k = balanced(out, j);
      if (k === null) break;
      j = k;
    }
    const rep = ` ${arrowMath(spec)} `;
    out = out.slice(0, m.index) + rep + out.slice(j);
    re.lastIndex = m.index + rep.length;
  }
  return out;
}

function arrowMath(spec: string): string {
  let cmd = "\\xrightarrow", rest = spec;
  for (const [re, c] of ARROWS) {
    const m = re.exec(spec);
    if (m) {
      cmd = c;
      rest = spec.slice(m[0].length);
      break;
    }
  }
  const labels: string[] = [];
  for (let j = 0; rest[j] === "[" && labels.length < 2; ) {
    const k = balanced(rest, j);
    if (k === null) break;
    labels.push(rest.slice(j + 1, k - 1));
    j = k;
  }
  const above = mathLabel(labels[0] ?? ""), below = mathLabel(labels[1] ?? "");
  return `$${cmd}${below ? `[${below}]` : ""}{${above || "\\quad"}}$`;
}

// a label for KaTeX: $...$ parts as math, the rest as text
function mathLabel(s: string): string {
  const t = s.replace(/^\s*\*\d\s*/, "").replace(/\\chemfig\b/g, "").trim();
  if (!t) return "";
  // $...$ and \ce{...} are math already
  return t.split(/(\$[^$]*\$|\\c[eh]\s*\{[^{}]*\})/).filter((p) => p.trim()).map((p) =>
    p.startsWith("$") ? p.slice(1, -1) : p.startsWith("\\c") ? p.replace(/^\\ch/, "\\ce") : `\\text{${p.replace(/[{}\\]/g, "")}}`).join("");
}

// \ce{...} and \ch{...}: mhchem in KaTeX; in text they become inline math
function formulasAsMath(text: string): string {
  let out = "";
  let math: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\\" && /^\\(ce|ch)\s*\{/.test(text.slice(i, i + 6)) && !/[A-Za-z@]/.test(text[i + 3] ?? "")) {
      const open = text.indexOf("{", i);
      const end = balanced(text, open);
      if (end !== null) {
        const body = `\\ce{${text.slice(open + 1, end - 1)}}`;
        out += math ? body : `$${body}$`;
        i = end - 1;
        continue;
      }
    }
    if (c === "\\") {
      const two = text.slice(i, i + 2);
      if (two === "\\(" || two === "\\[") math = two;
      else if ((two === "\\)" && math === "\\(") || (two === "\\]" && math === "\\[")) math = null;
      out += two;
      i++;
      continue;
    }
    if (c === "%") {
      const nl = text.indexOf("\n", i);
      const e = nl < 0 ? text.length : nl;
      out += text.slice(i, e);
      i = e - 1;
      continue;
    }
    if (c === "$") {
      if (math === "$") math = null;
      else if (!math) math = "$";
    }
    out += c;
  }
  return out;
}
