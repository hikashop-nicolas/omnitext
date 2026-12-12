// @vitest-environment jsdom
// Checks the AsciiDoc, Markdown and LaTeX previews and highlighters against real documents. Opt-in:
// node scripts/doc-corpus.mjs fetches the corpus, npm run test:doc-corpus runs this. Writes
// corpus/docs/report.json with every difference found.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { StringStream } from "@codemirror/language";
import { convert, LoggerManager, NullLogger } from "@asciidoctor/core";
import { cleanPreviewHtml } from "./preview-html";
import { asciidocMode } from "./asciidoc-mode";
import { markdownImpl, renderMarkdown } from "./markdown.impl";
import { StreamLanguage } from "@codemirror/language";
import { stex } from "@codemirror/legacy-modes/mode/stex";
import * as latexjs from "latex.js";
import { renderTolerant } from "./latex-tolerant";
import { draftLatex, lazyLatex } from "./latex-render";

const ROOT = path.resolve(__dirname, "../../corpus/docs");
const ENABLED = !!process.env.OT_DOC_CORPUS;
const report: Record<string, unknown> = {};

function files(dir: string, ext: string | RegExp): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.name === ".git") return [];
    if (d.isDirectory()) return files(p, ext);
    const named = typeof ext === "string" ? d.name.endsWith(ext) : ext.test(d.name);
    return named && fs.existsSync(p) ? [p] : []; // a link out of the checkout dangles
  });
}

function textOf(html: string): string {
  const t = document.createElement("template");
  t.innerHTML = html;
  for (const el of Array.from(t.content.querySelectorAll("script, style, template, textarea, iframe"))) el.remove();
  return (t.content.textContent ?? "").replace(/\s+/g, " ").trim();
}

// Never more than 20k steps on a line, and every step moves on.
function highlights(text: string): string | null {
  const st = asciidocMode.startState!(2);
  for (const line of text.split("\n")) {
    if (!line) { asciidocMode.blankLine?.(st, 2); continue; }
    const s = new StringStream(line, 2, 2);
    for (let n = 0; !s.eol(); n++) {
      const at = s.pos;
      asciidocMode.token(s, st);
      if (s.pos === at || n > 20000) return line.slice(0, 80);
      s.start = s.pos;
    }
  }
  return null;
}

// Differences that change nothing on screen: col width= vs style=, an include shown as a link.
const normAdoc = (h: string) => h
  .replace(/<a href="([^"]*)"( class="bare")?>([^<]*)<\/a>/g, (m, href, bare, t) => (t === href || t === "role=include" || bare ? `<a href="${href}">LINK</a>` : m))
  .replace(/<col style="width: ([\d.]+%);">/g, '<col width="$1">')
  .replace(/<table([^>]*) style="width: ([\d.]+%);"/g, '<table$1 width="$2"')
  .replace(/\[role=include[^\]]*\]/g, "[role=include]")
  .replace(/>\s+</g, "><").replace(/\s+/g, " ").trim();

// As the spec's own normalizer: attribute order and whitespace next to tags do not count.
function normHtml(h: string): string {
  const t = document.createElement("template");
  t.innerHTML = h;
  for (const el of Array.from(t.content.querySelectorAll("*"))) {
    const attrs = Array.from(el.attributes).map((a) => [a.name, a.value]).sort(([a], [b]) => a.localeCompare(b));
    for (const [n] of attrs) el.removeAttribute(n);
    for (const [n, v] of attrs) el.setAttribute(n, v);
  }
  return t.innerHTML.replace(/\s*(<[^>]+>)\s*/g, "$1").replace(/\s+/g, " ").trim();
}

function specExamples(file: string): { md: string; html: string; section: string }[] {
  const out: { md: string; html: string; section: string }[] = [];
  let section = "";
  const lines = fs.readFileSync(file, "utf8").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const h = /^#{1,6} (.*)/.exec(lines[i]);
    if (h) section = h[1];
    if (!/^`{32} example/.test(lines[i])) continue;
    const md: string[] = [], html: string[] = [];
    let into = md;
    for (i++; !/^`{32}$/.test(lines[i]); i++) {
      if (lines[i] === ".") { into = html; continue; }
      into.push(lines[i]);
    }
    const fix = (a: string[]) => (a.length ? a.join("\n") + "\n" : "").replace(/→/g, "\t");
    out.push({ md: fix(md), html: fix(html), section });
  }
  return out;
}

