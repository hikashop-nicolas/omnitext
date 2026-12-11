// LaTeX.js stops at the first thing it does not know. This renders anyway: on each error it
// repairs the source at the reported spot (drops the command, unwraps or boxes the environment,
// or skips the paragraph) and tries again, collecting what it skipped.

export interface TolerantLatex {
  fragment: DocumentFragment;
  /** Commands and environments that were skipped or unwrapped, in first-seen order. */
  skipped: string[];
}

export interface TolerantOptions {
  /** Label of a skipped paragraph's marker. */
  notShown?: string;
  maxRepairs?: number;
  budgetMs?: number;
}

interface LatexError {
  message?: string;
  location?: { start?: { offset?: number } };
}

const DRAWING = /picture|tikz|pgf|^axis$|^forest$|^dot2tex$|^gantt$|^chessboard$/i;
const MARK = (n: number) => `ZZOTSKIP${n}ZZ`;
const MARK_RE = /ZZOTSKIP(\d+)ZZ/g;

export function renderTolerant(
  source: string,
  render: (src: string) => DocumentFragment,
  opts: TolerantOptions = {},
): TolerantLatex {
  const maxRepairs = opts.maxRepairs ?? 300;
  const deadline = performance.now() + (opts.budgetMs ?? 5000);
  const skipped = new Set<string>();
  const marks: string[] = [];
  let text = knownClass(source);
  let truncated = false;
  for (let i = 0; ; i++) {
    try {
      const fragment = render(text);
      showMarks(fragment, marks);
      return { fragment, skipped: [...skipped] };
    } catch (e) {
      if (i >= maxRepairs || performance.now() > deadline) throw e;
      let next = repair(text, e as LatexError, skipped, marks, opts.notShown ?? "…");
      if ((next === null || next === text) && !truncated) {
        truncated = true;
        next = longestPrefix(text, render, marks, opts.notShown ?? "…");
      }
      if (next === null || next === text) throw e;
      text = next;
    }
  }
}

// Last resort: keep the longest run of opening paragraphs that renders, and mark the rest.
function longestPrefix(text: string, render: (src: string) => DocumentFragment, marks: string[], notShown: string): string | null {
  const begin = /\\begin\s*\{document\}/.exec(text);
  const from = begin ? begin.index + begin[0].length : 0;
  const endDoc = text.search(/\\end\s*\{document\}/);
  const limit = endDoc < 0 ? text.length : endDoc;
  const cuts = [...text.slice(from, limit).matchAll(/\n[ \t]*\n/g)].map((m) => from + m.index);
  marks.push(notShown);
  const rest = `\n ZZOTSKIP${marks.length - 1}ZZ\n`;
  const close = begin ? "\\end{document}\n" : "";
  const at = (k: number) => text.slice(0, cuts[k]) + rest + close;
  let lo = -1, hi = cuts.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    try {
      render(at(mid));
      lo = mid;
    } catch {
      hi = mid - 1;
    }
  }
  return lo < 0 ? null : at(lo);
}

