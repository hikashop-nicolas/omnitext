// siunitx for the LaTeX preview: \SI, \si, \qty, \unit, \num, the ranges and \ang become math that
// works in text (through \ensuremath) and inside math (KaTeX has \ensuremath).

const PREFIXES: Record<string, string> = {
  quecto: "q", ronto: "r", yocto: "y", zepto: "z", atto: "a", femto: "f", pico: "p", nano: "n", micro: "\\mu ",
  milli: "m", centi: "c", deci: "d", deca: "da", deka: "da", hecto: "h", kilo: "k", mega: "M", giga: "G",
  tera: "T", peta: "P", exa: "E", zetta: "Z", yotta: "Y", ronna: "R", quetta: "Q",
  kibi: "Ki", mebi: "Mi", gibi: "Gi", tebi: "Ti", pebi: "Pi", exbi: "Ei", zebi: "Zi", yobi: "Yi",
};

const UNITS: Record<string, string> = {
  EUR: "\\text{€}", metre: "m", meter: "m", second: "s", kilogram: "kg", gram: "g", ampere: "A", kelvin: "K", mole: "mol",
  candela: "cd", hertz: "Hz", newton: "N", pascal: "Pa", joule: "J", watt: "W", coulomb: "C", volt: "V",
  farad: "F", ohm: "\\Omega", siemens: "S", weber: "Wb", tesla: "T", henry: "H", lumen: "lm", lux: "lx",
  becquerel: "Bq", gray: "Gy", sievert: "Sv", katal: "kat", radian: "rad", steradian: "sr",
  degreeCelsius: "{}^{\\circ}\\mathrm{C}", celsius: "{}^{\\circ}\\mathrm{C}", minute: "min", hour: "h",
  day: "d", degree: "{}^{\\circ}", arcminute: "'", arcsecond: "''", hectare: "ha", litre: "L", liter: "L",
  tonne: "t", electronvolt: "eV", dalton: "Da", astronomicalunit: "au", neper: "Np", bel: "B", decibel: "dB",
  bit: "bit", byte: "B", percent: "\\%", bar: "bar", angstrom: "\\mathring{A}", barn: "b", knot: "kn",
  mmHg: "mmHg", nauticalmile: "M", clight: "c", elementarycharge: "e", atomicmassunit: "u",
};

const POWERS: Record<string, number> = { square: 2, squared: 2, cubic: 3, cubed: 3 };

// The group starting at j ("{" or "["), as [content, end], or null.
function group(text: string, j: number): [string, number] | null {
  const open = text[j], close = open === "{" ? "}" : "]";
  let depth = 0;
  for (let i = j; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return [text.slice(j + 1, i), i + 1];
  }
  return null;
}

const skipSpace = (text: string, i: number) => { while (/\s/.test(text[i] ?? "")) i++; return i; };

/** A number of siunitx as math: 1.5e3 becomes 1.5 \times 10^{3}, +- becomes \pm. */
export function siNumber(n: string): string {
  return n.trim()
    .replace(/\+-/g, "\\pm ")
    .replace(/([0-9.,]+)\s*[eE]\s*([-+]?\d+)/g, (_, m: string, e: string) => `${m}\\times 10^{${e.replace(/^\+/, "")}}`)
    .replace(/^[eE]\s*([-+]?\d+)$/, (_, e: string) => `10^{${e.replace(/^\+/, "")}}`)
    .replace(/(\d)\s*[xX*]\s*(?=\d)/g, "$1\\times ")
    .replace(/,/g, "{,}");
}

