// chemfig molecules for the LaTeX preview, drawn to SVG from the code's own geometry: bonds
// with their angles and lengths, branches, rings and the atom labels, as chemfig's manual
// describes them. Written from the documented syntax; no chemfig source is used.

interface Atom {
  /** The label's parts, one per atom of the group (OH is O and H), each with its width in em. */
  parts: { text: string; w: number }[];
  /** The part the coordinates belong to. */
  ref: number;
  x: number;
  y: number;
  dots: { angle: number; kind: string }[];
}

interface Bond {
  a: number;
  b: number;
  kind: string;
  /** Ring centre, for a double bond drawn inside its ring. */
  ring?: { x: number; y: number };
  hidden?: boolean;
  color?: string;
  /** The part of a's label the bond leaves from. */
  fromPart?: number;
}

export interface ChemfigModel {
  atoms: Atom[];
  bonds: Bond[];
  circles: { x: number; y: number; r: number }[];
}

const BOND = /^(>\||<\||>:|<:|-|=|~|>|<)/;

/** An atom group's parts: each capital letter starts an atom, the rest (H_3, ^{+}) goes with it. */
export function labelParts(label: string): { text: string; w: number }[] {
  const s = cleanLabel(label);
  if (!s) return [];
  const parts: string[] = [];
  for (let i = 0; i < s.length; ) {
    let j = i + 1;
    if (s[i] === "{") j = close(s, i) ?? s.length;
    while (j < s.length && !/[A-Z{]/.test(s[j])) {
      if ((s[j] === "_" || s[j] === "^") && s[j + 1] === "{") j = close(s, j + 1) ?? s.length;
      else j++;
    }
    parts.push(s.slice(i, j));
    i = j;
  }
  return parts.map((text) => ({ text, w: width(text) }));
}

// \lewis{0.,O} is O, \charge, \chemabove and \chembelow keep the atom, \mathrm{x} is x
function cleanLabel(label: string): string {
  let s = label.trim();
  for (let k = 0; k < 4; k++) {
    s = s.replace(/\\lewis\s*\{[^{}]*\}\s*\{([^{}]*)\}/g, "$1").replace(/\\lewis\s*\{[^{},]*,([^{}]*)\}/g, "$1")
      .replace(/\\(?:charge|Charge)\s*\{[^{}]*\}\s*\{([^{}]*)\}/g, "$1")
      .replace(/\\(?:chemabove|chembelow)\s*(?:\[[^\]]*\])?\s*\{([^{}]*)\}\s*\{[^{}]*\}/g, "$1")
      .replace(/\\(?:mathrm|textrm|text|mbox|mathbf|textbf|ensuremath)\s*\{([^{}]*)\}/g, "$1")
      .replace(/\\oplus/g, "⊕").replace(/\\ominus/g, "⊖").replace(/\\(?:enskip|quad|,|;| )/g, " ")
      .replace(/\$/g, "");
  }
  return s.replace(/\\[A-Za-z]+\*?/g, "").trim();
}

// \lewis{0.,O}: the electrons drawn around the atom
function lewisDots(label: string): { angle: number; kind: string }[] {
  const m = /\\lewis\s*\{([^{}]*?),/.exec(label) ?? /\\lewis\s*\{([^{}]*)\}\s*\{/.exec(label);
  if (!m) return [];
  return [...m[1].matchAll(/(\d)([.:|])/g)].map((d) => ({ angle: Number(d[1]) * 45, kind: d[2] }));
}

function close(s: string, open: number): number | null {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === "{") depth++;
    else if (s[i] === "}" && --depth === 0) return i + 1;
  }
  return null;
}

// a rough width in em: what the label shows, sub- and superscripts smaller
function width(text: string): number {
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "_" || c === "^" || c === "{" || c === "}") continue;
    const cw = /[A-Z]/.test(c) ? 0.72 : /[a-z]/.test(c) ? 0.5 : /\d/.test(c) ? 0.55 : /[⊕⊖+\-]/.test(c) ? 0.6 : 0.4;
    // a script character is smaller
    const script = /[_^]/.test(text[i - 1] ?? "") || (/[_^]\{[^}]*$/.test(text.slice(0, i)));
    w += script ? cw * 0.7 : cw;
  }
  return w;
}