/** Exported for tests: one repair step, or null when there is nothing left to try. */
export function repair(text: string, e: LatexError, skipped: Set<string>, marks: string[], notShown = "…"): string | null {
  const msg = String(e?.message ?? "");
  const off = e?.location?.start?.offset;
  if (typeof off !== "number") return null;
  const begin = /\\begin\s*\{document\}/.exec(text);
  const bodyStart = begin ? begin.index + begin[0].length : 0;
  const inPreamble = /\\documentclass/.test(text) && (!begin || off < begin.index);
  const mark = (label: string) => {
    marks.push(label);
    return ` ${MARK(marks.length - 1)} `;
  };

  let m = /^unknown environment: (\S+)/.exec(msg);
  if (m) {
    const name = m[1];
    const tag = `\\begin{${name}}`;
    if (text.lastIndexOf(tag, off) >= 0) {
      // Every instance at once: one parse per unknown environment, not per use.
      skipped.add(name);
      const from = inPreamble ? 0 : bodyStart;
      let out = text;
      for (let b = out.lastIndexOf(tag); b >= from; b = out.lastIndexOf(tag, b - 1)) {
        const end = matchEnd(out, b, name);
        if (inPreamble) {
          out = cut(out, b, end ?? b + tag.length);
        } else if (DRAWING.test(name) && end !== null) {
          out = out.slice(0, b) + mark(name) + out.slice(end);
        } else {
          let after = b + tag.length;
          if (out[after] === "[") after = balanced(out, after) ?? after;
          if (end === null) out = cut(out, b, after);
          else out = out.slice(0, b) + out.slice(after, out.lastIndexOf("\\end", end - 1)) + out.slice(end);
        }
        if (b === 0) break;
      }
      return out;
    }
  }

  // An error inside a macro's expansion is reported where the outermost macro is used: drop that one.
  const outer = [...msg.matchAll(/\(in the expansion of (\\[A-Za-z@]+|\\.)\)/g)].pop()?.[1];
  if (outer && findName(text, outer, off) >= bodyStart) {
    skipped.add(outer);
    return dropNames(text, outer, bodyStart);
  }

  // Unbalanced braces: drop the brace that never closes.
  if (/ended by the end of the document|groups need to be balanced|levels of balancing/.test(msg) || /^\{ ended/.test(msg)) {
    const b = unclosedBrace(text, bodyStart);
    if (b !== null) return cut(text, b, b + 1);
  }

  m = /^unknown macro: (\\[A-Za-z@]+|\\.)/.exec(msg);
  if (m && findName(text, m[1], off) >= 0) {
    skipped.add(m[1]);
    // In the preamble the whole command goes; in the body its arguments stay as text.
    return inPreamble ? dropStatements(text, m[1], 0, bodyStart) : dropNames(text, m[1], bodyStart);
  }

  if (/argument expected/.test(msg) && text[off] === "\\") {
    const q = nameEnd(text, off);
    return text.slice(0, off) + "{" + text.slice(off, q) + "}" + text.slice(q);
  }

  if (inPreamble) {
    const p = commandCovering(text, off);
    if (p !== null) {
      const name = commandName(text, p);
      skipped.add(name);
      // An unknown preamble command goes everywhere; a known one only where it failed.
      if (!/expected \\begin\{document\}/.test(msg)) return cut(text, p, lineEnd(text, skipCommand(text, p)));
      return dropStatements(text, name, p, begin ? begin.index : text.length);
    }
    const ls = text.lastIndexOf("\n", off - 1) + 1;
    const le = text.indexOf("\n", off);
    return cut(text, ls, le < 0 ? text.length : le);
  }

  // An environment that never ends: drop its unmatched \begin.
  m = /^\\begin\{([^}]+)\} ended by/.exec(msg);
  if (m) {
    const esc = m[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const open: number[] = [];
    for (const t of text.slice(bodyStart).matchAll(new RegExp(`\\\\(begin|end)\\s*\\{${esc}\\}`, "g"))) {
      if (t[1] === "begin") open.push(bodyStart + t.index);
      else open.pop();
    }
    const b = open.pop();
    if (b !== undefined) {
      skipped.add(m[1]);
      return cut(text, b, b + m[1].length + 8);
    }
  }

  // An error about one command's arguments: drop that command.
  if (/^(no such length|macro \\|command \\\S+ undefined|macro only allowed in preamble)/.test(msg)) {
    const p = commandCovering(text, off);
    if (p !== null && p >= bodyStart) {
      skipped.add(commandName(text, p));
      return cut(text, p, skipCommand(text, p));
    }
  }

  // Anything else in the body: skip the paragraph holding the error.
  const endDoc = text.search(/\\end\s*\{document\}/);
  const limit = endDoc < 0 ? text.length : endDoc;
  if (off < bodyStart || off > limit) return null;
  let ps = bodyStart;
  for (const b of text.slice(bodyStart, off).matchAll(/\n[ \t]*\n/g)) ps = bodyStart + b.index + 1;
  const afterMatch = /\n[ \t]*\n/.exec(text.slice(off, limit));
  const pe = afterMatch ? off + afterMatch.index : limit;
  const para = text.slice(ps, pe);
  if (!para.trim() || /^\s*ZZOTSKIP\d+ZZ\s*$/.test(para)) return null;
  return text.slice(0, ps) + "\n" + mark(notShown) + "\n" + text.slice(pe);
}

// Removes every use of a command name in [from, end of text), keeping its arguments.
function dropNames(text: string, name: string, from: number): string {
  const letters = /[A-Za-z@]$/.test(name);
  let out = text;
  for (let p = out.lastIndexOf(name); p >= from; p = out.lastIndexOf(name, p - 1)) {
    if ((!letters || !/[A-Za-z@]/.test(out[p + name.length] ?? "")) && out[p - 1] !== "\\") out = cut(out, p, p + name.length);
    if (p === 0) break;
  }
  return out;
}

// Removes every statement of a command, with its arguments, between from and to (the preamble).
function dropStatements(text: string, name: string, from: number, to: number): string {
  const letters = /[A-Za-z@]$/.test(name);
  let out = text;
  for (let p = out.lastIndexOf(name, to - 1); p >= from; p = out.lastIndexOf(name, p - 1)) {
    if ((!letters || !/[A-Za-z@]/.test(out[p + name.length] ?? "")) && out[p - 1] !== "\\") out = cut(out, p, lineEnd(out, skipCommand(out, p)));
    if (p === 0) break;
  }
  return out;
}

// LaTeX.js knows article, report and book; any other class leaves it without \section and the
// like, so it renders as the nearest of the three.
export function knownClass(text: string): string {
  return text.replace(/(\\documentclass\s*(?:\[[^\]]*\])?\s*\{)\s*([^}\s]+)\s*\}/, (all, head: string, cls: string) => {
    if (/^(article|report|book)$/.test(cls)) return all;
    return `${head}${/book/i.test(cls) ? "book" : /repr|report|thesis/i.test(cls) ? "report" : "article"}}`;
  });
}

