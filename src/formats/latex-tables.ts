// Tables LaTeX.js cannot draw (longtable, tabularx, colours, \newcolumntype...): the environment
// is parsed here into rows and cells, and each cell is rendered by LaTeX.js on its own.

export interface TableCell {
  source: string;
  colspan: number;
  rowspan: number;
  /** The column the cell starts in. */
  col: number;
  align: "left" | "center" | "right";
  color: string | null;
}

/** A horizontal rule over columns from..to (inclusive), drawn this thick. */
export interface RuleLine {
  weight: "normal" | "light" | "heavy";
  from: number;
  to: number;
  /** booktabs rules leave space around them. */
  spaced: boolean;
}

export interface TableModel {
  rows: { cells: TableCell[]; ruleAbove: RuleLine[]; color: string | null }[];
  ruleBelow: RuleLine[];
  /** Vertical rules: before column i (index cols.length = after the last). */
  vrules: boolean[];
  /** Per column: a CSS width (p{3cm}, X), and where the text sits (m{} centres it). */
  widths: (string | null)[];
  valign: ("top" | "middle" | "bottom")[];
  colColors: (string | null)[];
  /** tabularx and tabular*: the width the table is set to. */
  width: string | null;
  ruleColor: string | null;
}

/** What the document around a table says about it. */
export interface TableContext {
  /** \newcolumntype{L}[1]{>{\raggedright}p{#1}} */
  types?: Map<string, { args: number; body: string }>;
  /** \definecolor{name}{model}{spec}, as CSS colours. */
  colors?: Map<string, string>;
  /** \rowcolors{start}{odd}{even} just before the table. */
  rowColors?: { start: number; odd: string | null; even: string | null } | null;
  /** \arrayrulecolor{c} just before the table. */
  ruleColor?: string | null;
}

export const TABLE_ENVS = /^(tabular\*?|tabularx|tabulary|longtable\*?|tabu|supertabular|xtabular|ottabular\*?)$/;

/** A tabular LaTeX.js would draw but without what only this reader knows (\rowcolors): renamed to this. */
export const OWN_TABULAR = "ottabular";

const RULES = /^\\(hline|toprule|midrule|bottomrule|cline\s*\{([^}]*)\}|cmidrule\s*(\([^)]*\))?\s*\{([^}]*)\}|hhline\s*\{[^}]*\}|specialrule\s*\{[^}]*\}\s*\{[^}]*\}\s*\{[^}]*\}|addlinespace(\s*\[[^\]]*\])?|arrayrulecolor\s*(\[[^\]]*\])?\s*\{[^}]*\}|endhead|endfirsthead|endfoot|endlastfoot)\s*/;

