import { TABLE_ENVS, buildTable, parseTabular, tableContext, type TableModel } from "./latex-tables";
import { TIKZ_ENVS } from "./latex-tikz";
import { chemistry, type ChemMark } from "./latex-chem";
import { NO_ARGS, SILENT, compat, verbatimSpans } from "./latex-compat";

// LaTeX.js stops at the first thing it does not know. This renders anyway: on each error it
// repairs the source at the reported spot (drops the command, unwraps or boxes the environment,
// or skips the paragraph) and tries again, collecting what it skipped.

export interface TolerantLatex {
  fragment: DocumentFragment;
  /** Commands and environments that were skipped or unwrapped, in first-seen order. */
  skipped: string[];
}

/** A label, a parsed table, a drawing kept for later (its source in data-tikz), or a molecule. */
type Mark = string | TableModel | { label: string; tikz: string } | ChemMark;

export interface TolerantOptions {
  /** Label of a skipped paragraph's marker. */
  notShown?: string;
  maxRepairs?: number;
  budgetMs?: number;
  /** A cheaper render for the repair attempts (no math, say); the final one uses render. */
  draft?: (src: string) => DocumentFragment;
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
  const run = attempts(source, render, opts);
  for (let r = run.next(); ; r = run.next()) if (r.done) return r.value;
}

/** The same render, giving the event loop a turn between attempts; null once alive() is false. */
export async function renderTolerantAsync(
  source: string,
  render: (src: string) => DocumentFragment,
  opts: TolerantOptions = {},
  alive: () => boolean = () => true,
): Promise<TolerantLatex | null> {
  const run = attempts(source, render, opts);
  for (let r = run.next(); ; r = run.next()) {
    if (r.done) return r.value;
    await new Promise((ok) => setTimeout(ok, 0));
    if (!alive()) return null;
  }
}

// One render per step: yields after each failed attempt, returns the result or throws.
function* attempts(source: string, render: (src: string) => DocumentFragment, opts: TolerantOptions): Generator<void, TolerantLatex> {
  const maxRepairs = opts.maxRepairs ?? 300;
  const deadline = performance.now() + (opts.budgetMs ?? 5000);
  const skipped = new Set<string>();
  const marks: Mark[] = [];
  let text = chemistry(prepare(source), (m) => {
    marks.push(m);
    return ` ${MARK(marks.length - 1)} `;
  });
  let truncated = false;
  let draft = opts.draft;
  for (let i = 0; ; i++) {
    let failure: unknown = null;
    if (draft) {
      try {
        draft(text);
      } catch (e) {
        failure = e;
      }
      yield;
    }
    if (!failure) {
      try {
        const fragment = render(text);
        showMarks(fragment, marks, (src) => renderCell(text, src, render));
        return { fragment, skipped: [...skipped] };
      } catch (e) {
        failure = e;
        draft = undefined; // it accepted what the real render refuses
      }
    }
    if (i >= maxRepairs || performance.now() > deadline) throw failure;
    let next = repair(text, failure as LatexError, skipped, marks, opts.notShown ?? "…");
    if ((next === null || next === text) && !truncated) {
      truncated = true;
      next = yield* longestPrefix(text, draft ?? render, marks, opts.notShown ?? "…");
    }
    if (next === null || next === text) throw failure;
    text = next;
    yield;
  }
}

// Last resort: keep the longest run of opening paragraphs that renders, and mark the rest.
function* longestPrefix(text: string, render: (src: string) => DocumentFragment, marks: Mark[], notShown: string): Generator<void, string | null> {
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
    yield;
  }
  return lo < 0 ? null : at(lo);
}