/** The parsed molecule, in bond lengths (1 = one bond), y pointing up. */
export function parseChemfig(code: string): ChemfigModel {
  const atoms: Atom[] = [];
  const bonds: Bond[] = [];
  const circles: ChemfigModel["circles"] = [];
  const hooks = new Map<string, number>();
  let turn = 0;
  let i = 0;
  const src = code.replace(/%[^\n]*/g, "").replace(/\s+/g, " ");

  const newAtom = (x: number, y: number): number => {
    atoms.push({ parts: [], ref: 0, x, y, dots: [] });
    return atoms.length - 1;
  };
  const setLabel = (a: number, label: string, fromAngle: number | null) => {
    const at = atoms[a];
    at.parts = labelParts(label);
    at.dots = lewisDots(label);
    // a bond coming from the left arrives at the first atom of the group, from the right at the last
    if (fromAngle !== null && at.parts.length > 1 && Math.cos((fromAngle * Math.PI) / 180) < -1e-6) at.ref = at.parts.length - 1;
  };
  // where a part of a label sits, from the atom's reference part
  const partX = (a: number, part: number): number => {
    const at = atoms[a];
    if (!at.parts.length) return at.x;
    const centre = (k: number) => at.parts.slice(0, k).reduce((s, p) => s + p.w, 0) + at.parts[k].w / 2;
    const k = Math.max(0, Math.min(part, at.parts.length - 1));
    return at.x + (centre(k) - centre(at.ref)) * EM;
  };

  // an atom group: up to the next bond, branch, ring or end; braces keep their content
  const readLabel = (): string => {
    let s = "";
    while (i < src.length) {
      const c = src[i];
      if (c === "{") { const k = close(src, i) ?? src.length; s += src.slice(i, k); i = k; continue; }
      if (c === "\\") {
        const m = /^\\[A-Za-z]+\*?|^\\./.exec(src.slice(i))!;
        s += m[0]; i += m[0].length;
        continue;
      }
      if (BOND.test(src.slice(i)) || c === "(" || c === ")" || c === "?" || c === "@" || (c === "*" && /^\*{1,2}\d/.test(src.slice(i)))) break;
      s += c; i++;
    }
    return s.trim();
  };
  const readOpt = (): string[] | null => {
    if (src[i] !== "[") return null;
    let depth = 0, k = i;
    for (; k < src.length; k++) {
      if (src[k] === "{") depth++;
      else if (src[k] === "}") depth--;
      else if (src[k] === "]" && depth === 0) break;
    }
    const body = src.slice(i + 1, k);
    i = k + 1;
    const out: string[] = [];
    let cur = "", d = 0;
    for (const c of body) {
      if (c === "{") d++;
      if (c === "}") d--;
      if (c === "," && d === 0) { out.push(cur.trim()); cur = ""; } else cur += c;
    }
    out.push(cur.trim());
    return out;
  };
  const skipSpace = () => { while (src[i] === " ") i++; };
  const closure = new Map<string, { atom: number; kind: string }>();
  const readClosure = (cur: number) => {
    i++; // ?
    const o = readOpt();
    const id = o?.[0] || "a";
    const kind = (o?.[1] ?? "-").replace(/[{}]/g, "") || "-";
    const prev = closure.get(id);
    if (prev) { bonds.push({ a: prev.atom, b: cur, kind: prev.kind === "-" ? kind : prev.kind }); closure.delete(id); }
    else closure.set(id, { atom: cur, kind });
  };

  // A chain from atom cur, whose last bond had angle prev (degrees). ring: a ring's own vertices.
  const chain = (start: number, prev: number, depth: number): void => {
    let cur = start;
    let angle = prev;
    for (;;) {
      skipSpace();
      if (i >= src.length || src[i] === ")") return;
      const c = src[i];
      if (c === "(") {
        i++;
        chain(cur, angle, depth + 1);
        if (src[i] === ")") i++;
        continue;
      }
      if (c === "?") { readClosure(cur); continue; }
      if (c === "@") {
        const m = /^@\{([^{},]*)[^{}]*\}/.exec(src.slice(i));
        if (m) { hooks.set(m[1], cur); i += m[0].length; } else i++;
        continue;
      }
      if (c === "*") {
        const m = /^(\*{1,2})(\d+)\(/.exec(src.slice(i))!;
        i += m[0].length;
        ring(cur, Number(m[2]), m[1].length === 2, angle, cur === start && depth === 0 && !bonds.some((b) => b.b === cur));
        if (src[i] === ")") i++;
        continue;
      }
      const b = BOND.exec(src.slice(i));
      if (b) {
        i += b[1].length;
        const o = readOpt() ?? [];
        angle = bondAngle(o[0], angle, turn);
        const len = o[1] ? Number(o[1]) || 1 : 1;
        const from = o[2] ? Number(o[2]) - 1 : null;
        const to = o[3] ? Number(o[3]) - 1 : null;
        const rad = (angle * Math.PI) / 180;
        const at = atoms[cur];
        // the bond leaves from the last atom of the group going right, the first going left
        const leave = from ?? (Math.cos(rad) >= -1e-6 ? at.parts.length - 1 : 0);
        const sx = partX(cur, leave), sy = at.y;
        const n = newAtom(sx + Math.cos(rad) * len, sy + Math.sin(rad) * len);
        const label = readLabel();
        setLabel(n, label, angle);
        if (to !== null && atoms[n].parts.length) {
          atoms[n].ref = Math.min(to, atoms[n].parts.length - 1);
        }
        const opts = o.slice(4).join(",");
        bonds.push({ a: cur, b: n, kind: b[1], hidden: /draw\s*=\s*none/.test(opts), color: /^(red|blue|green|orange|gray|grey|purple|brown|black|white|cyan|magenta|yellow)$/.exec(opts.trim())?.[1], fromPart: leave });
        cur = n;
        continue;
      }
      const label = readLabel();
      if (label) {
        if (!atoms[cur].parts.length) setLabel(cur, label, null);
        continue;
      }
      i++; // anything else
    }
  };

  // A ring of n bonds from atom at, the chain arriving with angle prev
  const ring = (at: number, n: number, aromatic: boolean, prev: number, first: boolean): void => {
    const step = 360 / n, rot = turn;
    // the ring stands symmetric about the arriving bond; a ring that starts the molecule stands upright
    let angle = first ? rot - 90 + step / 2 - step : prev - (90 - 180 / n) - step;
    const vertices: number[] = [at];
    let cur = at;
    const start = { x: atoms[at].x, y: atoms[at].y };
    // the centre: from the first vertex, along the bisector
    const r = 1 / (2 * Math.sin(Math.PI / n));
    const bis = ((angle + step + 90 - 180 / n) * Math.PI) / 180;
    const centre = { x: start.x + Math.cos(bis) * r, y: start.y + Math.sin(bis) * r };
    let count = 0;
    for (;;) {
      skipSpace();
      if (i >= src.length || src[i] === ")") break;
      const c = src[i];
      if (c === "(") {
        i++;
        const v = atoms[cur];
        const out = (Math.atan2(v.y - centre.y, v.x - centre.x) * 180) / Math.PI;
        chain(cur, out, 1);
        if (src[i] === ")") i++;
        continue;
      }
      if (c === "?") { readClosure(cur); continue; }
      const b = BOND.exec(src.slice(i));
      if (b && count < n) {
        i += b[1].length;
        const o = readOpt() ?? [];
        angle += step;
        count++;
        const opts = o.slice(4).join(",");
        let next: number;
        if (count === n) next = at;
        else {
          const rad = (angle * Math.PI) / 180;
          next = newAtom(atoms[cur].x + Math.cos(rad), atoms[cur].y + Math.sin(rad));
          vertices.push(next);
        }
        bonds.push({ a: cur, b: next, kind: b[1], ring: centre, hidden: /draw\s*=\s*none/.test(opts) });
        cur = next;
        if (next !== at) {
          const label = readLabel();
          if (label) setLabel(next, label, null);
        }
        continue;
      }
      const label = readLabel();
      if (label) {
        if (!atoms[cur].parts.length) setLabel(cur, label, null);
        continue;
      }
      i++;
    }
    if (aromatic) circles.push({ x: centre.x, y: centre.y, r: r * Math.cos(Math.PI / n) * 0.65 });
  };

  // a leading [angle] turns the whole molecule
  skipSpace();
  turn = bondAngle(readOpt()?.[0], 0, 0);
  const first = newAtom(0, 0);
  const label = readLabel();
  if (label) setLabel(first, label, null);
  chain(first, turn, 0);
  return { atoms, bonds, circles };
}

// one em in bond lengths, for label widths
const EM = 0.38;

// a bond's angle in degrees: [::a] turns from the previous bond, [:a] and [n] (n x 45) are absolute
function bondAngle(spec: string | undefined, prev: number, turn: number): number {
  const s = (spec ?? "").trim();
  if (!s) return prev;
  if (s.startsWith("::")) return prev + (Number(s.slice(2)) || 0);
  if (s.startsWith(":")) return turn + (Number(s.slice(1)) || 0);
  return turn + (Number(s) || 0) * 45;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// A label part as SVG text: _x and ^x lowered and raised, smaller
function tspans(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; ) {
    const c = text[i];
    if ((c === "_" || c === "^") && i + 1 < text.length) {
      let arg: string;
      if (text[i + 1] === "{") { const k = close(text, i + 1) ?? text.length; arg = text.slice(i + 2, k - 1); i = k; }
      else { arg = text[i + 1]; i += 2; }
      out += `<tspan font-size="70%" baseline-shift="${c === "_" ? "-25%" : "45%"}">${esc(arg.replace(/[{}]/g, ""))}</tspan>`;
      continue;
    }
    if (c !== "{" && c !== "}") out += esc(c);
    i++;
  }
  return out;
}

/** The molecule as an SVG string; bond is the bond length in pixels. */
export function chemfigSvg(code: string, bond = 30): string {
  const m = parseChemfig(code);
  const fs = bond * EM;
  const X = (x: number) => x * bond, Y = (y: number) => -y * bond;
  const parts: string[] = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const grow = (x: number, y: number) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); };
  const labelled = (a: number) => m.atoms[a].parts.length > 0;
  // where a bond meets an atom: the part's centre, short of its letters
  const end = (a: number, part: number | undefined, ox: number, oy: number) => {
    const at = m.atoms[a];
    const k = part ?? at.ref;
    const centre = at.parts.length ? at.parts.slice(0, k).reduce((s, p) => s + p.w, 0) + (at.parts[k]?.w ?? 0) / 2 - (at.parts.slice(0, at.ref).reduce((s, p) => s + p.w, 0) + at.parts[at.ref].w / 2) : 0;
    const x = X(at.x) + centre * fs, y = Y(at.y);
    return { x, y, trim: labelled(a) ? fs * 0.62 : 0, ox, oy };
  };
  for (const b of m.bonds) {
    if (b.hidden) continue;
    const p = end(b.a, b.fromPart, 0, 0), q = end(b.b, undefined, 0, 0);
    const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const x1 = p.x + ux * p.trim, y1 = p.y + uy * p.trim, x2 = q.x - ux * q.trim, y2 = q.y - uy * q.trim;
    const stroke = b.color ?? "currentColor";
    const line = (ax: number, ay: number, bx: number, by: number, extra = "") =>
      parts.push(`<line x1="${ax.toFixed(2)}" y1="${ay.toFixed(2)}" x2="${bx.toFixed(2)}" y2="${by.toFixed(2)}" stroke="${stroke}" stroke-width="1.1" stroke-linecap="round"${extra}/>`);
    const gap = bond * 0.1;
    if (b.kind === "-") line(x1, y1, x2, y2);
    else if (b.kind === "=") {
      if (b.ring) {
        // the second line inside the ring, a little shorter
        const cx = X(b.ring.x), cy = Y(b.ring.y);
        const side = (cx - x1) * nx + (cy - y1) * ny > 0 ? 1 : -1;
        const s = bond * 0.12;
        line(x1, y1, x2, y2);
        line(x1 + nx * gap * 1.6 * side + ux * s, y1 + ny * gap * 1.6 * side + uy * s, x2 + nx * gap * 1.6 * side - ux * s, y2 + ny * gap * 1.6 * side - uy * s);
      } else {
        line(x1 + nx * gap, y1 + ny * gap, x2 + nx * gap, y2 + ny * gap);
        line(x1 - nx * gap, y1 - ny * gap, x2 - nx * gap, y2 - ny * gap);
      }
    } else if (b.kind === "~") {
      line(x1, y1, x2, y2);
      line(x1 + nx * gap * 1.4, y1 + ny * gap * 1.4, x2 + nx * gap * 1.4, y2 + ny * gap * 1.4);
      line(x1 - nx * gap * 1.4, y1 - ny * gap * 1.4, x2 - nx * gap * 1.4, y2 - ny * gap * 1.4);
    } else {
      // Cram bonds: > widens towards the arrival, < towards the departure
      const wide = bond * 0.09;
      const [tx, ty, wx, wy] = b.kind.startsWith(">") ? [x1, y1, x2, y2] : [x2, y2, x1, y1];
      if (b.kind.endsWith(":")) {
        const steps = 6;
        for (let k = 1; k <= steps; k++) {
          const f = k / steps, cx = tx + (wx - tx) * f, cy = ty + (wy - ty) * f, h = wide * f;
          line(cx + nx * h, cy + ny * h, cx - nx * h, cy - ny * h);
        }
      } else {
        const pts = `${tx.toFixed(2)},${ty.toFixed(2)} ${(wx + nx * wide).toFixed(2)},${(wy + ny * wide).toFixed(2)} ${(wx - nx * wide).toFixed(2)},${(wy - ny * wide).toFixed(2)}`;
        parts.push(`<polygon points="${pts}" fill="${b.kind.endsWith("|") ? "none" : stroke}" stroke="${stroke}" stroke-width="1" stroke-linejoin="round"/>`);
      }
    }
    grow(x1, y1);
    grow(x2, y2);
  }
  for (const c of m.circles) {
    parts.push(`<circle cx="${X(c.x).toFixed(2)}" cy="${Y(c.y).toFixed(2)}" r="${(c.r * bond).toFixed(2)}" fill="none" stroke="currentColor" stroke-width="1.1"/>`);
  }
  for (const at of m.atoms) {
    const x = X(at.x), y = Y(at.y);
    grow(x, y);
    if (!at.parts.length && !at.dots.length) continue;
    const before = at.parts.slice(0, at.ref).reduce((s, p) => s + p.w, 0) + (at.parts[at.ref]?.w ?? 0) / 2;
    const total = at.parts.reduce((s, p) => s + p.w, 0);
    const left = x - before * fs;
    if (at.parts.length) {
      parts.push(`<text x="${left.toFixed(2)}" y="${(y + fs * 0.36).toFixed(2)}" font-size="${fs.toFixed(2)}">${at.parts.map((p) => tspans(p.text)).join("")}</text>`);
      grow(left, y - fs * 0.7);
      grow(left + total * fs, y + fs * 0.7);
    }
    // Lewis electrons: a dot, a pair, or a bar for a pair
    for (const d of at.dots) {
      const r = fs * 0.8, a = (d.angle * Math.PI) / 180, cx = x + Math.cos(a) * r, cy = y - Math.sin(a) * r;
      const tx = -Math.sin(a), ty = -Math.cos(a), o = fs * 0.18;
      if (d.kind === ".") parts.push(`<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${(fs * 0.08).toFixed(2)}" fill="currentColor"/>`);
      else if (d.kind === ":") for (const s of [1, -1]) parts.push(`<circle cx="${(cx + tx * o * s).toFixed(2)}" cy="${(cy + ty * o * s).toFixed(2)}" r="${(fs * 0.08).toFixed(2)}" fill="currentColor"/>`);
      else parts.push(`<line x1="${(cx + tx * o).toFixed(2)}" y1="${(cy + ty * o).toFixed(2)}" x2="${(cx - tx * o).toFixed(2)}" y2="${(cy - ty * o).toFixed(2)}" stroke="currentColor" stroke-width="1.1"/>`);
      grow(cx, cy);
    }
  }
  if (!parts.length) return "";
  const pad = bond * 0.2;
  const w = maxX - minX + 2 * pad, h = maxY - minY + 2 * pad;
  return `<svg xmlns="http://www.w3.org/2000/svg" class="ot-chemfig" width="${w.toFixed(1)}" height="${h.toFixed(1)}" viewBox="${(minX - pad).toFixed(2)} ${(minY - pad).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)}" font-family="inherit" fill="currentColor">${parts.join("")}</svg>`;
}