/** Parses the environment's text after \begin{name}: its arguments and body, up to \end{name}. */
export function parseTabular(name: string, afterBegin: string, ctx: TableContext = {}): TableModel | null {
  let i = 0;
  const arg = (open: string, close: string): string | null => {
    while (/\s/.test(afterBegin[i] ?? "")) i++;
    if (afterBegin[i] !== open) return null;
    const end = closing(afterBegin, i, open, close);
    if (end < 0) return null;
    const v = afterBegin.slice(i + 1, end);
    i = end + 1;
    return v;
  };
  const width = /^(tabular\*|tabularx|tabulary|ottabular\*)$/.test(name) ? arg("{", "}") : null;
  arg("[", "]"); // position
  const spec = arg("{", "}");
  if (spec === null) return null;
  const cols = columns(expandTypes(spec, ctx.types), ctx.colors);
  const body = afterBegin.slice(i).replace(/\\tabularnewline(?![A-Za-z@])/g, "\\\\");
  const n = Math.max(cols.aligns.length, 1);

  const rows: TableModel["rows"] = [];
  let rules: RuleLine[] = [];
  let ruleColor = ctx.ruleColor ?? null;
  for (let raw of splitTop(body, "\\\\")) {
    raw = raw.replace(/^\s*(\*\s*)?\[[^\]]*\]/, ""); // \\[2pt] and \\*
    let rowColor: string | null = null;
    for (;;) {
      const t = raw.replace(/^(\s|%[^\n]*\n)+/, "");
      const rc = /^\\rowcolor\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}(\s*\[[^\]]*\]){0,2}/.exec(t);
      if (rc) {
        rowColor = cssColor(rc[2]!, rc[1], ctx.colors);
        raw = t.slice(rc[0].length);
        continue;
      }
      const m = RULES.exec(t);
      if (!m) {
        raw = t;
        break;
      }
      const word = /^\\([a-z]+)/.exec(m[0])![1]!;
      if (word === "arrayrulecolor") ruleColor = cssColor(/\{([^}]*)\}/.exec(m[0])![1]!, /\[([^\]]*)\]/.exec(m[0])?.[1], ctx.colors);
      else if (!/^(addlinespace|end)/.test(word)) rules.push(rule(word, m[2] ?? m[4], n));
      raw = t.slice(m[0].length);
    }
    if (!raw.trim()) continue;
    const cells: TableCell[] = [];
    let col = 0;
    for (const c of splitTop(raw, "&")) {
      const mc = /^\s*\\multicolumn\s*\{\s*(\d+)\s*\}\s*\{([^}]*(?:\{[^}]*\}[^}]*)*)\}\s*\{([\s\S]*)\}\s*$/.exec(c);
      let source = c;
      let span = 1;
      let align = cols.aligns[col] ?? "left";
      if (mc) {
        span = Math.max(1, Number(mc[1]));
        align = columns(expandTypes(mc[2]!, ctx.types), ctx.colors).aligns[0] ?? "left";
        source = mc[3]!;
      }
      let rowspan = 1;
      const mr = /^\s*\\multirow\s*(?:\[[^\]]*\])?\s*\{\s*(-?\d+)\s*\}\s*(\[[^\]]*\])?\s*\{[^}]*\}\s*(\[[^\]]*\])?\s*\{([\s\S]*)\}\s*$/.exec(source);
      if (mr) {
        rowspan = Math.max(1, Number(mr[1]));
        source = mr[4]!;
      }
      let color: string | null = null;
      source = source.replace(/\\cellcolor\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}/g, (_, model: string | undefined, c2: string) => {
        color = cssColor(c2, model, ctx.colors);
        return "";
      });
      cells.push({ source, colspan: span, rowspan, col, align, color });
      col += span;
    }
    rows.push({ cells, ruleAbove: rules, color: rowColor });
    rules = [];
  }
  spanRows(rows);
  const rc = ctx.rowColors;
  if (rc) rows.forEach((r, k) => {
    if (r.color || k + 1 < rc.start) return;
    r.color = (k + 1 - rc.start) % 2 === 0 ? rc.odd : rc.even;
  });
  return { rows, ruleBelow: rules, vrules: cols.vrules, widths: cols.widths, valign: cols.valign, colColors: cols.colors, width: width === null ? null : cssLength(width), ruleColor };
}

function rule(word: string, range: string | undefined, n: number): RuleLine {
  const span = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(range ?? "");
  const from = span ? Math.max(0, Number(span[1]) - 1) : 0;
  const to = span ? Math.min(n - 1, Number(span[2]) - 1) : n - 1;
  const weight = word === "toprule" || word === "bottomrule" || word === "specialrule" ? "heavy" : word === "midrule" || word === "cmidrule" ? "light" : "normal";
  return { weight, from, to, spaced: /rule$/.test(word) && word !== "hhline" };
}

/** A \multirow cell spans the rows below it, whose cells in its columns are left empty. */
function spanRows(rows: TableModel["rows"]): void {
  rows.forEach((row, r) => {
    for (const cell of row.cells) {
      let span = 1;
      for (; span < cell.rowspan && r + span < rows.length; span++) {
        const below = rows[r + span]!.cells;
        const k = below.findIndex((c) => c.col === cell.col);
        if (k < 0 || below[k]!.source.trim()) break;
        below.splice(k, 1);
      }
      cell.rowspan = span;
    }
  });
}

