// What a TikZ drawing needs from its document: the preamble statements that set TikZ up
// (libraries, styles, colours, macros), so tikzkit can draw each picture on its own.

/** Environments tikzkit draws; other drawings stay boxed. */
export const TIKZ_ENVS = /^(tikzpicture|circuitikz)$/;

const SETUP = /\\(usetikzlibrary|usepgfplotslibrary|tikzset|tikzstyle|pgfplotsset|definecolor|colorlet|newcommand|renewcommand|providecommand|def|pgfmathsetmacro|pgfmathsetlengthmacro|pgfmathtruncatemacro|tdplotsetmaincoords|usepackage)\b/g;
const PACKAGES = /^(tikz|pgfplots|tikz-cd|circuitikz|tikz-3dplot|tkz-euclide|xcolor|amsmath|amssymb|amsfonts|graphicx)$/;

/** The TikZ setup statements of the preamble (and of the body before `upTo`), in order. */
export function tikzSetup(source: string, upTo = source.length): string {
  const text = stripComments(source.slice(0, upTo));
  const begin = /\\begin\s*\{document\}/.exec(text);
  const out: string[] = [];
  for (const m of text.matchAll(SETUP)) {
    const at = m.index;
    const inBody = begin !== null && at > begin.index;
    // In the body, only definitions made before the picture count.
    if (inBody && !/^(def|newcommand|pgfmathsetmacro|pgfmathtruncatemacro|definecolor|colorlet|tikzset)$/.test(m[1])) continue;
    const end = statementEnd(text, at + m[0].length, m[1]);
    const stmt = text.slice(at, end);
    if (m[1] === "usepackage") {
      const pkgs = /\{([^}]*)\}\s*$/.exec(stmt)?.[1].split(",").map((p) => p.trim()).filter((p) => PACKAGES.test(p));
      if (pkgs?.length) out.push(`\\usepackage{${pkgs.join(",")}}`);
      continue;
    }
    out.push(stmt);
  }
  return out.join("\n");
}

// A statement runs through its [..] and {..} groups; definitions first take the macro's name
// (and \def its parameter text).
function statementEnd(text: string, i: number, kind: string): number {
  if (/^(def|newcommand|renewcommand|providecommand|pgfmath\w+)$/.test(kind)) {
    let j = skipSpace(text, i);
    if (text[j] === "*") j = skipSpace(text, j + 1);
    if (text[j] === "\\") {
      j++;
      if (/[A-Za-z@]/.test(text[j] ?? "")) while (j < text.length && /[A-Za-z@]/.test(text[j])) j++;
      else j++;
      i = j;
    }
    if (kind === "def") {
      const brace = text.indexOf("{", i);
      if (brace >= 0 && /^[#0-9\s]*$/.test(text.slice(i, brace))) i = brace;
    }
  }
  for (;;) {
    let j = skipSpace(text, i);
    if (text[j] === "\n") {
      // a group may start on the next line, never after a blank one
      const k = skipSpace(text, j + 1);
      if (text[k] !== "{" && text[k] !== "[") return i;
      j = k;
    }
    if (text[j] === "=" && kind === "tikzstyle") j = skipSpace(text, j + 1);
    if (text[j] !== "{" && text[j] !== "[") return i;
    const end = group(text, j);
    if (end === null) return text.length;
    i = end;
  }
}

function skipSpace(text: string, i: number): number {
  while (i < text.length && (text[i] === " " || text[i] === "\t")) i++;
  return i;
}

function group(text: string, at: number): number | null {
  const open = text[at];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") {
      i++;
      continue;
    }
    if (c === open) depth++;
    else if (c === close && --depth === 0) return i + 1;
  }
  return null;
}

function stripComments(text: string): string {
  return text.replace(/(^|[^\\])%[^\n]*/g, "$1");
}