// The last "{" in the body that is never closed (a stray "}" is skipped), or null.
function unclosedBrace(text: string, from: number): number | null {
  const end = text.search(/\\end\s*\{document\}/);
  const open: number[] = [];
  for (let i = from; i < (end < 0 ? text.length : end); i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === "%") {
      const nl = text.indexOf("\n", i);
      if (nl < 0) break;
      i = nl;
    } else if (c === "{") open.push(i);
    else if (c === "}") open.pop();
  }
  return open.pop() ?? null;
}

function cut(text: string, a: number, b: number): string {
  return text.slice(0, a) + text.slice(b);
}

function nameEnd(text: string, p: number): number {
  let i = p + 1;
  if (/[A-Za-z@]/.test(text[i] ?? "")) while (/[A-Za-z@]/.test(text[i] ?? "")) i++;
  else i++;
  return i;
}

function commandName(text: string, p: number): string {
  return text.slice(p, nameEnd(text, p));
}

// The macro the error names, at or just before the reported offset.
function findName(text: string, name: string, off: number): number {
  for (let p = text.lastIndexOf(name, off); p >= 0; p = text.lastIndexOf(name, p - 1)) {
    if (!/[A-Za-z@]/.test(name.slice(-1)) || !/[A-Za-z@]/.test(text[p + name.length] ?? "")) return p;
    if (off - p > 2000) break;
  }
  return -1;
}

/** The end of a command and its arguments: [..], {..}, a braceless \cs argument or "= value". */
export function skipCommand(text: string, p: number): number {
  let i = nameEnd(text, p);
  if (text[i] === "*") i++;
  let first = true;
  for (;;) {
    let j = i;
    while (text[j] === " " || text[j] === "\t") j++;
    if (text[j] === "\n") {
      j++;
      while (text[j] === " " || text[j] === "\t") j++;
      if (text[j] === "\n") return i;
    }
    const c = text[j];
    if (c === "{" || c === "[") {
      const k = balanced(text, j);
      if (k === null) return text.length;
      i = k;
    } else if (c === "=") {
      return lineEnd(text, j);
    } else if (first && c === "\\" && j === i) {
      i = nameEnd(text, j);
    } else return i;
    first = false;
  }
}

/** The index after the group opening at j, or null when it never closes. */
export function balanced(text: string, j: number): number | null {
  const open = text[j];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  for (let i = j; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === "%") {
      const nl = text.indexOf("\n", i);
      if (nl < 0) return null;
      i = nl;
    } else if (c === open) depth++;
    else if (c === close && --depth === 0) return i + 1;
  }
  return null;
}

function matchEnd(text: string, b: number, name: string): number | null {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`\\\\(begin|end)\\s*\\{${esc}\\}`, "g");
  re.lastIndex = b;
  let depth = 0;
  for (let m; (m = re.exec(text)); ) {
    depth += m[1] === "begin" ? 1 : -1;
    if (depth === 0) return m.index + m[0].length;
  }
  return null;
}

// The rest of the line goes too when the command starts the line and the rest is loose text
// ("= 10000 % comment"), not another command or the close of an enclosing argument.
function lineEnd(text: string, i: number): number {
  const nl = text.indexOf("\n", i);
  const e = nl < 0 ? text.length : nl;
  const rest = text.slice(i, e).replace(/(^|[^\\])%.*$/, "$1");
  if (/^\s*\\/.test(rest)) return i;
  let depth = 0;
  for (let k = 0; k < rest.length; k++) {
    if (rest[k] === "\\") k++;
    else if (rest[k] === "{") depth++;
    else if (rest[k] === "}" && --depth < 0) return i;
  }
  return e;
}

// The outermost command on the error's line whose arguments reach the error.
function commandCovering(text: string, off: number): number | null {
  const ls = text.lastIndexOf("\n", off - 1) + 1;
  let found: number | null = null;
  for (let p = text.lastIndexOf("\\", off); p >= ls; p = text.lastIndexOf("\\", p - 1)) {
    if (p > 0 && text[p - 1] === "\\") continue;
    if (skipCommand(text, p) > off) found = p;
  }
  if (found === null && text[off] === "\\") found = off;
  return found;
}

function showMarks(fragment: DocumentFragment, labels: string[]): void {
  if (!labels.length) return;
  const doc = fragment.ownerDocument;
  const walker = doc.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
  const hits: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (/ZZOTSKIP\d+ZZ/.test(n.nodeValue ?? "")) hits.push(n as Text);
  for (const node of hits) {
    const parts = (node.nodeValue ?? "").split(MARK_RE);
    const out = doc.createDocumentFragment();
    parts.forEach((part, i) => {
      if (i % 2 === 0) {
        if (part) out.append(part);
      } else {
        const box = doc.createElement("span");
        box.className = "ot-latex-skipped";
        box.textContent = labels[Number(part)] ?? "…";
        out.append(box);
      }
    });
    node.replaceWith(out);
  }
}
