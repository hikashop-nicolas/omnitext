import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { linkKind, openPmd, rawText } from "./pmd-engine";

// The engine is built by scripts/build-pmd.sh; without it these tests are skipped, like the build skips the viewer.
const WASM = "vendor/pmd/pmd.wasm";
const HERE = "src/formats/__fixtures__/pmd/";
const fixture = (name: string): string => readFileSync(HERE + name, "utf8");
// PMD_SAMPLES=<spec>/samples adds the article and the report, too large to keep here.
const extra = process.env.PMD_SAMPLES;
const SAMPLES = ["minimal.pmd", "form.pmd", "invoice.pmd"].map((n) => [n, fixture(n)] as const)
  .concat(extra ? ["report.pmd", "article.pmd"].map((n) => [n, readFileSync(`${extra}/${n}`, "utf8")] as const) : []);
const module = existsSync(WASM) ? new WebAssembly.Module(readFileSync(WASM)) : null;

describe.skipIf(!module)("the Portable Markdown engine", () => {
  it.each(SAMPLES.filter(([n]) => n !== "minimal.pmd"))("lays %s out into SVG pages", async (_, text) => {
    const file = await openPmd(module!, text);
    expect(file.info.valid, JSON.stringify(file.info.problems)).toBe(true);
    expect(file.info.pages).toBeGreaterThan(0);
    expect(file.json().pmd).toBe("0.1");
    for (let i = 0; i < file.info.pages!; i++) {
      const svg = file.page(i);
      expect(svg.startsWith("<svg ") && svg.trimEnd().endsWith("</svg>")).toBe(true);
      expect(svg).not.toMatch(/<script|\son\w+=|<foreignObject|href="(?!#|data:)/i);
    }
    expect(() => file.page(file.info.pages!)).toThrow(/no page/);
    expect(file.info.labels).toHaveLength(file.info.pages!);
    expect(new TextDecoder().decode(file.pdf().slice(0, 5))).toBe("%PDF-");
  });

  it("says why the smallest file has no pages: it embeds no font", async () => {
    const file = await openPmd(module!, fixture("minimal.pmd"));
    expect(file.info).toMatchObject({ valid: false, title: "Hello" });
    expect(file.info.problems.map((p) => p.code)).toContain("no-font");
    expect(file.json().pmd).toBe("0.1");
  });

  it("reports each invalid sample by the error it is named after", async () => {
    const dir = HERE + "invalid/";
    for (const name of readdirSync(dir)) {
      const file = await openPmd(module!, readFileSync(dir + name));
      expect(file.info.valid, name).toBe(false);
      expect(file.info.problems.map((p) => p.code), name).toContain(name.replace(/\.pmd$/, ""));
    }
  });

  it("answers bytes that are not UTF-8 with an error, not a crash", async () => {
    await expect(openPmd(module!, new Uint8Array([0x25, 0x50, 0x4d, 0x44, 0xff, 0xfe, 0]))).rejects.toThrow(/UTF-8/);
  });

  it("gives the links of the form page with their boxes", async () => {
    const file = await openPmd(module!, fixture("form.pmd"));
    const text = file.text(0);
    expect(text.fields.length).toBeGreaterThan(0);
    for (const [target, ...box] of text.links) {
      expect(typeof target).toBe("string");
      expect(box.every(Number.isFinite)).toBe(true);
    }
  });
});

describe("Portable Markdown viewer helpers", () => {
  it("follows only anchors, web and mail links", () => {
    expect(linkKind("#appendix")).toBe("anchor");
    expect(linkKind("https://example.com/")).toBe("external");
    expect(linkKind("mailto:a@example.com")).toBe("external");
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", "relative/page", "#", "vbscript:x"]) expect(linkKind(bad), bad).toBeNull();
  });

  it("shows the body of a file it cannot lay out", () => {
    expect(rawText(fixture("minimal.pmd"))).toBe("# Hello\n\nA single paragraph.\n");
    expect(rawText("no sections")).toBe("no sections");
  });
});