/** Column letters defined with \newcolumntype, replaced by what they stand for. */
function expandTypes(spec: string, types?: TableContext["types"]): string {
  if (!types?.size) return spec;
  let s = spec;
  for (let round = 0; round < 10; round++) {
    let changed = false;
    let out = "";
    for (let k = 0; k < s.length; k++) {
      const c = s[k]!;
      if (c === "{") {
        const e = closing(s, k, "{", "}");
        if (e < 0) break;
        out += s.slice(k, e + 1);
        k = e;
        continue;
      }
      const def = types.get(c);
      if (!def) {
        out += c;
        continue;
      }
      const args: string[] = [];
      let at = k + 1;
      for (let a = 0; a < def.args; a++) {
        while (/\s/.test(s[at] ?? "")) at++;
        if (s[at] === "{") {
          const e = closing(s, at, "{", "}");
          args.push(s.slice(at + 1, e));
          at = e + 1;
        } else args.push(s[at++] ?? "");
      }
      out += def.body.replace(/#(\d)/g, (_, d: string) => args[Number(d) - 1] ?? "");
      k = at - 1;
      changed = true;
    }
    s = out;
    if (!changed) break;
  }
  return s;
}

/** \newcolumntype, \definecolor and the table colour settings found in a document. */
export function tableContext(text: string, at: number): TableContext {
  const types = new Map<string, { args: number; body: string }>();
  for (const m of text.matchAll(/\\newcolumntype\s*\{?\s*([A-Za-z])\s*\}?\s*(?:\[(\d)\])?\s*\{/g)) {
    const open = m.index + m[0].length - 1;
    const end = closing(text, open, "{", "}");
    if (end > 0) types.set(m[1]!, { args: Number(m[2] ?? 0), body: text.slice(open + 1, end) });
  }
  const colors = new Map<string, string>();
  for (const m of text.matchAll(/\\(?:define|provide)color\s*\{([^}]*)\}\s*\{([^}]*)\}\s*\{([^}]*)\}/g)) {
    const c = cssColor(m[3]!, m[2], colors);
    if (c) colors.set(m[1]!.trim(), c);
  }
  // The last setting before the table still in force there: TeX drops it at the end of its group.
  const before = text.slice(0, at);
  const inForce = (m: RegExpMatchArray | undefined) => (m && inScope(text, m.index! + m[0].length, at) ? m : undefined);
  const rcm = inForce([...before.matchAll(/\\rowcolors\*?\s*(?:\[[^\]]*\])?\s*\{\s*(\d+)\s*\}\s*\{([^}]*)\}\s*\{([^}]*)\}/g)].pop());
  const arc = inForce([...before.matchAll(/\\arrayrulecolor\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}/g)].pop());
  return {
    types,
    colors,
    rowColors: rcm ? { start: Number(rcm[1]), odd: cssColor(rcm[2]!, undefined, colors), even: cssColor(rcm[3]!, undefined, colors) } : null,
    ruleColor: arc ? cssColor(arc[2]!, arc[1], colors) : null,
  };
}

/** Whether a setting made at `from` is still in force at `to`: no group or environment it was in closed between. */
function inScope(text: string, from: number, to: number): boolean {
  let depth = 0;
  for (let k = from; k < to; k++) {
    const c = text[k];
    if (c === "%") {
      const nl = text.indexOf("\n", k);
      k = nl < 0 ? to : nl;
    } else if (c === "\\") {
      if (text.startsWith("\\begin", k)) depth++;
      else if (text.startsWith("\\end", k) && --depth < 0) return false;
      k++;
    } else if (c === "{") depth++;
    else if (c === "}" && --depth < 0) return false;
  }
  return true;
}

function columns(spec: string, named?: Map<string, string>): { aligns: TableCell["align"][]; vrules: boolean[]; widths: (string | null)[]; valign: TableModel["valign"]; colors: (string | null)[] } {
  // *{n}{cols} repeats
  let s = spec;
  for (let k = 0; k < 5 && /\*\s*\{/.test(s); k++) {
    s = s.replace(/\*\s*\{\s*(\d+)\s*\}\s*\{([^{}]*(?:\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}[^{}]*)*)\}/g, (_, n: string, c: string) => c.repeat(Math.min(Number(n), 50)));
  }
  const aligns: TableCell["align"][] = [];
  const vrules: boolean[] = [false];
  const widths: (string | null)[] = [];
  const valign: TableModel["valign"] = [];
  const colors: (string | null)[] = [];
  let pre = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "|") vrules[aligns.length] = true;
    else if (c === "@" || c === "!" || c === ">" || c === "<") {
      const b = s.indexOf("{", i);
      if (b < 0) continue;
      const e = closing(s, b, "{", "}");
      if (c === ">") pre += s.slice(b + 1, e);
      i = e;
    } else if ("lcrpmbXLCRJS".includes(c!)) {
      let align: TableCell["align"] = c === "c" || c === "C" ? "center" : c === "r" || c === "R" ? "right" : "left";
      // >{\centering} or >{\raggedleft} before a paragraph column
      if (/\\(centering|Centering)(?![A-Za-z])/.test(pre)) align = "center";
      else if (/\\(raggedleft|RaggedLeft)(?![A-Za-z])/.test(pre)) align = "right";
      let width: string | null = null;
      if ("pmb".includes(c!)) {
        const b = s.indexOf("{", i);
        if (b >= 0) {
          const e = closing(s, b, "{", "}");
          width = cssLength(s.slice(b + 1, e));
          i = e;
        }
      } else if (c === "S" && s[i + 1] === "[") i = closing(s, i + 1, "[", "]");
      const cc = /\\columncolor\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}/.exec(pre);
      aligns.push(align);
      widths.push(width);
      valign.push(c === "m" ? "middle" : c === "b" ? "bottom" : "top");
      colors.push(cc ? cssColor(cc[2]!, cc[1], named) : null);
      vrules[aligns.length] = false;
      pre = "";
    }
  }
  return { aligns, vrules, widths, valign, colors };
}

