// Compatibility for what LaTeX.js lacks but documents use all the time: TeX conditionals with a
// known outcome, theorem environments from a missing class or .sty, and common package macros
// given as plain definitions. Applied once, before the first parse.
import { siunitx } from "./latex-siunitx";
import { OWN_TABULAR, tableContext } from "./latex-tables";

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Commands whose loss hides nothing: layout, fonts, page style, metadata, package setup. */
export const SILENT = new RegExp(
  "^\\\\(" +
    [
      "\\w*penalty", "[hv]badness", "tolerance", "emergencystretch", "x?spaceskip", "[hv]fuzz", "(left|right)skip",
      "parfillskip", "baselinestretch", "linespread", "raggedbottom", "flushbottom", "sloppy", "fussy",
      "(non)?frenchspacing", "hyphenation", "pdf[A-Za-z]*", "hypersetup", "urlstyle", "(define|xdefine)color",
      "colorlet", "newcolumntype", "sisetup", "addcontentsline", "addtocontents", "makeindex", "printindex",
      "makeglossar(y|ies)", "printglossar(y|ies)", "goodbreak", "(no)?pagebreak", "(no)?linebreak", "enlargethispage",
      "pagestyle", "thispagestyle", "pagenumbering", "fancy(head|foot|hf|pagestyle)", "[lcr](head|foot)",
      "(head|foot)rulewidth", "(new|restore)?geometry", "set(main|sans|mono|math)font", "newfontfamily",
      "setmainlanguage", "setotherlanguages?", "babelprovide", "lst(set|definestyle|definelanguage|loadlanguages)",
      "usemintedstyle", "setminted", "captionsetup", "DeclareCaption\\w*", "setkomafont", "addtokomafont",
      "KOMAoptions?", "setcapindent", "titleformat", "titlespacing", "titlecontents", "setlist", "newlist",
      "setitemize", "setenumerate", "graphicspath", "DeclareGraphicsExtensions", "tikzset", "pgfplotsset",
      "usetikzlibrary", "usepgfplotslibrary", "tikzstyle", "usetkzobj", "PassOptionsToPackage", "PassOptionsToClass",
      "RequirePackage", "ProvidesPackage", "ProvidesFile", "NeedsTeXFormat", "ExecuteOptions", "ProcessOptions",
      "bibliographystyle", "addbibresource", "bibliography", "printbibliography", "publication[a-z]+",
      "OnlyDescription", "AlsoImplementation", "(En|Dis)ableCrossrefs", "CodelineIndex", "PageIndex", "RecordChanges",
      "CodelineNumbered", "GetFileInfo", "CheckSum", "CharacterTable", "DeclareUnicodeCharacter", "DeclareFont\\w*",
      "SetSymbolFont", "SetMathAlphabet", "DeclareSymbolFont\\w*", "DeclareMathSymbol", "AtEndDocument", "numberwithin",
      "counterwithin", "counterwithout", "theoremstyle", "newtheoremstyle", "swapnumbers", "allowdisplaybreaks",
      "crefname", "Crefname", "setuptodonotes", "setlength", "addtolength", "settowidth", "settoheight", "setcounter",
      "addtocounter", "def", "gdef", "edef", "xdef", "let", "providecommand", "renewcommand", "makeatletter",
      "makeatother", "newif", "fi", "else", "relax", "selectlanguage", "xindex", "index", "glossary", "label",
      "markboth", "markright", "chaptermark", "sectionmark", "setsecnumdepth", "settocdepth", "maxtocdepth",
      "tubcommand", "vskip", "hskip", "kern", "vspace\\*?", "hspace\\*?", "strut", "nobreak", "unskip", "leavevmode",
      "SetWatermark\\w*", "hyphenchar", "looseness", "spaceskip", "acvHeaderSocialSep", "colorizedSection",
      "setlrmarginsandblock", "setulmarginsandblock", "checkandfixthelayout", "frontmatter", "mainmatter",
      "backmatter", "titlehead", "subject", "publishers", "uppertitleback", "lowertitleback", "dedication",
      "extratitle", "address", "signature", "backaddress", "location", "telephone", "name", "position", "mobile",
      "homepage", "github", "linkedin", "quote", "photo", "makecvfooter", "recipient", "letterdate", "lettertitle",
      "letteropening", "letterclosing", "letterenclosure", "AtBeginDocument", "pgf[A-Za-z]*", "tikz[A-Za-z]*",
      "(Renew|New|Declare)CommandCopy", "MaybeStop", "StopEventually", "Finale", "columnbreak", "columnseprule",
      "fontsize", "selectfont", "font(family|series|shape)", "usefont", "new(dimen|skip|count|toks|box|muskip)",
      "DeclareSIUnit", "protect", "customer", "typeout", "catcode", "protected", "wlog", "message", "ProvidesClass", "MakeShortVerb", "DeleteShortVerb", "setkomavar", "newkomavar",
    ].join("|") +
    ")$",
);

/** Silent commands that take no argument: what follows them is not theirs. */
export const NO_ARGS = /^\\(relax|fi|else|protect|makeat(letter|other)|sloppy|fussy|raggedbottom|flushbottom|(non)?frenchspacing|strut|nobreak|unskip|leavevmode|goodbreak|(no)?pagebreak|(no)?linebreak|columnbreak|frontmatter|mainmatter|backmatter|selectfont|printindex|makeindex|makeglossar(y|ies)|printglossar(y|ies)|printbibliography|xspace|MaybeStop|OnlyDescription|AlsoImplementation|(En|Dis)ableCrossrefs|CodelineIndex|PageIndex|RecordChanges|CodelineNumbered|makecvfooter|checkandfixthelayout)$/;

