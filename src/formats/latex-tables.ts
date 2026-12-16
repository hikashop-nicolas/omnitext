// Tables LaTeX.js cannot draw (longtable, tabularx, m{} columns...): the environment is parsed here into
// rows and cells, and each cell is rendered by LaTeX.js on its own.

export interface TableCell {
  source: string;
  colspan: number;
  align: "left" | "center" | "right";
}

export interface TableModel {
  rows: { cells: TableCell[]; ruleAbove: boolean }[];
  ruleBelow: boolean;
  /** Vertical rules: before column i (index cols.length = after the last). */
  vrules: boolean[];
}

export const TABLE_ENVS = /^(tabular\*?|tabularx|tabulary|longtable\*?|tabu|supertabular|xtabular)$/;

const RULES = /^\\(hline|toprule|midrule|bottomrule|cline\s*\{[^}]*\}|cmidrule\s*(\([^)]*\))?\s*\{[^}]*\}|hhline\s*\{[^}]*\}|specialrule\s*\{[^}]*\}\s*\{[^}]*\}\s*\{[^}]*\}|addlinespace(\s*\[[^\]]*\])?|endhead|endfirsthead|endfoot|endlastfoot)\s*/;

/** Parses the environment's text after \begin{name}: its arguments and body, up to \end{name}. */
export function parseTabular(name: string, afterBegin: string): TableModel | null {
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
  if (/^(tabular\*|tabularx|tabulary)$/.test(name)) arg("{", "}"); // width
  arg("[", "]"); // position
  const spec = arg("{", "}");
  if (spec === null) return null;
  const cols = columns(spec);
  const body = afterBegin.slice(i).replace(/\\tabularnewline(?![A-Za-z@])/g, "\\\\");

  const rows: TableModel["rows"] = [];
  let ruleAbove = false;
  for (let raw of splitTop(body, "\\\\")) {
    raw = raw.replace(/^\s*(\*\s*)?\[[^\]]*\]/, ""); // \\[2pt] and \\*
    for (;;) {
      const t = raw.replace(/^(\s|%[^\n]*\n)+/, "");
      const m = RULES.exec(t);
      if (!m) {
        raw = t;
        break;
      }
      if (!/^\\(addlinespace|end)/.test(m[0])) ruleAbove = true;
      raw = t.slice(m[0].length);
    }
    if (!raw.trim()) continue;
    const cells: TableCell[] = [];
    let col = 0;
    for (const c of splitTop(raw, "&")) {
      const mc = /^\s*\\multicolumn\s*\{\s*(\d+)\s*\}\s*\{([^}]*)\}\s*\{([\s\S]*)\}\s*$/.exec(c);
      if (mc) {
        const span = Number(mc[1]);
        cells.push({ source: mc[3], colspan: span, align: columns(mc[2]).aligns[0] ?? "left" });
        col += span;
      } else {
        const mr = /^\s*\\multirow\s*\{[^}]*\}\s*(\[[^\]]*\])?\s*\{[^}]*\}\s*\{([\s\S]*)\}\s*$/.exec(c);
        cells.push({ source: mr ? mr[2] : c, colspan: 1, align: cols.aligns[col] ?? "left" });
        col++;
      }
    }
    rows.push({ cells, ruleAbove });
    ruleAbove = false;
  }
  return { rows, ruleBelow: ruleAbove, vrules: cols.vrules };
}

function columns(spec: string): { aligns: TableCell["align"][]; vrules: boolean[] } {
  // *{n}{cols} repeats
  let s = spec;
  for (let k = 0; k < 5 && /\*\s*\{/.test(s); k++) {
    s = s.replace(/\*\s*\{\s*(\d+)\s*\}\s*\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g, (_, n: string, c: string) => c.repeat(Math.min(Number(n), 50)));
  }
  const aligns: TableCell["align"][] = [];
  const vrules: boolean[] = [false];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "|") vrules[aligns.length] = true;
    else if (c === "@" || c === "!" || c === ">" || c === "<") {
      const b = s.indexOf("{", i);
      if (b >= 0) i = closing(s, b, "{", "}");
    } else if ("lcrpmbXLCRJS".includes(c)) {
      aligns.push(c === "c" || c === "C" ? "center" : c === "r" || c === "R" ? "right" : "left");
      vrules[aligns.length] = false;
      if ("pmb".includes(c) || (c === "S" && s[i + 1] === "[")) {
        const b = s.indexOf(c === "S" ? "[" : "{", i);
        if (b >= 0) i = closing(s, b, s[b], c === "S" ? "]" : "}");
      }
    }
  }
  return { aligns, vrules };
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

/** Builds the table; renderCell turns a cell's LaTeX into nodes. */
export function buildTable(doc: Document, model: TableModel, renderCell: (src: string) => Node): HTMLTableElement {
  const table = doc.createElement("table");
  table.className = "ot-latex-table";
  const body = doc.createElement("tbody");
  model.rows.forEach((row, r) => {
    const tr = doc.createElement("tr");
    let col = 0;
    for (const cell of row.cells) {
      const td = doc.createElement("td");
      if (cell.colspan > 1) td.colSpan = cell.colspan;
      td.style.textAlign = cell.align;
      if (model.vrules[col]) td.style.borderLeft = "1px solid currentColor";
      col += cell.colspan;
      if (model.vrules[col]) td.style.borderRight = "1px solid currentColor";
      if (row.ruleAbove) td.style.borderTop = "1px solid currentColor";
      if (r === model.rows.length - 1 && model.ruleBelow) td.style.borderBottom = "1px solid currentColor";
      if (cell.source.trim()) td.append(renderCell(cell.source.trim()));
      tr.append(td);
    }
    body.append(tr);
  });
  table.append(body);
  return table;
}