/** A LaTeX length as CSS: 3cm stays 3cm, .3\textwidth is 30%; null for what has no CSS meaning. */
export function cssLength(len: string): string | null {
  const t = len.replace(/\s+/g, "");
  const rel = /^(-?\d*\.?\d*)\\(textwidth|linewidth|columnwidth|hsize)$/.exec(t);
  if (rel) return `${+(Number(rel[1] === "" ? 1 : rel[1] === "-" ? -1 : rel[1]) * 100).toFixed(2)}%`;
  const abs = /^(\d*\.?\d+)(cm|mm|in|pt|bp|pc|em|ex)$/.exec(t);
  if (abs) return `${abs[1]}${abs[2] === "bp" ? "pt" : abs[2]}`;
  return null;
}

const NAMED: Record<string, [number, number, number]> = {
  red: [255, 0, 0], green: [0, 255, 0], blue: [0, 0, 255], cyan: [0, 255, 255], magenta: [255, 0, 255], yellow: [255, 255, 0],
  black: [0, 0, 0], white: [255, 255, 255], gray: [128, 128, 128], darkgray: [64, 64, 64], lightgray: [191, 191, 191],
  brown: [191, 128, 64], lime: [191, 255, 0], olive: [128, 128, 0], orange: [255, 128, 0], pink: [255, 191, 191],
  purple: [191, 0, 64], teal: [0, 128, 128], violet: [128, 0, 128],
};

/** An xcolor colour (a name, red!20, red!30!blue, or a model and values) as CSS rgb(); null when unknown. */
export function cssColor(spec: string, model?: string, named?: Map<string, string>): string | null {
  const rgb = toRgb(spec.trim(), model?.trim(), named);
  return rgb ? `rgb(${rgb.map((x) => Math.round(Math.min(255, Math.max(0, x)))).join(", ")})` : null;
}

function toRgb(spec: string, model: string | undefined, named?: Map<string, string>): [number, number, number] | null {
  const nums = spec.split(/\s*,\s*/).map(Number);
  switch (model?.toLowerCase()) {
    case "html":
      return /^#?[0-9a-f]{6}$/i.test(spec) ? [0, 2, 4].map((k) => parseInt(spec.replace("#", "").slice(k, k + 2), 16)) as [number, number, number] : null;
    case "rgb":
      return nums.length === 3 && nums.every((x) => x >= 0 && x <= 1) ? (nums.map((x) => x * 255) as [number, number, number]) : null;
    case "rgb255":
      return nums.length === 3 ? (nums as [number, number, number]) : null;
    case "gray":
      return nums.length === 1 && !Number.isNaN(nums[0]) ? [nums[0]! * 255, nums[0]! * 255, nums[0]! * 255] : null;
    case "cmyk": {
      if (nums.length !== 4) return null;
      const [c, m, y, k] = nums as [number, number, number, number];
      return [255 * (1 - c) * (1 - k), 255 * (1 - m) * (1 - k), 255 * (1 - y) * (1 - k)];
    }
    case undefined:
    case "":
      break;
    default:
      return null;
  }
  // c1!p1!c2!p2!c3...: each step mixes p% of what came before with the next colour (white by default).
  const parts = spec.split("!").map((p) => p.trim());
  let cur = base(parts[0]!, named);
  for (let k = 1; cur && k < parts.length; k += 2) {
    const p = Number(parts[k]) / 100;
    if (Number.isNaN(p)) return null;
    const other = k + 1 < parts.length ? base(parts[k + 1]!, named) : ([255, 255, 255] as [number, number, number]);
    if (!other) return null;
    cur = cur.map((x, j) => x * p + other[j]! * (1 - p)) as [number, number, number];
  }
  return cur;
}