// A TeX conditional whose outcome is known here: \iffalse, \iftrue, the engine tests, \newif flags.
const ENGINE: Record<string, boolean> = { pdf: true, pdftex: true, PDFTeX: true, xetex: false, XeTeX: false, luatex: false, LuaTeX: false };

export function conditionals(text: string): string {
  const flags: Record<string, boolean> = {};
  for (const m of text.matchAll(/\\newif\s*\\if([A-Za-z@]+)/g)) flags[m[1]] = false;
  for (const name of Object.keys(flags)) {
    // the last setting in the preamble decides
    const sets = [...text.matchAll(new RegExp(`\\\\${esc(name)}(true|false)(?![A-Za-z@])`, "g"))];
    if (sets.length) flags[name] = sets[sets.length - 1][1] === "true";
  }
  const known = (name: string): boolean | undefined =>
    name === "false" ? false : name === "true" ? true : name in ENGINE ? ENGINE[name] : flags[name];
  // a conditional token: \ifxyz, not \iff or the \ifthenelse kind of macro
  const COND = /\\(if[A-Za-z@]*|else|fi|or)(?![A-Za-z@])/g;
  const MACRO = /^if(f|thenelse|boolexpr|bool|strequal|strempty|defstring|defempty|def|undef|csdef|csundef|numcomp|dimcomp|defmacro|csmacro|toggle|blank|numequal|numgreater|numless|ltxcounter|defcounter|deflength|dimequal)$/;
  for (let pass = 0; pass < 50; pass++) {
    let changed = false;
    COND.lastIndex = 0;
    for (let m; (m = COND.exec(text)); ) {
      if (!m[1].startsWith("if") || MACRO.test(m[1]) || text[m.index - 1] === "\\" || /\\(new|provide|renew)?if\s*$/.test(text.slice(Math.max(0, m.index - 8), m.index))) continue;
      const truth = known(m[1].slice(2));
      if (truth === undefined) continue;
      // find this conditional's \else and \fi, counting nested ones
      let depth = 0, elseAt = -1, fiAt = -1;
      const inner = new RegExp(COND.source, "g");
      inner.lastIndex = m.index + m[0].length;
      for (let t; (t = inner.exec(text)); ) {
        if (text[t.index - 1] === "\\") continue;
        if (t[1].startsWith("if")) {
          if (!MACRO.test(t[1])) depth++;
        } else if (t[1] === "fi") {
          if (depth-- === 0) {
            fiAt = t.index;
            break;
          }
        } else if (t[1] === "else" && depth === 0 && elseAt < 0) elseAt = t.index;
      }
      if (fiAt < 0) continue;
      const thenPart = text.slice(m.index + m[0].length, elseAt < 0 ? fiAt : elseAt);
      const elsePart = elseAt < 0 ? "" : text.slice(elseAt + 5, fiAt);
      text = text.slice(0, m.index) + (truth ? thenPart : elsePart) + text.slice(fiAt + 3);
      changed = true;
      break;
    }
    if (!changed) break;
  }
  // the flags themselves have no use any more
  for (const name of Object.keys(flags)) {
    if (new RegExp(`\\\\if${esc(name)}(?![A-Za-z@])`).test(text.replace(/\\newif\s*\\if[A-Za-z@]+/g, ""))) continue;
    text = text.replace(new RegExp(`\\\\newif\\s*\\\\if${esc(name)}(?![A-Za-z@])|\\\\${esc(name)}(true|false)(?![A-Za-z@])`, "g"), "");
  }
  return text;
}

// Theorem-like environments, and their heading, when no definition of them is at hand.
const THEOREM_LABELS: Record<string, string> = {
  thm: "Theorem", theo: "Theorem", lem: "Lemma", cor: "Corollary", coro: "Corollary", prop: "Proposition",
  defn: "Definition", defi: "Definition", dfn: "Definition", rem: "Remark", rmk: "Remark", ex: "Example",
  exa: "Example", exmp: "Example", expl: "Example", conj: "Conjecture", nota: "Notation", obs: "Observation",
  satz: "Satz", korollar: "Korollar", beispiel: "Beispiel", bemerkung: "Bemerkung", folgerung: "Folgerung",
  aufgabe: "Aufgabe", lösung: "Lösung", theoreme: "Théorème", théorème: "Théorème", exemple: "Exemple",
  remarque: "Remarque", corollaire: "Corollaire",
};
const THEOREM_NAMES = /^(theorem|lemma|corollary|proposition|definition|example|remark|axiom|notation|exercise|solution|claim|conjecture|observation|assumption|fact|problem|question|hypothesis|satz|korollar|beispiele?|bemerkung|folgerung|aufgabe|lösung|th[ée]or[èe]me|d[ée]finition|exemple|remarque|corollaire|thm|theo|lem|cor|coro|prop|defn|defi|dfn|rem|rmk|ex|exa|exmp|expl|conj|nota|obs)s?$/i;

function label(name: string): string {
  const base = name.toLowerCase().replace(/s$/, "");
  const l = THEOREM_LABELS[base] ?? THEOREM_LABELS[name.toLowerCase()] ?? name;
  return l[0].toUpperCase() + l.slice(1);
}

function defined(text: string, name: string): boolean {
  const n = esc(name);
  return new RegExp(`\\\\(newtheorem|newenvironment|renewenvironment|declaretheorem|NewDocumentEnvironment|newmdtheoremenv|newtcbtheorem)\\*?\\s*(\\[[^\\]]*\\])?\\s*\\{${n}\\}`).test(text);
}

