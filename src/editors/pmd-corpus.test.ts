import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { openPmd } from "./pmd-engine";

// Real and generated .pmd files in test/corpus/local/pmd (gitignored), with expected.json holding
// what pmd-rs's own command line says of each. Skipped when either the corpus or the engine is absent.
const WASM = "vendor/pmd/pmd.wasm";
const ROOT = "test/corpus/local/pmd/";
type Expected = { valid: boolean; codes: string[]; pages?: number | null; json?: unknown };
const expected: Record<string, Expected> = existsSync(ROOT + "expected.json") ? JSON.parse(readFileSync(ROOT + "expected.json", "utf8")) : {};
const files = Object.keys(expected);
const module = files.length && existsSync(WASM) ? new WebAssembly.Module(readFileSync(WASM)) : null;
const UNSAFE = /<script|\son\w+=|<foreignObject|<iframe|<object|<embed|href="(?!#|data:)/i;

describe.skipIf(!module)("the Portable Markdown corpus", () => {
  it(`opens all ${files.length} files as the command line does`, async () => {
    const wrong: string[] = [];
    for (const name of files) {
      const want = expected[name]!;
      try {
        const file = await openPmd(module!, readFileSync(ROOT + name));
        const { info } = file;
        // A well-formed file with no font is valid to the checker but has no pages to show.
        const noFont = want.valid && want.pages == null && info.problems.every((p) => p.code === "no-font");
        if (info.valid !== want.valid && !noFont) wrong.push(`${name}: valid ${info.valid}, command line ${want.valid}`);
        const codes = new Set(info.problems.map((p) => p.code));
        for (const c of want.codes) if (!want.valid && !codes.has(c)) wrong.push(`${name}: no ${c} problem`);
        if (want.json !== undefined) {
          try { expect(file.json()).toEqual(want.json); } catch { wrong.push(`${name}: json differs`); }
        }
        if (!info.valid) continue;
        if (want.pages != null && info.pages !== want.pages) wrong.push(`${name}: ${info.pages} pages, command line ${want.pages}`);
        for (let i = 0; i < (info.pages ?? 0); i++) {
          const svg = file.page(i);
          if (!svg.startsWith("<svg ")) wrong.push(`${name}: page ${i + 1} is not SVG`);
          if (UNSAFE.test(svg)) wrong.push(`${name}: page ${i + 1} has active or outside content`);
        }
      } catch (e) {
        wrong.push(`${name}: threw ${String(e).slice(0, 120)}`);
      }
    }
    expect(wrong).toEqual([]);
  }, 30 * 60_000);
});