function base(name: string, named?: Map<string, string>): [number, number, number] | null {
  const css = named?.get(name);
  if (css) {
    const m = /rgb\((\d+), (\d+), (\d+)\)/.exec(css);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  }
  return NAMED[name.replace(/^-/, "")] ?? null;
}

/** Index of the bracket closing the one at i, honouring nesting and escapes; -1 when unclosed. */
function closing(s: string, i: number, open: string, close: string): number {
  let depth = 0;
  for (let k = i; k < s.length; k++) {
    if (s[k] === "\\") k++;
    else if (s[k] === "%") k = s.indexOf("\n", k) < 0 ? s.length : s.indexOf("\n", k);
    else if (s[k] === open) depth++;
    else if (s[k] === close && --depth === 0) return k;
  }
  return -1;
}

/** Splits on a separator ("\\\\" or "&") outside groups, environments and math. */
export function splitTop(s: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0, env = 0, start = 0;
  for (let k = 0; k < s.length; k++) {
    const c = s[k];
    if (c === "%") {
      const nl = s.indexOf("\n", k);
      k = nl < 0 ? s.length : nl;
    } else if (c === "\\") {
      if (sep === "\\\\" && s[k + 1] === "\\" && depth === 0 && env === 0) {
        out.push(s.slice(start, k));
        start = k + 2;
        k++;
        continue;
      }
      if (s.startsWith("\\begin", k)) env++;
      else if (s.startsWith("\\end", k)) env--;
      k++;
    } else if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === sep && depth === 0 && env === 0) {
      out.push(s.slice(start, k));
      start = k + 1;
    }
  }
  out.push(s.slice(start));
  return out;
}

const THICK = { normal: "1px", light: "0.05em", heavy: "0.08em" };

/** Builds the table; renderCell turns a cell's LaTeX into nodes. */
export function buildTable(doc: Document, model: TableModel, renderCell: (src: string) => Node): HTMLTableElement {
  const table = doc.createElement("table");
  table.className = "ot-latex-table";
  if (model.width) table.style.width = model.width;
  const line = (r: RuleLine) => `${THICK[r.weight]} solid ${model.ruleColor ?? "currentColor"}`;
  const over = (rules: RuleLine[], from: number, to: number) => rules.find((r) => r.from <= to && r.to >= from);
  const body = doc.createElement("tbody");
  model.rows.forEach((row, r) => {
    const tr = doc.createElement("tr");
    if (row.color) tr.style.backgroundColor = row.color;
    const below = r + 1 < model.rows.length ? model.rows[r + 1]!.ruleAbove : model.ruleBelow;
    for (const cell of row.cells) {
      const td = doc.createElement("td");
      const last = cell.col + cell.colspan - 1;
      if (cell.colspan > 1) td.colSpan = cell.colspan;
      if (cell.rowspan > 1) td.rowSpan = cell.rowspan;
      td.style.textAlign = cell.align;
      const valign = model.valign[cell.col];
      if (cell.rowspan > 1) td.style.verticalAlign = "middle";
      else if (valign && valign !== "top") td.style.verticalAlign = valign;
      const w = cell.colspan === 1 ? model.widths[cell.col] : null;
      if (w) td.style.width = w;
      // a row colour paints over the column's, as in colortbl
      const bg = cell.color ?? (row.color ? null : model.colColors[cell.col]) ?? null;
      if (bg) td.style.backgroundColor = bg;
      const vr = `1px solid ${model.ruleColor ?? "currentColor"}`;
      if (model.vrules[cell.col]) td.style.borderLeft = vr;
      if (model.vrules[last + 1]) td.style.borderRight = vr;
      const top = over(row.ruleAbove, cell.col, last);
      if (top) {
        td.style.borderTop = line(top);
        if (top.spaced) td.style.paddingTop = "0.35em";
      }
      const end = r + cell.rowspan - 1;
      const bottomRules = end + 1 < model.rows.length ? model.rows[end + 1]!.ruleAbove : model.ruleBelow;
      const bottom = end === model.rows.length - 1 ? over(model.ruleBelow, cell.col, last) : null;
      if (bottom) td.style.borderBottom = line(bottom);
      const next = over(cell.rowspan > 1 ? bottomRules : below, cell.col, last);
      if (next?.spaced || bottom?.spaced) td.style.paddingBottom = "0.35em";
      if (cell.source.trim()) td.append(renderCell(cell.source.trim()));
      tr.append(td);
    }
    body.append(tr);
  });
  table.append(body);
  return table;
}