/** \newtheorem lines for theorem environments that are used but never defined. */
export function theoremDefs(text: string, body: string): string {
  let defs = "";
  const seen = new Set<string>();
  for (const m of body.matchAll(/\\begin\s*\{([^}*]+)(\*?)\}/g)) {
    const name = m[1] + m[2];
    if (seen.has(name)) continue;
    seen.add(name);
    if (defined(text, name)) continue;
    // proofs and starred ones are left to the repair, which unwraps them under their heading
    if (THEOREM_NAMES.test(m[1]) && !m[2]) defs += `\\newtheorem{${name}}{${label(m[1])}}`;
  }
  return defs;
}

// Package macros as definitions LaTeX.js knows: [name, argument count, optional default, body].
type Def = [string, number, string | null, string];
const DEFS: Def[] = [
  // old font switches and sizes
  ["\\bf", 0, null, "\\normalfont\\bfseries"], ["\\it", 0, null, "\\normalfont\\itshape"],
  ["\\rm", 0, null, "\\normalfont\\rmfamily"], ["\\sf", 0, null, "\\normalfont\\sffamily"],
  ["\\tt", 0, null, "\\normalfont\\ttfamily"], ["\\sc", 0, null, "\\normalfont\\scshape"],
  ["\\sl", 0, null, "\\normalfont\\slshape"], ["\\HUGE", 0, null, "\\Huge"],
  // references: amsmath, hyperref, cleveref, varioref
  ["\\eqref", 1, null, "(\\ref{#1})"], ["\\autoref", 1, null, "\\ref{#1}"], ["\\nameref", 1, null, "\\ref{#1}"],
  ["\\cref", 1, null, "\\ref{#1}"], ["\\Cref", 1, null, "\\ref{#1}"], ["\\cpageref", 1, null, "\\pageref{#1}"],
  ["\\Cpageref", 1, null, "\\pageref{#1}"], ["\\vref", 1, null, "\\ref{#1}"], ["\\Vref", 1, null, "\\ref{#1}"],
  ["\\texorpdfstring", 2, null, "#1"],
  // symbols and small helpers
  ["\\null", 0, null, "\\mbox{}"], ["\\indent", 0, null, "\\hspace*{\\parindent}"], ["\\hrule", 0, null, "\\rule{\\linewidth}{0.4pt}"], ["\\path", 1, null, "\\texttt{#1}"],
  ["\\glqq", 0, null, "„"], ["\\grqq", 0, null, "“"], ["\\glq", 0, null, "‚"], ["\\grq", 0, null, "‘"],
  ["\\flqq", 0, null, "«"], ["\\frqq", 0, null, "»"],
  ["\\euro", 0, null, "€"], ["\\EUR", 0, null, "€"], ["\\checkmark", 0, null, "✓"], ["\\xspace", 0, null, ""],
  ["\\ensuremath", 1, null, "\\(#1\\)"], ["\\textsubscript", 1, null, "\\(_{\\text{#1}}\\)"],
  ["\\MakeUppercase", 1, null, "#1"], ["\\MakeLowercase", 1, null, "#1"], ["\\MakeTextUppercase", 1, null, "#1"],
  ["\\raisebox", 2, null, "#2"], ["\\scalebox", 2, null, "#2"], ["\\string", 0, null, ""],
  ["\\newblock", 0, null, ""], ["\\noindentation", 0, null, "\\noindent"],
  // documentation packages: doc, ltxdoc, hologo
  ["\\meta", 1, null, "\\textlangle\\emph{#1}\\textrangle"],
  ["\\marg", 1, null, "\\texttt{\\{}\\meta{#1}\\texttt{\\}}"], ["\\oarg", 1, null, "\\texttt{[}\\meta{#1}\\texttt{]}"],
  ["\\arg", 1, null, "\\marg{#1}"], ["\\parg", 1, null, "\\texttt{(}\\meta{#1}\\texttt{)}"], ["\\pkg", 1, null, "\\textsf{#1}"],
  ["\\cls", 1, null, "\\textsf{#1}"], ["\\env", 1, null, "\\texttt{#1}"], ["\\opt", 1, null, "\\texttt{#1}"],
  ["\\file", 1, null, "\\texttt{#1}"], ["\\option", 1, null, "\\texttt{#1}"], ["\\package", 1, null, "\\textsf{#1}"],
  ["\\hologo", 1, null, "#1"], ["\\LuaTeX", 0, null, "Lua\\TeX"], ["\\LuaLaTeX", 0, null, "Lua\\LaTeX"],
  ["\\XeTeX", 0, null, "Xe\\TeX"], ["\\XeLaTeX", 0, null, "Xe\\LaTeX"], ["\\pdfTeX", 0, null, "pdf\\TeX"],
  ["\\pdfLaTeX", 0, null, "pdf\\LaTeX"], ["\\BibTeX", 0, null, "Bib\\TeX"], ["\\ConTeXt", 0, null, "Con\\TeX t"],
  ["\\eTeX", 0, null, "\\(\\varepsilon\\)-\\TeX"], ["\\MF", 0, null, "METAFONT"], ["\\MP", 0, null, "MetaPost"],
  ["\\AmS", 0, null, "AMS"], ["\\AMSTeX", 0, null, "AMS-\\TeX"], ["\\AllTeX", 0, null, "(La)\\TeX"],
  ["\\plainTeX", 0, null, "plain \\TeX"], ["\\TUB", 0, null, "TUGboat"], ["\\TUG", 0, null, "TUG"],
  ["\\TeXLive", 0, null, "\\TeX\\ Live"], ["\\MiKTeX", 0, null, "MiK\\TeX"], ["\\CTAN", 0, null, "CTAN"],
  ["\\acro", 1, null, "#1"], ["\\PDF", 0, null, "PDF"], ["\\LaTeXNews", 0, null, "\\LaTeX\\ News"],
  ["\\pageref", 1, null, "\\ref{#1}"], ["\\textsuperscript", 1, null, "\\(^{\\text{#1}}\\)"],
  ["\\uppercase", 1, null, "#1"], ["\\lowercase", 1, null, "#1"],
  // ltxguide, the class of the LaTeX team's guides
  ["\\LaTeXbook", 0, null, "\\emph{\\LaTeX: A Document Preparation System}"],
  ["\\LaTeXcomp", 0, null, "\\emph{The \\LaTeX\\ Companion}"], ["\\LaTeXGcomp", 0, null, "\\emph{The \\LaTeX\\ Graphics Companion}"],
  ["\\LaTeXWcomp", 0, null, "\\emph{The \\LaTeX\\ Web Companion}"], ["\\SLiTeX", 0, null, "SLi\\TeX"], ["\\AmSLaTeX", 0, null, "AMS-\\LaTeX"],
  ["\\usrguide", 0, null, "\\emph{\\LaTeXe\\ for authors}"],
  ["\\fntguide", 0, null, "\\emph{\\LaTeXe\\ font selection}"], ["\\cyrguide", 0, null, "\\emph{Cyrillic languages support in \\LaTeX}"],
  ["\\m", 1, null, "\\meta{#1}"], ["\\secref", 1, null, "Section~\\ref{#1}"], ["\\indexcs", 1, null, ""], ["\\qq", 1, null, "``#1''"], ["\\fn", 1, null, "\\texttt{#1}"], ["\\mdash", 0, null, "\\textemdash{}"], ["\\ndash", 0, null, "\\textendash{}"],
  ["\\ntt", 0, null, "\\ttfamily"], ["\\bslchar", 0, null, "\\textbackslash{}"], ["\\qcbang", 0, null, "\\texttt{!}"], ["\\NFSS", 0, null, "NFSS"],
  ["\\clsguide", 0, null, "\\emph{\\LaTeXe\\ for Class and Package Writers}"],
  ["\\NEWfeature", 1, null, "\\marginpar{\\small New feature #1}"],
  ["\\NEWdescription", 1, null, "\\marginpar{\\small New description #1}"], ["\\IfFileExists", 3, null, "#3"], ["\\protect", 0, null, ""],
  // glossaries, acronym
  ["\\email", 1, null, "\\texttt{#1}"], ["\\gls", 1, null, "#1"], ["\\Gls", 1, null, "#1"], ["\\glspl", 1, null, "#1s"],
  ["\\Glspl", 1, null, "#1s"], ["\\ac", 1, null, "#1"], ["\\acs", 1, null, "#1"], ["\\acl", 1, null, "#1"],
  ["\\acf", 1, null, "#1"], ["\\acp", 1, null, "#1s"], ["\\Ac", 1, null, "#1"],
  // todonotes, letter
  ["\\todo", 2, "", "\\marginpar{#2}"], ["\\missingfigure", 2, "", "\\fbox{#2}"],
  ["\\opening", 1, null, "#1\\par"], ["\\closing", 1, null, "\\par #1\\par"], ["\\cc", 1, null, "\\par cc: #1"],
  ["\\encl", 1, null, "\\par encl: #1"], ["\\ps", 1, null, "\\par #1"],
  // awesome-cv and similar CV classes
  ["\\cvsection", 1, null, "\\section*{#1}"], ["\\cvsubsection", 1, null, "\\subsection*{#1}"],
  ["\\cventry", 5, null, "\\par\\noindent\\textbf{#2}\\hfill #3\\par\\noindent\\textit{#1}\\hfill #4\\par #5\\par"],
  ["\\cvhonor", 4, null, "\\par\\noindent\\textbf{#1}, #2\\hfill #3\\ #4\\par"],
  ["\\cvskill", 2, null, "\\par\\noindent\\textbf{#1}: #2\\par"], ["\\makecvheader", 0, null, ""],
  ["\\makecvtitle", 0, null, ""], ["\\makeletterclosing", 0, null, ""], ["\\makelettertitle", 0, null, ""],
];