/** A unit of siunitx as math: macros (\kilo\metre\per\second\squared) or literal text (km/h). */
export function siUnit(u: string, own: Map<string, string> = new Map()): string {
  if (!/\\[A-Za-z]/.test(u)) {
    // a literal unit: letters upright, the rest as written
    return u.trim().replace(/~/g, "\\,").replace(/\./g, "\\,").replace(/µ|μ/g, "\\mu ")
      .replace(/[A-Za-z]+/g, (w) => `\\mathrm{${w}}`).replace(/\^\s*\\mathrm\{([^}]*)\}/g, "^{$1}");
  }
  const parts: string[] = [];
  let prefix = "", per = false, pre = 0;
  const re = /\\([A-Za-z]+)\s*(?:\{([^{}]*)\})?|\^\s*(\{[^{}]*\}|-?\d+)|([^\\\s^]+)/g;
  for (let m; (m = re.exec(u)); ) {
    const name = m[1];
    // a literal power or slash between unit macros: \metre/\second^2
    if (m[3] !== undefined) { parts.push(`${parts.pop() ?? ""}^{${m[3].replace(/^\{|\}$/g, "")}}`); continue; }
    if (!name) { parts.push(m[4] === "/" ? "/" : `\\mathrm{${m[4]}}`); continue; }
    if (name === "per") { per = true; continue; }
    if (name in POWERS && (name === "square" || name === "cubic")) { pre = POWERS[name]; continue; }
    if (name in POWERS || name === "tothe" || name === "raiseto") {
      const p = name in POWERS ? POWERS[name] : Number(m[2] ?? 1);
      const last = parts.pop();
      // \per\metre\squared is m^{-2}
      if (last !== undefined) parts.push(last.endsWith("^{-1}") ? `${last.slice(0, -5)}^{${-p}}` : `${last}^{${p}}`);
      continue;
    }
    if (name === "of" && m[2] !== undefined) { parts.push(`${parts.pop() ?? ""}_{\\mathrm{${m[2]}}}`); continue; }
    if (name in PREFIXES) { prefix += PREFIXES[name]; continue; }
    if (name === "highlight" || name === "cancel") continue;
    // a unit of \DeclareSIUnit, or a macro of the document (\Flaeche holding a number) as it is
    if (own.has(name)) { const v = own.get(name)!; parts.push(v ? siUnit(v, new Map([...own].filter(([k]) => k !== name))) : `\\${name}`); continue; }
    const unit = UNITS[name] ?? name;
    // symbols that are math already keep the prefix apart
    let s = /^[{\\']/.test(unit) ? (prefix ? `\\mathrm{${prefix.trim()}}` : "") + unit : `\\mathrm{${prefix}${unit}}`;
    const power = (per ? -1 : 1) * (pre || 1);
    if (power !== 1) s += `^{${power}}`;
    parts.push(s);
    prefix = ""; per = false; pre = 0;
  }
  return parts.join("\\,").replace(/\\,\/\\,/g, "/");
}

const math = (s: string) => `\\ensuremath{${s}}`;

/** Rewrites the siunitx commands of a document that loads siunitx (and does not define them). */
export function siunitx(text: string): string {
  if (!/\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\bsiunitx\b/.test(text)) return text;
  // units of \DeclareSIUnit by name, and the document's own macros (empty: kept as macros)
  const own = new Map<string, string>();
  for (const d of text.matchAll(/\\(?:newcommand|providecommand|renewcommand|def)\*?\s*\{?\\([A-Za-z]+)/g)) own.set(d[1], "");
  for (const d of text.matchAll(/\\DeclareSIUnit\s*(?:\[[^\]]*\])?\s*\{?\\([A-Za-z]+)\}?\s*\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g)) own.set(d[1], d[2]);
  const unitOf = (u: string) => siUnit(u, own);
  const re = /\\(SIrange|numrange|qtyrange|SIlist|numlist|qtylist|SI|qty|si|unit|num|ang|sisetup|DeclareSIUnit)(?![A-Za-z@])/g;
  let out = "", last = 0;
  for (let m; (m = re.exec(text)); ) {
    if (text[m.index - 1] === "\\") continue;
    const name = m[1];
    let i = skipSpace(text, re.lastIndex);
    if (text[i] === "[") { const o = group(text, i); if (!o) continue; i = skipSpace(text, o[1]); }
    const count = { SI: 2, qty: 2, si: 1, unit: 1, num: 1, ang: 1, sisetup: 1, SIrange: 3, qtyrange: 3, numrange: 2,
      SIlist: 2, qtylist: 2, numlist: 1, DeclareSIUnit: 2 }[name]!;
    const args: string[] = [];
    if (name === "DeclareSIUnit" && text[i] === "\\") {
      const n = /^\\[A-Za-z]+/.exec(text.slice(i));
      if (!n) continue;
      args.push(n[0]); i = skipSpace(text, i + n[0].length);
    }
    while (args.length < count && text[i] === "{") {
      const g = group(text, i);
      if (!g) break;
      args.push(g[0]); i = skipSpace(text, g[1]);
    }
    if (args.length < count) continue;
    // \si{19}{\metre^2}: a number then a unit, as \SI means
    let si2 = false;
    if ((name === "si" || name === "unit") && text[i] === "{" && /^\s*\\([A-Za-z]+)/.test(text.slice(i + 1))) {
      const first = /^\s*\\([A-Za-z]+)/.exec(text.slice(i + 1))![1];
      const g = group(text, i);
      if (g && (first in UNITS || first in PREFIXES || first === "per" || first === "square" || first === "cubic")) { args.push(g[0]); i = skipSpace(text, g[1]); si2 = true; }
    }
    // only the trailing space after the last argument stays
    const end = i - (/\s/.test(text[i - 1] ?? "") ? 1 : 0);
    let rep: string;
    switch (name) {
      case "SI": case "qty": rep = math(`${siNumber(args[0])}\\,${unitOf(args[1])}`); break;
      case "si": case "unit": rep = math(si2 ? `${siNumber(args[0])}\\,${unitOf(args[1])}` : unitOf(args[0])); break;
      case "num": rep = math(siNumber(args[0])); break;
      case "ang": rep = math(args[0].split(";").map((v, k) => v.trim() ? `${siNumber(v)}${["^{\\circ}", "'", "''"][k] ?? ""}` : "").join("")); break;
      case "SIrange": case "qtyrange": { const u = unitOf(args[2]); rep = math(`${siNumber(args[0])}\\,${u}`) + " to " + math(`${siNumber(args[1])}\\,${u}`); break; }
      case "numrange": rep = math(siNumber(args[0])) + " to " + math(siNumber(args[1])); break;
      case "SIlist": case "qtylist": { const u = unitOf(args[1]); rep = args[0].split(";").map((v) => math(`${siNumber(v)}\\,${u}`)).join(", "); break; }
      case "numlist": rep = args[0].split(";").map((v) => math(siNumber(v))).join(", "); break;
      default: rep = ""; // \sisetup and \DeclareSIUnit: settings
    }
    out += text.slice(last, m.index) + rep;
    last = end;
    re.lastIndex = end;
  }
  return out + text.slice(last);
}