describe.skipIf(!ENABLED)("document corpus", () => {
  it("AsciiDoc converts like Ruby Asciidoctor, keeps its text and highlights", async () => {
    LoggerManager.logger = new NullLogger();
    const docs = files(path.join(ROOT, "adoc"), ".adoc");
    expect(docs.length).toBeGreaterThan(500);
    const differ: string[] = [], textLost: string[] = [], stalls: string[] = [];
    let compared = 0;
    for (const f of docs) {
      const rel = path.relative(path.join(ROOT, "adoc"), f);
      const src = fs.readFileSync(f, "utf8");
      const raw = String(await convert(src, { safe: "secure", standalone: false, attributes: { showtitle: "", "source-highlighter": null, icons: null } }));
      const ref = path.join(ROOT, "_ref-adoc", rel + ".html");
      if (fs.existsSync(ref)) {
        compared++;
        if (normAdoc(raw) !== normAdoc(fs.readFileSync(ref, "utf8"))) differ.push(rel);
      }
      if (textOf(cleanPreviewHtml(raw)) !== textOf(raw)) textLost.push(rel);
      const stall = highlights(src);
      if (stall) stalls.push(`${rel}: ${stall}`);
    }
    report.asciidoc = { files: docs.length, compared, differ, textLost, stalls };
    expect(stalls).toEqual([]);
    expect(textLost).toEqual([]);
    expect(differ).toEqual([]);
  }, 1_800_000);

  it("Markdown passes the CommonMark and GFM spec examples it passed before", () => {
    const specs = { commonmark: "md-spec/commonmark/spec.txt", gfm: "md-spec/gfm/test/spec.txt", gfmExtensions: "md-spec/gfm/test/extensions.txt" };
    const result: Record<string, { passed: number; total: number; failedBySection: Record<string, number> }> = {};
    for (const [name, file] of Object.entries(specs)) {
      const failedBySection: Record<string, number> = {};
      const ex = specExamples(path.join(ROOT, file));
      let passed = 0;
      for (const e of ex) {
        let got = "";
        try { got = renderMarkdown(e.md); } catch { /* a throw counts as a failure */ }
        if (normHtml(got) === normHtml(e.html)) passed++;
        else failedBySection[e.section] = (failedBySection[e.section] ?? 0) + 1;
      }
      result[name] = { passed, total: ex.length, failedBySection };
    }
    report.markdownSpecs = result;
    // Measured 2026-12-11 with marked 18.4.1; a drop means a regression or a marked change to look at.
    expect(result.commonmark.passed).toBeGreaterThanOrEqual(BASELINE.commonmark);
    expect(result.gfm.passed).toBeGreaterThanOrEqual(BASELINE.gfm);
    expect(result.gfmExtensions.passed).toBeGreaterThanOrEqual(BASELINE.gfmExtensions);
  }, 600_000);

  it("Markdown documents render, keep their text and parse for highlighting", () => {
    const docs = files(path.join(ROOT, "md"), ".md");
    expect(docs.length).toBeGreaterThan(1000);
    const language = markdownImpl.language!() as { language: { parser: { parse(s: string): unknown } } };
    const failed: string[] = [], textLost: string[] = [];
    for (const f of docs) {
      const rel = path.relative(path.join(ROOT, "md"), f);
      const src = fs.readFileSync(f, "utf8");
      try {
        const html = renderMarkdown(src);
        if (textOf(cleanPreviewHtml(html, { headingIds: true })) !== textOf(html)) textLost.push(rel);
        language.language.parser.parse(src);
      } catch (e) {
        failed.push(`${rel}: ${(e as Error).message}`);
      }
    }
    report.markdown = { files: docs.length, failed, textLost };
    expect(failed).toEqual([]);
    expect(textLost).toEqual([]);
  }, 1_800_000);

  it("LaTeX passes LaTeX.js's own fixtures and renders real documents as often as before", () => {
    const { parse, HtmlGenerator, resetSvgIds } = latexjs as unknown as {
      parse: typeof latexjs.parse; HtmlGenerator: typeof latexjs.HtmlGenerator; resetSvgIds: () => void };
    const render = (src: string) => {
      const div = document.createElement("div");
      div.append(parse(src, { generator: new HtmlGenerator({ hyphenate: false }) }).domFragment());
      return div.innerHTML;
    };
    const flat = (h: string) => normHtml(h.replace(/\r\n|\n|\r/g, ""));

    // LaTeX.js fixtures: a header, then ".", the source, ".", the expected HTML, "."
    let fixtures = 0, fixturesPassed = 0;
    const fixtureFailures: string[] = [];
    for (const f of files(path.join(ROOT, "tex-spec/latexjs/test/fixtures"), ".tex")) {
      const parts = fs.readFileSync(f, "utf8").split(/(?:^|\r?\n)(?:\.(?:$|\r?\n)(?!\.)|\.(?=$|\r?\n))/);
      for (let i = 0; i + 2 < parts.length; i += 3) {
        const head = parts[i].trim().split(/\r?\n/);
        if (head.length > 1 && head[0].includes("!")) continue; // skipped by LaTeX.js too
        fixtures++;
        resetSvgIds();
        let got = "";
        try { got = render(parts[i + 1]); } catch { /* counts as a failure */ }
        if (flat(got) === flat(parts[i + 2])) fixturesPassed++;
        else fixtureFailures.push(`${path.basename(f)}: ${head[head.length - 1]}`);
      }
    }

    // Real documents: what renders, and what stops the rest
    const docs = files(path.join(ROOT, "tex"), /\.(tex|latex)$/);
    expect(docs.length).toBeGreaterThan(700);
    const stex_ = StreamLanguage.define(stex);
    let rendered = 0, shown = 0, clean = 0, complete = 0, paragraphsSkipped = 0, slowest = 0, textShown = 0;
    const reasons: Record<string, number> = {}, stillStopped: Record<string, number> = {};
    const skippedBy: Record<string, number> = {}, stalls: string[] = [];
    const why = (e: unknown) => String((e as Error)?.message ?? e).replace(/ at line[\s\S]*$/, "").replace(/\s+/g, " ").slice(0, 80);
    for (const f of docs) {
      const src = fs.readFileSync(f, "utf8");
      try { render(src); rendered++; } catch (e) { reasons[why(e)] = (reasons[why(e)] ?? 0) + 1; }
      // What the preview shows: the tolerant render
      const t0 = performance.now();
      try {
        // the preview's own render: formulas are placeholders that it typesets on screen
        const r = renderTolerant(src, lazyLatex, { notShown: "OT-NOT-SHOWN", budgetMs: 120_000, draft: draftLatex }); // repairs, not machine load, decide
        shown++;
        if (!r.skipped.length) clean++;
        const div = document.createElement("div");
        div.append(r.fragment);
        const notShown = div.innerHTML.split(">OT-NOT-SHOWN<").length - 1;
        paragraphsSkipped += notShown;
        // Complete: all shown but drawings, which need a TikZ renderer
        if (!notShown && r.skipped.every((k) => DRAWINGS.test(k))) complete++;
        textShown += (div.textContent ?? "").replace(/\s+/g, "").length;
        for (const k of r.skipped) skippedBy[k] = (skippedBy[k] ?? 0) + 1;
      } catch (e) { stillStopped[why(e)] = (stillStopped[why(e)] ?? 0) + 1; }
      slowest = Math.max(slowest, performance.now() - t0);
      try { stex_.parser.parse(src); } catch (e) { stalls.push(`${path.relative(ROOT, f)}: ${(e as Error).message}`); }
    }
    const ranked = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]));
    report.latex = {
      fixtures: { passed: fixturesPassed, total: fixtures, failed: fixtureFailures },
      documents: { files: docs.length, rendered, stoppedBy: ranked(reasons) },
      preview: { shown, clean, complete, paragraphsSkipped, textShown, slowestMs: Math.round(slowest), stillStopped: ranked(stillStopped), skipped: ranked(skippedBy) },
      highlighterErrors: stalls,
    };
    expect(stalls).toEqual([]);
    expect(fixturesPassed).toBeGreaterThanOrEqual(BASELINE.latexFixtures);
    expect(rendered).toBeGreaterThanOrEqual(BASELINE.latexDocuments);
    expect(shown).toBeGreaterThanOrEqual(BASELINE.latexShown);
    expect(complete).toBeGreaterThanOrEqual(BASELINE.latexComplete);
  }, 1_800_000);

  it.runIf(ENABLED)("writes the report", () => {
    fs.writeFileSync(path.join(ROOT, "report.json"), JSON.stringify(report, null, 1));
  });
});

const DRAWINGS = /picture|tikz|pgf|^axis$|^forest$|^circuitikz$|^\\(usetikzlibrary|tikz\w*|pgf\w*|usetkzobj|tkz\w*|usepgfplotslibrary)$/;

const BASELINE = { commonmark: 647, gfm: 654, gfmExtensions: 24, latexFixtures: 222, latexDocuments: 30, latexShown: 782, latexComplete: 618 };