// Macros whose own definition needs TeX primitives (delimited \def, \ifhmode): replaced outright.
const OVERRIDES: Def[] = [
  ["\\githubissue", 2, "", "\\hfill\\mbox{\\small\\slshape(github issue#1 #2)}"],
  ["\\gnatsissue", 2, null, "\\hfill\\mbox{\\small\\slshape(gnats issue #1/#2)}"],
  ["\\sxissue", 1, null, "\\hfill\\mbox{\\small\\slshape(tex.sx #1)}"],
  ["\\taggingissue", 2, "", "\\hfill\\mbox{\\small\\slshape(tagging issue#1 #2)}"],
];

function closeOf(text: string, j: number): number | null {
  const open = text[j], close = open === "{" ? "}" : "]";
  let depth = 0;
  for (let i = j; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return i + 1;
  }
  return null;
}

/** Removes the document's own definitions of the overridden macros, and gives ours. */
function overrides(text: string): { text: string; defs: string } {
  let defs = "";
  for (const [name, n, opt, body] of OVERRIDES) {
    const re = new RegExp(`\\\\(newcommand|providecommand|renewcommand)\\*?\\s*(\\{\\s*${esc(name)}\\s*\\}|${esc(name)}(?![A-Za-z@]))`, "g");
    let found = false;
    for (let m; (m = re.exec(text)); ) {
      let i = m.index + m[0].length;
      for (;;) {
        while (/\s/.test(text[i] ?? "")) i++;
        if (text[i] !== "[" && text[i] !== "{") break;
        const k = closeOf(text, i);
        if (k === null) break;
        const body = text[i] === "{";
        i = k;
        if (body) break;
      }
      text = text.slice(0, m.index) + text.slice(i);
      re.lastIndex = m.index;
      found = true;
    }
    if (found || uses(text, name)) defs += `\\providecommand{${name}}${n ? `[${n}]` : ""}${opt !== null ? `[${opt}]` : ""}{${body}}`;
  }
  return { text, defs };
}