/** Exported for tests: one repair step, or null when there is nothing left to try. */
export function repair(text: string, e: LatexError, skipped: Set<string>, marks: Mark[], notShown = "…"): string | null {
  const msg = String(e?.message ?? "");
  const off = e?.location?.start?.offset;
  if (typeof off !== "number") return null;
  const begin = /\\begin\s*\{document\}/.exec(text);
  const bodyStart = begin ? begin.index + begin[0].length : 0;
  const inPreamble = /\\documentclass/.test(text) && (!begin || off < begin.index);
  const mark = (label: Mark) => {
    marks.push(label);
    return ` ${MARK(marks.length - 1)} `;
  };
  // layout and setup commands go without a word: they hide nothing
  const note = (name: string) => {
    if (!SILENT.test(name)) skipped.add(name);
  };

  // A color nothing defines (\colorlet is unknown): defined with a spec that does not fit its model,
  // which LaTeX.js takes as no color, so the text stays and only its color is lost
  const color = /^undefined color '([^']+)'/.exec(msg)?.[1];
  if (color && begin && !inPreamble) {
    const def = `\\definecolor{${color}}{rgb}{0}\n`;
    if (!text.includes(def)) return text.slice(0, begin.index) + def + text.slice(begin.index);
  }

  // A table LaTeX.js cannot read (\cellcolor, an m{} column, an unknown command in a cell) is read here instead
  let m = /^unknown environment: (\S+)/.exec(msg);
  if (!inPreamble && !(m && DRAWING.test(m[1]))) {
    const tables = replaceTablesAt(text, off, bodyStart, /^unknown macro: (\\[A-Za-z@]+)/.exec(msg)?.[1], mark);
    if (tables !== null) return tables;
  }

  // A table that swallowed its own end: all of that kind are read here
  const open = /^\\begin\{(tabular\*?)\} ended by/.exec(msg)?.[1];
  if (open && !inPreamble) {
    const tables = replaceTables(text, open, bodyStart, mark);
    if (tables !== text) return tables;
  }

  // Table commands outside any table: the separators go, and a \multicolumn leaves its text
  const stray = /^misplaced (\\[a-z]+|alignment tab)|^there is no table here/.exec(msg);
  if (stray && off >= bodyStart && !inPreamble) {
    const fixed = strayTableCommand(text, off, stray[1] ?? "\\tabularnewline");
    if (fixed !== null) return fixed;
  }

  if (m) {
    let name = m[1];
    // LaTeX.js names a starred environment without its star
    if (!text.includes(`\\begin{${name}}`) && text.includes(`\\begin{${name}*}`)) name += "*";
    const tag = `\\begin{${name}}`;
    if (!inPreamble && TABLE_ENVS.test(name) && text.indexOf(tag, bodyStart) >= 0) {
      const tables = replaceTables(text, name, bodyStart, mark);
      if (tables !== text) return tables;
    }
    // an unknown table environment of a class we lack (amsdtx's ctab): a column spec and cells
    const spec = new RegExp(`${tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([lcr|@{}p\\d.cmptx\\s]+)\\}`).exec(text.slice(bodyStart));
    if (!inPreamble && !TABLE_ENVS.test(name) && spec && /^[lcr|\s]*[lcr][lcr|\s]*$/.test(spec[1].replace(/p\{[^}]*\}/g, "l"))) {
      const at = bodyStart + spec.index, end = text.indexOf(`\\end{${name}}`, at);
      if (end > at && /&/.test(text.slice(at, end))) {
        const re = new RegExp(`\\\\(begin|end)\\s*\\{${name.replace(/\*/g, "\\*")}\\}`, "g");
        return text.slice(0, bodyStart) + text.slice(bodyStart).replace(re, (_, be: string) => `\\${be}{tabular}`);
      }
    }
    // The position can be inside a macro's expansion, so look anywhere in the body too; an
    // environment only in a preamble macro is left to the drop of that macro, below.
    const inMacro = /\(in the expansion of /.test(msg) && !inPreamble && text.indexOf(tag, bodyStart) < 0;
    if (!inMacro && (text.lastIndexOf(tag, off) >= 0 || text.indexOf(tag, bodyStart) >= 0)) {
      // Every instance at once: one parse per unknown environment, not per use. A theorem keeps its
      // heading and a list its items, so neither is listed.
      const pre = inPreamble && text.lastIndexOf(tag, off) >= 0;
      if (!THEOREM.test(name) && !pre && !listLike(text, tag, name, bodyStart)) skipped.add(name);
      const from = pre ? 0 : bodyStart;
      let out = text;
      for (let b = out.lastIndexOf(tag); b >= from; b = out.lastIndexOf(tag, b - 1)) {
        const end = matchEnd(out, b, name);
        if (pre) {
          out = cut(out, b, end ?? b + tag.length);
        } else if (DRAWING.test(name) && end !== null) {
          out = out.slice(0, b) + mark(TIKZ_ENVS.test(name) ? { label: name, tikz: out.slice(b, end) } : name) + out.slice(end);
        } else {
          let after = b + tag.length;
          let title = "";
          if (out[after] === "[") {
            const k = balanced(out, after) ?? after;
            title = out.slice(after + 1, k - 1);
            after = k;
          }
          // a width argument ({0.5\textwidth}) is no text
          after = numericArgs(out, after);
          if (end === null) out = cut(out, b, after);
          else {
            // A custom list keeps its items as a list; anything else is just unwrapped
            const inner = out.slice(after, out.lastIndexOf("\\end", end - 1));
            const list = /^\s*\\item\b/m.test(inner) && !/\\begin\s*\{/.test(inner.slice(0, inner.search(/\\item\b/)));
            const kind = /\\item\s*\[/.test(inner) ? "description" : /enum/i.test(name) ? "enumerate" : "itemize";
            out = out.slice(0, b) + (list ? `\\begin{${kind}}${inner}\\end{${kind}}` : theoremHead(name, title) + inner) + out.slice(end);
          }
        }
        if (b === 0) break;
      }
      return out;
    }
  }

  // An error inside a macro's expansion is reported where the outermost macro is used: drop that one.
  const outer = [...msg.matchAll(/\(in the expansion of (\\[A-Za-z@]+|\\.)\)/g)].pop()?.[1];
  if (outer && findName(text, outer, off) >= bodyStart) {
    note(outer);
    return dropNames(text, outer, bodyStart);
  }

  // An error inside a document-defined environment: forget the definition, so the environment
  // is unwrapped like an unknown one
  if (outer && /^\\[A-Za-z@]+$/.test(outer)) {
    const env = outer.slice(1);
    const def = new RegExp(`\\\\(re)?newenvironment\\s*\\{${env}\\}`).exec(text);
    if (def && def.index < bodyStart && text.indexOf(`\\begin{${env}}`, bodyStart) >= 0) {
      skipped.add(env);
      return cut(text, def.index, skipCommand(text, def.index));
    }
  }

  // Unbalanced braces: drop the brace that never closes.
  if (/ended by the end of the document|groups need to be balanced|levels of balancing/.test(msg) || /^\{ ended/.test(msg)) {
    const b = unclosedBrace(text, bodyStart);
    if (b !== null) return cut(text, b, b + 1);
  }

  m = /^unknown macro: (\\[A-Za-z@]+|\\.)/.exec(msg);
  if (m) {
    const near = findName(text, m[1], off) >= 0;
    if (near || findName(text, m[1], text.length, Infinity) >= bodyStart) {
      if (!(near && inPreamble)) note(m[1]);
      // In the preamble the whole command goes; in the body its arguments stay as text.
      if (near && inPreamble) return dropStatements(text, m[1], 0, bodyStart);
      // a silent command's arguments are settings, not text: they go with it
      if (SILENT.test(m[1]) && !NO_ARGS.test(m[1])) return dropCommands(text, m[1], bodyStart);
      return dropNames(text, m[1], bodyStart);
    }
  }

  // a call short of an argument, ended by a closing brace: TeX goes on with an empty one too
  if (/^macro \\\S+: (group )?argument expected$/.test(msg) && off !== undefined && /^\s*\}/.test(text.slice(off))) {
    return text.slice(0, off) + "{}" + text.slice(off);
  }

  if (/argument expected/.test(msg) && text[off] === "\\") {
    const q = nameEnd(text, off);
    return text.slice(0, off) + "{" + text.slice(off, q) + "}" + text.slice(q);
  }

  // \newcommand of a command that exists: redefine it
  if (/^command \\\S+ already defined/.test(msg)) {
    const p = commandCovering(text, off);
    if (p !== null && text.startsWith("\\newcommand", p)) return text.slice(0, p) + "\\renewcommand" + text.slice(p + 11);
  }

  // \renewcommand of a command nothing defined: define it instead
  if (/^command \\\S+ undefined/.test(msg)) {
    const p = commandCovering(text, off);
    if (p !== null && text.startsWith("\\renewcommand", p)) return text.slice(0, p) + "\\providecommand" + text.slice(p + 13);
  }

  if (inPreamble) {
    const p = commandCovering(text, off);
    if (p !== null) {
      // the preamble shows nothing itself: what a lost definition breaks shows up in the body
      const name = commandName(text, p);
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
  if (/^(no such length|no such counter|macro \\|command \\\S+ undefined|macro only allowed in preamble)/.test(msg)) {
    const p = commandCovering(text, off);
    if (p !== null && p >= bodyStart) {
      note(commandName(text, p));
      return cut(text, p, skipCommand(text, p));
    }
  }

  // A caption whose float was unwrapped: its text as a line of its own.
  if (/^\\caption outside of a float/.test(msg)) {
    const p = text.lastIndexOf("\\caption", off);
    if (p >= bodyStart && off - p < 40) return text.slice(0, p) + "\\par\\noindent" + text.slice(p + 8).replace(/^\s*\[[^\]]*\]/, "");
  }

  // A URL LaTeX.js refuses: \url shows it as code, \href keeps its text.
  if (/^illegal char in url/.test(msg)) {
    const p = Math.max(text.lastIndexOf("\\url", off), text.lastIndexOf("\\href", off));
    const q = p < 0 ? -1 : text.indexOf("{", p);
    const k = q < 0 ? null : balanced(text, q);
    if (p >= bodyStart && k !== null && k > off) {
      if (text.startsWith("\\url", p)) return text.slice(0, p) + "\\texttt{" + text.slice(q + 1, k - 1).replace(/(^|[^\\])([#%&~_^$])/g, "$1\\$2") + "}" + text.slice(k);
      return text.slice(0, p) + text.slice(k);
    }
  }

  // A label defined twice: the second one goes.
  m = /^label (\S+) already defined/.exec(msg);
  if (m) {
    const at = text.lastIndexOf(`\\label{${m[1]}}`, off + m[1].length + 8);
    if (at >= bodyStart) return cut(text, at, at + m[1].length + 8);
  }

  // A stray "}" goes.
  if (/^extra \}/.test(msg) && off >= bodyStart) {
    const p = text[off] === "}" ? off : text[off - 1] === "}" ? off - 1 : -1;
    if (p >= 0) return cut(text, p, p + 1);
  }

  // An \item outside any list: shown as a bulleted (or labelled) line of its own.
  if (/^lonely \\item/.test(msg) && off >= bodyStart) {
    const p = text.lastIndexOf("\\item", off + 5);
    if (p >= 0 && off - p < 40 && !/[A-Za-z@]/.test(text[p + 5] ?? "")) {
      let q = p + 5;
      while (text[q] === " " || text[q] === "\t") q++;
      const label = text[q] === "[" ? balanced(text, q) : null;
      const head = label ? `\\textbf{${text.slice(q + 1, label - 1)}}` : "\\textbullet";
      return text.slice(0, p) + `\\par\\noindent ${head}\\ ` + text.slice(label ?? q);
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

// Theorem-like environments from a class or package we lack keep a bold heading when unwrapped.
const THEOREM = /^(theorem|lemma|corollary|proposition|definition|example|remark|proof|axiom|notation|exercise|solution|claim|conjecture|satz|korollar|beispiele?|bemerkung|beweise?|folgerung|aufgabe|lösung|th[ée]or[èe]me|d[ée]finition|exemple|remarque|preuve|d[ée]monstration|corollaire)s?\*?$/i;

// An environment whose every use holds a top-level \item: it becomes a list.
function listLike(text: string, tag: string, name: string, from: number): boolean {
  let any = false;
  for (let b = text.indexOf(tag, from); b >= 0; b = text.indexOf(tag, b + 1)) {
    const end = matchEnd(text, b, name);
    if (end === null) return false;
    const inner = text.slice(b + tag.length, text.lastIndexOf("\\end", end - 1));
    if (!/^\s*\\item\b/m.test(inner) || /\\begin\s*\{/.test(inner.slice(0, inner.search(/\\item\b/)))) return false;
    any = true;
  }
  return any;
}

function theoremHead(name: string, title: string): string {
  const base = name.replace(/\*$/, "");
  if (!THEOREM.test(name)) return "";
  const label = base[0].toUpperCase() + base.slice(1);
  return `\\par\\noindent\\textbf{${label}${title ? ` (${title})` : ""}.}\\ `;
}

// Removes every use of a command name in [from, end of text), keeping its arguments.
function dropNames(text: string, name: string, from: number): string {
  const letters = /[A-Za-z@]$/.test(name);
  let out = text;
  for (let p = out.lastIndexOf(name); p >= from; p = out.lastIndexOf(name, p - 1)) {
    if ((!letters || !/[A-Za-z@]/.test(out[p + name.length] ?? "")) && out[p - 1] !== "\\") {
      // "$\x$" must not become "$$", which opens display math
      const math = out[p - 1] === "$" || out[p + name.length] === "$";
      out = out.slice(0, p) + (math ? "{}" : "") + out.slice(numericArgs(out, p + name.length));
    }
    if (p === 0) break;
  }
  return out;
}

// Past the {..} arguments at i that are only numbers or lengths ("{9.3}{11.3}", "{2em}",
// "{0.5\textwidth}"), or a register assignment ("=0pt"), which make no sense as text once their
// command is gone.
function numericArgs(text: string, i: number): number {
  const UNIT = "(?:pt|em|ex|cm|mm|in|bp|pc|sp|dd|cc|mu|%|\\\\(?:(?:text|line|column|paper)(?:width|height)|[hv]size|baselineskip|par(?:indent|skip)|unitlength|fill))";
  const assign = new RegExp(`^\\s*=\\s*-?[\\d.]+\\s*${UNIT}?(?:\\s*(?:plus|minus)\\s*-?[\\d.]+\\s*${UNIT})*`).exec(text.slice(i, i + 60));
  if (assign) return i + assign[0].length;
  const arg = new RegExp(`^\\{\\s*-?[\\d.]*\\s*${UNIT}?\\s*\\}`);
  for (let m; (m = arg.exec(text.slice(i, i + 40))) && /[\d\\]/.test(m[0]); ) i += m[0].length;
  return i;
}

// Removes every use of a command with its arguments, from from on.
function dropCommands(text: string, name: string, from: number): string {
  const letters = /[A-Za-z@]$/.test(name);
  let out = text;
  for (let p = out.lastIndexOf(name); p >= from; p = p > 0 ? out.lastIndexOf(name, p - 1) : -1) {
    if ((!letters || !/[A-Za-z@]/.test(out[p + name.length] ?? "")) && out[p - 1] !== "\\") out = cut(out, p, skipCommand(out, p));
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

// What LaTeX.js would misread before any error: the class, chapter fragments, the preview package.
export function prepare(source: string): string {
  // LaTeX 2.09's \documentstyle is the \documentclass of its day
  source = source.replace(/\\documentstyle(?![A-Za-z@])/, "\\documentclass");
  const cls = /\\documentclass\s*(?:\[[^\]]*\])?\s*\{\s*([^}\s]+)/.exec(source)?.[1] ?? "";
  let text = knownClass(source);
  // A fragment (an \include'd chapter, say) gets a document around it, so it has a preamble for
  // the packages and definitions it needs; one with \chapter needs a class that has chapters.
  if (!/\\documentclass/.test(text) && !/\\begin\s*\{document\}/.test(text)) {
    text = `\\documentclass{${/\\chapter\b/.test(text) ? "book" : "article"}}\n\\begin{document}\n${text}\n\\end{document}\n`;
  }
  // The preview package only crops the PDF: its border setting and environment are not content.
  if (/\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\bpreview\b/.test(text)) {
    text = text
      .replace(/\\setlength\s*\{?\\PreviewBorder\}?\s*\{[^}]*\}/g, "")
      .replace(/\\PreviewEnvironment\s*\{[^}]*\}/g, "")
      .replace(/\\(begin|end)\s*\{preview\}/g, "");
  }
  text = impliedPackages(text);
  // enumitem's inline lists (enumerate* and so on) show as ordinary lists, and its list options
  // ("[noitemsep]", "[1.]") would read as text before the first \item
  text = text.replace(/\\(begin|end)\s*\{(itemize|enumerate|description)\*\}/g, "\\$1{$2}");
  text = text.replace(/(\\begin\s*\{(?:itemize|enumerate|description)\})\s*\[[^\]\n]*\]/g, "$1");
  // the equation counter numbered displays use, reset as the class or \numberwithin says
  const within = /\\numberwithin\s*\{equation\}\s*\{(\w+)\}/.exec(text)?.[1]
    ?? (/\\documentclass\s*(?:\[[^\]]*\])?\s*\{(book|report)\}/.test(text) ? "chapter" : "");
  text = displayMath(intertext(simpleDefs(compat(text, cls))));
  if (/\\otEq\{/.test(text) && !/\\newcounter\s*\{equation\}/.test(text)) {
    const counter = within
      ? `\\newcounter{equation}[${within}]\\renewcommand{\\theequation}{\\the${within}.\\arabic{equation}}`
      : "\\newcounter{equation}";
    text = text.replace(/\\begin\s*\{document\}/, (b) => counter + "\n" + b);
  }
  return text;
}

// Packages a document uses without loading them itself (a local .sty, a master file we lack):
// hyperref, graphicx, multicol, csquotes. LaTeX.js has them all.
function impliedPackages(text: string): string {
  const cls = /\\documentclass\s*(\[[^\]]*\])?\s*\{[^}]*\}/.exec(text);
  if (!cls) return text;
  const loads = (pkg: string) => new RegExp(`\\\\usepackage\\s*(\\[[^\\]]*\\])?\\s*\\{[^}]*\\b${pkg}\\b`).test(text);
  let add = "";
  if (!loads("hyperref") && (/\\(href|hypersetup)(?![A-Za-z@])/.test(text) || (/\\url(?![A-Za-z@])/.test(text) && !loads("url")))) add += "\\usepackage{hyperref}";
  if (/\\(includegraphics|resizebox|rotatebox)(?![A-Za-z@])/.test(text) && !loads("graphicx") && !loads("graphics")) add += "\\usepackage{graphicx}";
  if (/\\begin\s*\{multicols\*?\}/.test(text) && !loads("multicol")) add += "\\usepackage{multicol}";
  if (/\\enquote(?![A-Za-z@])/.test(text) && !loads("csquotes")) add += "\\usepackage{csquotes}";
  if (/\\(toprule|midrule|bottomrule|cmidrule|addlinespace|specialrule)(?![A-Za-z@])/.test(text) && !loads("booktabs")) add += "\\usepackage{booktabs}";
  if (/\\multirow(?![A-Za-z@])/.test(text) && !loads("multirow")) add += "\\usepackage{multirow}";
  const at = cls.index + cls[0].length;
  return add ? text.slice(0, at) + add + text.slice(at) : text;
}

// amsmath display environments, which LaTeX.js does not have, as \[..\] holding KaTeX's
// matching inner environment. Numbered rows carry a mark the render turns into a number.
const NUMBERED = new Set(["equation", "align", "flalign", "gather", "multline", "alignat", "eqnarray"]);
const NUMBERED_ROWS: Record<string, [string, string]> = {
  align: ["\\begin{align}", "\\end{align}"], flalign: ["\\begin{align}", "\\end{align}"],
  eqnarray: ["\\begin{align}", "\\end{align}"], gather: ["\\begin{gather}", "\\end{gather}"],
  alignat: ["\\begin{alignat}", "\\end{alignat}"],
};
const ROW_MARKS = /\\(label|tag\*?)\s*\{(?:[^{}]|\{[^{}]*\})*\}|\\(nonumber|notag)(?![A-Za-z])/g;

/** A display row without its \label, \tag and \notag, ending in its mark: \otEq{label} for the
 *  next number, \otTag{label}{text} for its own tag, or none. */
function rowMark(row: string, numbered: boolean, none: string): string {
  const label = /\\label\s*\{([^{}]*)\}/.exec(row)?.[1].trim() ?? "";
  const tag = /\\tag(\*?)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/.exec(row);
  const notag = /\\(nonumber|notag)(?![A-Za-z])/.test(row);
  const rest = row.replace(ROW_MARKS, "");
  if (tag) return `${rest} \\otTag${tag[1]}{${label}}{${tag[2]}}`;
  return numbered && !notag ? `${rest} \\otEq{${label}}` : `${rest}${none ? " " + none : ""}`;
}

/** The rows of an alignment, split at its own \\ (not those of an inner environment or group). */
export function splitRows(body: string): { rows: string[]; seps: string[] } {
  const rows: string[] = [], seps: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === "%") i = body.indexOf("\n", i) < 0 ? body.length : body.indexOf("\n", i);
    else if (c === "\\") {
      const env = /^\\(begin|end)\s*\{/.exec(body.slice(i, i + 8));
      if (env) { depth += env[1] === "begin" ? 1 : -1; i += env[1].length; continue; }
      if (body[i + 1] === "\\" && depth === 0) {
        const sep = /^\\\\\*?(?:\s*\[[^\]]*\])?/.exec(body.slice(i))![0];
        rows.push(body.slice(from, i));
        seps.push(sep);
        i += sep.length - 1;
        from = i + 1;
        continue;
      }
      i++;
    }
  }
  rows.push(body.slice(from));
  return { rows, seps };
}

const MATH_ENVS: Record<string, [string, string]> = {
  equation: ["", ""], displaymath: ["", ""], math: ["", ""],
  align: ["\\begin{aligned}", "\\end{aligned}"], flalign: ["\\begin{aligned}", "\\end{aligned}"],
  eqnarray: ["\\begin{array}{rcl}", "\\end{array}"],
  gather: ["\\begin{gathered}", "\\end{gathered}"], multline: ["\\begin{gathered}", "\\end{gathered}"],
  alignat: ["\\begin{alignedat}", "\\end{alignedat}"],
};

// amsmath's \intertext{...} sets text between two rows of an alignment; KaTeX lacks it, so the
// display ends before it and starts again after it
export function intertext(text: string): string {
  const re = /\\begin\s*\{(align|flalign|alignat|gather|aligned|gathered)(\*?)\}/g;
  let out = "", last = 0;
  for (let m; (m = re.exec(text)); ) {
    const env = m[1] + m[2];
    const end = text.indexOf(`\\end{${env}}`, re.lastIndex);
    if (end < 0) continue;
    const body = text.slice(re.lastIndex, end);
    if (!/\\intertext\s*\{/.test(body)) continue;
    // an aligned inside \[...\] closes with the display
    const inner = m[1] === "aligned" || m[1] === "gathered";
    const open = /\\\[\s*$/.exec(text.slice(0, m.index));
    if (inner && !open) continue;
    const close = inner ? /^\s*\\\]/.exec(text.slice(end + env.length + 6)) : null;
    if (inner && !close) continue;
    const begin = inner ? `\\[\\begin{${env}}` : `\\begin{${env}}`;
    const finish = inner ? `\\end{${env}}\\]` : `\\end{${env}}`;
    let rows = "", i = 0;
    for (let t; (t = /\\intertext\s*\{/.exec(body.slice(i))); ) {
      const at = i + t.index, g = balanced(body, at + t[0].length - 1);
      if (g === null) break;
      rows += body.slice(i, at) + finish + "\n" + body.slice(at + t[0].length, g - 1) + "\n" + begin;
      i = g;
    }
    const from = inner ? open!.index : m.index;
    const to = end + env.length + 6 + (close ? close[0].length : 0);
    out += text.slice(last, from) + begin + rows + body.slice(i) + finish;
    last = to;
    re.lastIndex = to;
  }
  return out + text.slice(last);
}

export function displayMath(text: string): string {
  const re = /\\begin\s*\{(equation|displaymath|math|align|flalign|eqnarray|gather|multline|alignat)(\*?)\}/g;
  let out = "";
  let i = 0;
  const verbatim = verbatimSpans(text);
  for (let m; (m = re.exec(text)); ) {
    const at0 = m.index;
    if (text[at0 - 1] === "\\" || inComment(text, at0) || verbatim.some(([a, b]) => at0 > a && at0 < b)) continue;
    const name = m[1] + m[2];
    const end = matchEnd(text, m.index, name);
    if (end === null) continue;
    let at = m.index + m[0].length;
    let arg = "";
    if (m[1] === "alignat" && text[at] === "{") {
      const k = balanced(text, at) ?? at;
      arg = text.slice(at, k);
      at = k;
    }
    let body = text.slice(at, text.lastIndexOf("\\end", end - 1)).replace(/(\\\\\s*)+$/, "");
    const numbered = !m[2] && NUMBERED.has(m[1]);
    let [open, close] = MATH_ENVS[m[1]];
    if (m[1] === "math") body = body.replace(ROW_MARKS, "");
    else if (numbered && NUMBERED_ROWS[m[1]]) {
      // one number per row: KaTeX's numbered environment, each row tagged or \notag
      [open, close] = NUMBERED_ROWS[m[1]];
      const { rows, seps } = splitRows(body);
      body = rows.map((row, k) => rowMark(row, true, "\\notag") + (seps[k] ?? "")).join("");
    } else body = rowMark(body, numbered, "");
    const [l, r] = m[1] === "math" ? ["\\(", "\\)"] : ["\\[", "\\]"];
    out += text.slice(i, m.index) + `${l}${open}${arg}${body}${close}${r}`;
    i = end;
    re.lastIndex = end;
  }
  return out + text.slice(i);
}

function inComment(text: string, p: number): boolean {
  const line = text.slice(text.lastIndexOf("\n", p - 1) + 1, p);
  return /(^|[^\\])%/.test(line);
}

// \def and \let, which LaTeX.js does not have, as \providecommand where the form is simple:
// \def\x#1#2{body} (undelimited parameters) and \let\a\b / \let\a=\b.
export function simpleDefs(text: string): string {
  // \newcommand{\nipkg}{\textsf}: an alias, whose arguments follow its uses
  text = text.replace(/\\(?:newcommand|providecommand)\*?\s*(?:\{\s*(\\[A-Za-z@]+)\s*\}|(\\[A-Za-z@]+))\s*\{\s*(\\[A-Za-z@]+)\s*\}/g, (_, a?: string, b?: string, to?: string) => `\\let${a ?? b}${to}`);
  let out = "";
  let i = 0;
  const re = /\\(def|gdef|edef|xdef|let|global\\let)(?![A-Za-z@])\s*(\\[A-Za-z@]+|\\.)/g;
  for (let m; (m = re.exec(text)); ) {
    if (text[m.index - 1] === "\\") continue;
    let j = m.index + m[0].length;
    let repl: string | null = null;
    if (m[1].endsWith("let")) {
      const t = /^\s*=?\s*(\\[A-Za-z@]+|\\.|[^\s\\{}%])/.exec(text.slice(j));
      if (t) {
        j += t[0].length;
        if (/^\\(relax|undefined)$/.test(t[1])) repl = `\\providecommand{${m[2]}}{}`;
        else {
          // An alias: later uses of the name become the target, so arguments still follow it.
          const name = m[2].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const tail = text.slice(j).replace(new RegExp(`${name}(?![A-Za-z@])`, "g"), t[1]);
          return simpleDefs(out + text.slice(i, m.index) + tail);
        }
      }
    } else {
      // \def\intab*{...}: a name that must be followed by "*" is the name alone, with its uses
      const delim = /^[^#{}\\\sA-Za-z%]{1,3}(?=\{)/.exec(text.slice(j));
      const dEnd = delim ? balanced(text, j + delim[0].length) : null;
      if (delim && dEnd !== null) {
        const use = new RegExp((m[2] + delim[0]).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g");
        const def = `\\providecommand{${m[2]}}${text.slice(j + delim[0].length, dEnd)}`;
        return simpleDefs(out + text.slice(i, m.index) + def + text.slice(dEnd).replace(use, m[2] + " "));
      }
      const params = /^(#[1-9])*/.exec(text.slice(j))![0];
      const k = j + params.length;
      const okParams = params.split("#").slice(1).every((d, n) => Number(d) === n + 1);
      if (okParams && text[k] === "{") {
        const end = balanced(text, k);
        if (end !== null) {
          const n = params.length / 2;
          repl = `\\providecommand{${m[2]}}${n ? `[${n}]` : ""}${text.slice(k, end)}`;
          j = end;
        }
      }
    }
    if (repl === null) continue;
    out += text.slice(i, m.index) + repl;
    i = j;
    re.lastIndex = j;
  }
  return out + text.slice(i);
}

// LaTeX.js knows article, report and book; any other class leaves it without \section and the
// like, so it renders as the nearest of the three.
export function knownClass(text: string): string {
  return text.replace(/(\\documentclass\s*(?:\[[^\]]*\])?\s*\{)\s*([^}\s]+)\s*\}/, (all, head: string, cls: string) => {
    if (/^(article|report|book)$/.test(cls)) return all;
    // chapters the document uses but does not define: report, or book with its matter divisions
    const chapters = /\\chapter\b/.test(text) && !/\\(newcommand|renewcommand|providecommand|def|let|newcounter)\s*\{?\\?chapter\b/.test(text);
    if (chapters && !/book|repr|report|thesis/i.test(cls)) return `${head}${/\\(frontmatter|mainmatter)\b/.test(text) ? "book" : "report"}}`;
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
function findName(text: string, name: string, off: number, reach = 2000): number {
  for (let p = text.lastIndexOf(name, off); p >= 0; p = p > 0 ? text.lastIndexOf(name, p - 1) : -1) {
    if (!/[A-Za-z@]/.test(name.slice(-1)) || !/[A-Za-z@]/.test(text[p + name.length] ?? "")) return p;
    if (off - p > reach) break;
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
  // lastIndexOf(x, -1) finds index 0 again, hence the p > 0 guards
  for (let p = text.lastIndexOf("\\", off); p >= ls; p = p > 0 ? text.lastIndexOf("\\", p - 1) : -1) {
    if (p > 0 && text[p - 1] === "\\") continue;
    if (skipCommand(text, p) > off) found = p;
  }
  if (found === null && text[off] === "\\") found = off;
  return found;
}

function showMarks(fragment: DocumentFragment, marks: Mark[], renderCell: (src: string) => Node): void {
  if (!marks.length) return;
  const doc = fragment.ownerDocument;
  const walker = doc.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
  const hits: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (/ZZOTSKIP\d+ZZ/.test(n.nodeValue ?? "")) hits.push(n as Text);
  for (const node of hits) {
    const parts = (node.nodeValue ?? "").split(MARK_RE);
    const out = doc.createDocumentFragment();
    let blocks = 0;
    parts.forEach((part, i) => {
      if (i % 2 === 0) {
        if (part) out.append(part);
        return;
      }
      const m = marks[Number(part)];
      if (m !== undefined && typeof m !== "string" && "svg" in m) {
        out.append(molecule(doc, m));
        return;
      }
      if (m !== undefined && typeof m !== "string" && !("tikz" in m)) {
        out.append(buildTable(doc, m, renderCell));
        blocks++;
        return;
      }
      const box = doc.createElement("span");
      box.className = "ot-latex-skipped";
      if (typeof m === "object") {
        box.textContent = m.label;
        box.dataset.tikz = m.tikz;
      } else box.textContent = m ?? "…";
      out.append(box);
    });
    // A table alone in its paragraph replaces the paragraph.
    const p = node.parentElement;
    if (blocks && p && p.childNodes.length === 1 && /^(P|P-LATEX)$/i.test(p.tagName) && !(node.nodeValue ?? "").replace(MARK_RE, "").trim()) p.replaceWith(out);
    else node.replaceWith(out);
  }
}

// A chemfig drawing, with \chemname's caption under it
function molecule(doc: Document, m: ChemMark): Node {
  const svg = m.svg ? new DOMParser().parseFromString(m.svg, "image/svg+xml").documentElement : null;
  if (!svg || svg.localName !== "svg") {
    const box = doc.createElement("span");
    box.className = "ot-latex-skipped";
    box.textContent = m.label;
    return box;
  }
  const wrap = doc.createElement("span");
  wrap.className = "ot-latex-chem";
  wrap.append(doc.importNode(svg, true));
  if (m.name) {
    const cap = doc.createElement("span");
    cap.className = "ot-latex-chem-name";
    cap.textContent = m.name;
    wrap.append(cap);
  }
  return wrap;
}

// Replaces each table environment, in document order, with a mark holding its parsed model.
function replaceTables(text: string, name: string, from: number, mark: (m: Mark) => string): string {
  const tag = `\\begin{${name}}`;
  let out = text;
  for (let b = out.indexOf(tag, from); b >= 0; b = out.indexOf(tag, b + 1)) {
    const end = matchEnd(out, b, name);
    if (end === null) break;
    const close = out.lastIndexOf("\\end", end - 1);
    const model = parseTabular(name, out.slice(b + tag.length, close), tableContext(out, b));
    if (!model) continue;
    const m = mark(model);
    out = out.slice(0, b) + m + out.slice(end);
    b += m.length - 1;
  }
  return out;
}

// A table cell, rendered with the document's preamble so its macros are known.
function strayTableCommand(text: string, off: number, command: string): string | null {
  if (command === "alignment tab") {
    const p = text.lastIndexOf("&", off);
    if (p < 0 || off - p > 3) return null;
    // the rest of its paragraph too, up to an environment: one parse per row, not per cell
    const stop = /\n[ \t]*\n|\\begin\s*\{|\$/.exec(text.slice(p));
    const end = stop ? p + stop.index : text.length;
    return text.slice(0, p) + text.slice(p, end).replace(/(^|[^\\])&/g, "$1 ") + text.slice(end);
  }
  const p = text.lastIndexOf(command, off);
  if (p < 0 || off - p > command.length + 3) return null;
  let q = p + command.length;
  if (command === "\\multicolumn") {
    for (let n = 0; n < 2; n++) {
      while (/\s/.test(text[q] ?? "")) q++;
      const k = text[q] === "{" ? balanced(text, q) : null;
      if (k === null) return cut(text, p, p + command.length);
      q = k;
    }
  } else if (command !== "\\hline") q = skipCommand(text, p);
  return text.slice(0, p) + " " + text.slice(q);
}

// The outermost tabular holding the position, and every other one using the same command.
function replaceTablesAt(text: string, off: number, from: number, command: string | undefined, mark: (m: Mark) => string): string | null {
  const uses = command ? new RegExp(`${command.replace("\\", "\\\\")}(?![A-Za-z@])`) : null;
  const begins = /\\begin\s*\{(tabular\*?)\}/g;
  begins.lastIndex = from;
  let out = "", at = 0, found = false;
  for (let b; (b = begins.exec(text)); ) {
    const end = matchEnd(text, b.index, b[1]);
    if (end === null) continue;
    const here = b.index <= off && off <= end;
    if (here || uses?.test(text.slice(b.index, end))) {
      const model = parseTabular(b[1], text.slice(begins.lastIndex, text.lastIndexOf("\\end", end - 1)), tableContext(text, b.index));
      if (model) {
        out += text.slice(at, b.index) + mark(model);
        at = end;
        found ||= here;
      }
    }
    begins.lastIndex = end;
  }
  return found ? out + text.slice(at) : null;
}

function renderCell(text: string, cell: string, render: (src: string) => DocumentFragment): Node {
  const begin = /\\begin\s*\{document\}/.exec(text);
  let preamble = begin ? text.slice(0, begin.index) : "";
  // a footnote in \author would show again in every cell
  for (const name of ["\\title", "\\author", "\\date"]) preamble = dropCommands(preamble, name, 0);
  const src = begin ? `${preamble}\\begin{document}\n${cell}\n\\end{document}\n` : cell;
  try {
    const frag = renderTolerant(src, render, { budgetMs: 300, maxRepairs: 20 }).fragment;
    const body = (frag.firstElementChild?.classList.contains("body") ? frag.firstElementChild : null) ?? frag;
    const kids = [...body.childNodes].filter((n) => n.nodeType !== 3 || n.nodeValue?.trim());
    const only = kids.length === 1 && kids[0].nodeType === 1 && /^(P|P-LATEX)$/i.test((kids[0] as Element).tagName) ? kids[0] : null;
    const out = body.ownerDocument!.createDocumentFragment();
    out.append(...(only ? [...only.childNodes] : kids));
    return out;
  } catch {
    return document.createTextNode(cell);
  }
}