// Text in \texttt: the special characters escaped
const texttt = (s: string) =>
  "\\texttt{" + s.replace(/[\\{}#$%&_^~]/g, (c) => (c === "\\" ? "\\textbackslash{}" : c === "^" ? "\\^{}" : c === "~" ? "\\~{}" : "\\" + c)) + "}";

// |code| of the doc package's \MakeShortVerb{\|}, outside math, verbatim and tabular specs
export function shortVerb(text: string): string {
  const begin = /\\begin\s*\{document\}/.exec(text);
  let i = begin ? begin.index : 0;
  let out = text.slice(0, i);
  while (i < text.length) {
    const c = text[i];
    if (c === "\\") {
      const env = /^\\begin\s*\{(verbatim|lstlisting|minted|Verbatim|comment)\*?\}/.exec(text.slice(i, i + 40));
      if (env) {
        const end = text.indexOf(`\\end{${env[1]}`, i);
        const stop = end < 0 ? text.length : end;
        out += text.slice(i, stop);
        i = stop;
        continue;
      }
      // \verb'...' is already verbatim: a $ or | in it opens nothing
      const verb = /^\\verb\*?([^A-Za-z\s*])/.exec(text.slice(i, i + 8));
      if (verb) {
        const end = text.indexOf(verb[1], i + verb[0].length);
        const nl = text.indexOf("\n", i);
        const stop = end < 0 || (nl >= 0 && end > nl) ? i + verb[0].length : end + 1;
        out += text.slice(i, stop);
        i = stop;
        continue;
      }
      // a tabular's column spec keeps its rules
      const tab = /^\\begin\s*\{(tabular\*?|tabularx|longtable|array|tabu)\}(\s*\{[^{}]*\})?\s*(\[[^\]]*\])?\s*\{/.exec(text.slice(i, i + 80));
      if (tab) {
        const k = closeOf(text, i + tab[0].length - 1) ?? i + tab[0].length;
        out += text.slice(i, k);
        i = k;
        continue;
      }
      out += text.slice(i, i + 2);
      i += 2;
    } else if (c === "%") {
      const nl = text.indexOf("\n", i);
      const stop = nl < 0 ? text.length : nl;
      out += text.slice(i, stop);
      i = stop;
    } else if (c === "$") {
      const dd = text[i + 1] === "$";
      const end = text.indexOf(dd ? "$$" : "$", i + (dd ? 2 : 1));
      const stop = end < 0 ? text.length : end + (dd ? 2 : 1);
      out += text.slice(i, stop);
      i = stop;
    } else if (c === "|") {
      const nl = text.indexOf("\n", i + 1);
      const end = text.indexOf("|", i + 1);
      if (end > i && (nl < 0 || end < nl)) {
        out += texttt(text.slice(i + 1, end));
        i = end + 1;
      } else {
        out += c;
        i++;
      }
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

// pifont's \ding{n}: ZapfDingbats codes 33-126 sit at U+2700 + n - 32
function dings(text: string): string {
  return text.replace(/\\ding\s*\{\s*(\d+)\s*\}/g, (all, n: string) => {
    const k = Number(n);
    return k >= 33 && k <= 126 ? String.fromCodePoint(0x2700 + k - 32) : all;
  });
}

// \cs{name} as code: TeX's \string and \detokenize have no counterpart in LaTeX.js
// \cs{frac}, and \cn{frac} and \ncn{\|} of amsldoc and ltxguide unless the document gives them
// a meaning of its own (a \let to \cs keeps them command names)
function csNames(text: string): string {
  const own = (n: string) => new RegExp(`\\\\(newcommand|providecommand|DeclareRobustCommand)\\*?\\s*\\{?\\\\${n}(?![A-Za-z@])`).test(text);
  const names = ["cs", ...["cn", "ncn"].filter((n) => !own(n))].join("|");
  return text.replace(new RegExp(`\\\\(?:${names})\\s*\\{((?:[^{}]|\\{[^{}]*\\})*)\\}`, "g"), (_, arg: string) => {
    const name = arg.replace(/\\detokenize\s*\{([^{}]*)\}/g, "$1").replace(/\\string\s*/g, "");
    return texttt("\\" + name.replace(/^\\/, ""));
  });
}

// graphicx boxes keep their content: LaTeX.js cannot scale or turn it
function boxHeads(text: string): string {
  return text.replace(/\\(?:resizebox\*?\s*\{[^{}]*\}\s*\{[^{}]*\}|scalebox\s*\{[^{}]*\}(?:\s*\[[^\]]*\])?|rotatebox\s*(?:\[[^\]]*\])?\s*\{[^{}]*\}|adjustbox\s*\{[^{}]*\})\s*(?=\{)/g, "");
}

// amsmath's \DeclareMathOperator as a command holding \operatorname
function mathOperators(text: string): string {
  return text.replace(/\\DeclareMathOperator(\*?)\s*\{?\s*(\\[A-Za-z@]+)\s*\}?\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g, (_, star: string, name: string, op: string) => `\\newcommand{${name}}{\\operatorname${star}{${op}}}`);
}

// tabbing as a tabular: \> and \= separate the cells, a \kill line only sets the stops
export function tabbing(text: string): string {
  return text.replace(/\\begin\s*\{tabbing\}([\s\S]*?)\\end\s*\{tabbing\}/g, (_, body: string) => {
    // \kill ends its row too
    const rows = body
      .replace(/\\kill(?![A-Za-z@])/g, "\u0000\\\\")
      .split(/\\\\(?:\[[^\]]*\])?/)
      .filter((r) => r.trim() && !r.trim().endsWith("\u0000"))
      .map((r) =>
        r.replace(/\\[+-](?![A-Za-z@])/g, "")
          .split(/\\[>=<](?![A-Za-z@])/)
          .map((c) => c.trim().replace(/\\a([`'=])/g, "\\$1")),
      );
    const cols = Math.max(1, ...rows.map((r) => r.length));
    return `\\begin{tabular}{${"l".repeat(cols)}}${rows.map((r) => r.join(" & ")).join(" \\\\\n")}\\end{tabular}`;
  });
}

// \endinput ends the file: what follows it is not part of the document
function endInput(text: string): string {
  const begin = /\\begin\s*\{document\}/.exec(text);
  const re = /(^|\n)[ \t]*\\endinput(?![A-Za-z@])/g;
  re.lastIndex = begin ? begin.index : 0;
  const m = re.exec(text);
  if (!m || !begin) return text;
  return text.slice(0, m.index) + "\n\\end{document}\n";
}

// beamer: a frame is a titled block, and overlay specs (<2->) have no meaning on a page
function beamer(text: string): string {
  return text
    .replace(/\\begin\s*\{frame\}\s*(?:<[^>]*>)?\s*(?:\[[^\]]*\])?\s*(?:\{((?:[^{}]|\{[^{}]*\})*)\})?/g, (_, title?: string) => (title ? `\\subsection*{${title}}` : "\\par"))
    .replace(/\\end\s*\{frame\}/g, "\\par")
    .replace(/\\frametitle(?![A-Za-z@])/g, "\\subsection*")
    .replace(/\\framesubtitle(?![A-Za-z@])/g, "\\subsubsection*")
    .replace(/(\\[A-Za-z]+)\s*<[-\d,+| ]+>/g, "$1")
    .replace(/\\(pause|titlepage|frame\{\\titlepage\})(?![A-Za-z@])/g, "");
}

/** The names compat defines for text: none of them is meant for KaTeX. */
export const TEXT_DEFS = new Set([...DEFS, ...OVERRIDES].map((d) => d[0]));

const uses = (text: string, name: string) => new RegExp(`${esc(name)}(?![A-Za-z@])`).test(text);

/** The definitions of DEFS that the document uses and does not define itself. */
export function compatDefs(text: string): string {
  let out = "";
  // a definition may use another one (\oarg uses \meta): those count as used too
  let used = text;
  for (let grew = true; grew; ) {
    grew = false;
    for (const [name, , , body] of DEFS) {
      if (uses(used, name) && !used.includes(`%${name}%`)) {
        used += ` %${name}% ${body}`;
        grew = true;
      }
    }
  }
  for (const [name, n, opt, body] of DEFS) {
    if (!uses(used, name)) continue;
    const own = new RegExp(`\\\\(newcommand|renewcommand|providecommand|DeclareRobustCommand|def|let)\\*?\\s*\\{?\\s*${esc(name)}(?![A-Za-z@])`);
    if (own.test(text)) continue;
    out += `\\providecommand{${name}}${n ? `[${n}]` : ""}${opt !== null ? `[${opt}]` : ""}{${body}}`;
  }
  return out;
}

// Environments of CV and letter classes, as lists or plain blocks.
const ENV_ALIASES: Record<string, string> = {
  cventries: "", cvhonors: "", cvskills: "", cvparagraph: "", cvitems: "itemize", cvletter: "", letter: "", decl: "quote",
  // rotating's sideways floats, shown upright
  sidewaystable: "table", sidewaysfigure: "figure",
};

// \begin{satz*} of a satz from \newtheorem, with no satz* anywhere: an unnumbered heading, as
// amsthm's \newtheorem* gives (LaTeX.js's kernel theorems take no star).
function starredTheorems(text: string, defs: string): string {
  const labels = new Map<string, string>();
  for (const m of (text + defs).matchAll(/\\newtheorem\s*\{([A-Za-z]+)\}\s*(?:\[[^\]]*\])?\s*\{([^{}]*)\}/g)) labels.set(m[1], m[2]);
  if (!labels.size) return text;
  return text
    .replace(/\\begin\s*\{([A-Za-z]+)\*\}(\s*\[([^\]]*)\])?/g, (all, name: string, _o, note?: string) =>
      labels.has(name) && !defined(text, name + "*")
        ? `\\par\\noindent\\textbf{${labels.get(name)}${note ? ` (${note})` : ""}.}\\ \\itshape `
        : all)
    .replace(/\\end\s*\{([A-Za-z]+)\*\}/g, (all, name: string) =>
      labels.has(name) && !defined(text, name + "*") ? "\\upshape\\par " : all);
}

// The [start, end) spans of verbatim-like environments, whose content is not LaTeX.
export function verbatimSpans(text: string): [number, number][] {
  const spans: [number, number][] = [];
  const re = /\\begin\s*\{(verbatim|lstlisting|minted|Verbatim|comment)(\*?)\}/g;
  for (let m; (m = re.exec(text)); ) {
    const close = text.indexOf(`\\end{${m[1]}${m[2]}}`, re.lastIndex);
    const end = close < 0 ? text.length : close;
    spans.push([m.index, end]);
    re.lastIndex = end;
  }
  return spans;
}

/** Replaces outside verbatim environments only. */
function replaceOutsideVerbatim(text: string, re: RegExp, to: (all: string, ...groups: string[]) => string): string {
  const spans = verbatimSpans(text);
  return text.replace(re, (all: string, ...rest: unknown[]) => {
    const at = rest[rest.length - 2] as number;
    return spans.some(([a, b]) => at > a && at < b) ? all : to(all, ...(rest.slice(0, -2) as string[]));
  });
}

export function envAliases(text: string): string {
  // no such environment in LaTeX, which goes on with a plain minipage
  if (!defined(text, "minipage*")) text = text.replace(/\\(begin|end)\s*\{minipage\*\}/g, "\\$1{minipage}");
  // {\begin} prints nothing useful in TeX either: show the command name
  text = text.replace(/\\(begin|end)(?=\s*\})/g, "\\textbackslash{}$1");
  // CJK of CJKutf8 only picks fonts, which the browser has: the text shows as it is
  if (!defined(text, "CJK")) text = text.replace(/\\begin\s*\{CJK\*?\}\s*(\[[^\]]*\])?\s*\{[^{}]*\}\s*\{[^{}]*\}|\\end\s*\{CJK\*?\}/g, "");
  text = text.replace(/\\(begin|end)\s*\{(subfigure|subtable)\}/g, (all, be: string, name: string) => (defined(text, name) ? all : `\\${be}{minipage}`));
  return replaceOutsideVerbatim(text, /\\(begin|end)\s*\{(cventries|cvhonors|cvskills|cvparagraph|cvitems|cvletter|letter|decl|sidewaystable|sidewaysfigure)\}/g, (all, be, name) => {
    if (defined(text, name)) return all;
    const to = ENV_ALIASES[name];
    if (to) return `\\${be}{${to}}`;
    // \begin{letter}{recipient}: the recipient stays as a paragraph
    return be === "begin" && name === "letter" ? "\\par\\noindent" : "\\par ";
  });
}

// \newcolumntype and \rowcolors mean nothing to LaTeX.js: kept as comments, where the table
// reader finds them (a comment ends at its line, so text after it moves to the next line).
function tableSettings(text: string): string {
  let out = "", last = 0;
  const verbatim = verbatimSpans(text);
  for (const m of text.matchAll(/\\newcolumntype\s*\{?\s*[A-Za-z]\s*\}?\s*(?:\[\d\])?\s*(?=\{)|\\rowcolors\*?\s*(?:\[[^\]]*\])?\s*(?=\{)/g)) {
    if (m.index < last || verbatim.some(([a, b]) => m.index > a && m.index < b)) continue;
    let k: number | null = m.index + m[0].length;
    for (let n = m[0].startsWith("\\rowcolors") ? 3 : 1; n > 0 && k !== null; n--) k = closeOf(text, k + (/^\s*/.exec(text.slice(k))![0].length));
    if (k === null) continue;
    const rest = /^[ \t]*(\n|$)/.test(text.slice(k)) ? "" : "\n";
    out += text.slice(last, m.index) + "%" + text.slice(m.index, k).replace(/\s*\n\s*/g, " ") + rest;
    last = k;
  }
  return out + text.slice(last);
}

// A tabular with \rowcolors in force goes to Omnitext's table reader, LaTeX.js not knowing it.
function rowColorTables(text: string): string {
  if (!/\\rowcolors/.test(text)) return text;
  const verbatim = verbatimSpans(text);
  const spans: [number, number, string][] = [];
  const re = /\\begin\s*\{(tabular\*?)\}/g;
  for (let m; (m = re.exec(text)); ) {
    if (verbatim.some(([a, b]) => m!.index > a && m!.index < b) || !tableContext(text, m.index).rowColors) continue;
    // its own \end, past any tabular nested in it
    const ends = new RegExp(`\\\\(begin|end)\\s*\\{${m[1]!.replace("*", "\\*")}\\}`, "g");
    ends.lastIndex = re.lastIndex;
    let depth = 1, end: RegExpExecArray | null = null;
    for (let e; depth > 0 && (e = ends.exec(text)); ) if ((depth += e[1] === "begin" ? 1 : -1) === 0) end = e;
    if (!end) continue;
    spans.push([m.index, m.index + m[0].length, m[1]!], [end.index, end.index + end[0].length, m[1]!]);
    re.lastIndex = end.index + end[0].length;
  }
  let out = "", last = 0;
  for (const [a, b, name] of spans.sort((x, y) => x[0] - y[0])) {
    out += text.slice(last, a) + text.slice(a, b).replace(name, name.replace("tabular", OWN_TABULAR));
    last = b;
  }
  return out + text.slice(last);
}

// amsldoc's error messages: \begin{error}{\begin{split} won't work here.} holds code as its title
function errorEntries(text: string): string {
  if (defined(text, "error")) return text;
  let out = "", last = 0;
  for (const m of text.matchAll(/\\begin\s*\{error\}\s*(?=\{)/g)) {
    if (m.index < last) continue;
    const k = closeOf(text, m.index + m[0].length);
    if (k === null) continue;
    out += text.slice(last, m.index) + "\\par\\medskip\\noindent" + texttt(text.slice(m.index + m[0].length + 1, k - 1)) + "\\par ";
    last = k;
  }
  return (out + text.slice(last)).replace(/\\end\s*\{error\}/g, "\\par ")
    .replace(/\\errexa(?![A-Za-z@])/g, "\\par\\noindent\\textit{Example:} ").replace(/\\errexpl(?![A-Za-z@])/g, "\\par\\noindent\\textit{Explanation:} ");
}

function eqxample(text: string): string {
  const def = /\\newenvironment\s*\{eqxample\}/.exec(text);
  if (def) {
    const a = closeOf(text, def.index + def[0].length), b = a === null ? null : closeOf(text, a + (/^\s*/.exec(text.slice(a))![0].length));
    if (b !== null) text = text.slice(0, def.index) + text.slice(b);
  }
  const half = "\\begin{minipage}{.5\\linewidth}";
  return text.replace(/\\begin\s*\{eqxample\}/g, `\\par\\noindent${half}`).replace(/\\producing(?![A-Za-z@])/g, `\\end{minipage}${half}`)
    .replace(/\\end\s*\{eqxample\}/g, "\\end{minipage}\\par ");
}

// A hook that opens an environment the end hook closes (\AfterEndPreamble{\begin{x}}): put both
// into the body, since a tree cannot hold an environment that spans the hooks.
export function splitHooks(text: string): string {
  const begin = /\\begin\s*\{document\}/.exec(text), end = text.lastIndexOf("\\end{document}");
  if (!begin || end < 0) return text;
  let head = "", tail = "", out = "", last = 0;
  const re = /\\(AfterEndPreamble|AtBeginDocument|AtEndDocument)\s*\{/g;
  for (let m; (m = re.exec(text)) && m.index < begin.index; ) {
    let depth = 1, i = re.lastIndex;
    for (; i < text.length && depth; i++) {
      if (text[i] === "\\") i++;
      else if (text[i] === "{") depth++;
      else if (text[i] === "}") depth--;
    }
    const body = text.slice(re.lastIndex, i - 1);
    if ((body.match(/\\begin\b/g) ?? []).length === (body.match(/\\end\b/g) ?? []).length) continue;
    if (m[1] === "AtEndDocument") tail = body + tail; else head += body;
    out += text.slice(last, m.index);
    last = re.lastIndex = i;
  }
  if (!head && !tail) return text;
  out += text.slice(last);
  const b = /\\begin\s*\{document\}/.exec(out)!, e = out.lastIndexOf("\\end{document}");
  return out.slice(0, b.index + b[0].length) + head + out.slice(b.index + b[0].length, e) + tail + out.slice(e);
}

/** Everything above, put where it belongs: the definitions go last in the preamble. cls is the
 *  document's own class, before it was mapped to one LaTeX.js has. */
export function compat(text: string, cls = ""): string {
  text = conditionals(text);
  if (/^(ltxdoc|ltxguide|l3doc|l3in2edoc|amsldoc)$/.test(cls) || /\\MakeShortVerb\s*\{?\\\|/.test(text)) text = shortVerb(text);
  // amsldoc's \<label>, a placeholder, and its examples: the code beside what it gives
  if (cls === "amsldoc") {
    text = errorEntries(eqxample(text.replace(/\\<([^<>{}\\\n]*)>/g, "\\meta{$1}")))
      // \qc{\-}: the character itself, and \5 joining two \verb (a control symbol LaTeX.js cannot read)
      .replace(/\\qc\s*(?:\{\\?([^{}])\}|\\([^A-Za-z]))/g, (_, a?: string, b?: string) => texttt(a ?? b!))
      .replace(/\\5(?![0-9])/g, "");
  }
  text = mathOperators(boxHeads(csNames(dings(text))));
  // the \latex/ logos of amsldoc and ltxguide, ended by a slash
  const logos: Record<string, string> = { tex: "\\TeX{}", latex: "\\LaTeX{}", amstex: "AMS-\\TeX{}", amslatex: "AMS-\\LaTeX{}", bibtex: "Bib\\TeX{}" };
  text = text.replace(/\\(tex|latex|amstex|amslatex|bibtex)\//g, (_, n: string) => logos[n]);
  // \textcircled{a}: the circled letter or digit of Unicode
  text = text.replace(/\\textcircled\s*\{\s*([A-Za-z0-9])\s*\}/g, (_, c: string) => String.fromCodePoint(
    c === "0" ? 0x24ea : /\d/.test(c) ? 0x245f + +c : /[A-Z]/.test(c) ? 0x24b6 + c.charCodeAt(0) - 65 : 0x24d0 + c.charCodeAt(0) - 97));
  const over = overrides(text);
  text = over.text;
  // \cmd{\x} and \cmd\x of the doc package show the command name
  if (!/\\(newcommand|providecommand|def)\s*\{?\\cmd(?![A-Za-z@])/.test(text)) {
    text = text.replace(/\\cmd\s*\{\\([A-Za-z@]+|.)\}|\\cmd\s*\\([A-Za-z@]+|.)/g, (_, a, b) => `\\texttt{\\textbackslash ${a ?? b}}`);
  }
  text = siunitx(envAliases(splitHooks(tabbing(endInput(text)))));
  if (!defined(text, "rowcolors")) text = rowColorTables(tableSettings(text));
  if (cls === "beamer") text = beamer(text);
  const begin = /\\begin\s*\{document\}/.exec(text);
  const body = begin ? text.slice(begin.index) : text;
  const defs = over.defs + compatDefs(text) + theoremDefs(text, body);
  text = starredTheorems(text, defs);
  if (!defs) return text;
  if (!begin) return /\\documentclass/.test(text) ? text : defs + "\n" + text;
  return text.slice(0, begin.index) + defs + "\n" + text.slice(begin.index);
}
