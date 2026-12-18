// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createEngine } from "../app/modules";
import { GENERIC_BINARY } from "../core/generic-formats";
import { routeOpen } from "../core/route-open";
import { isPmdText, sniffHead } from "../core/sniff";
import { pmdFormat } from "./pmd";

const fixture = (name: string): string => readFileSync(`src/formats/__fixtures__/pmd/${name}`, "utf8");
const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const engine = createEngine();
// A PageMaker publication shares the .pmd extension: binary, with NULs from the first bytes.
const PAGEMAKER = new Uint8Array(1024).map((_, i) => (i < 4 ? [0x00, 0x00, 0xff, 0x99][i]! : i % 5 ? 0 : 0x41));

describe("Portable Markdown detection", () => {
  it("recognises the %PMD- first line, and nothing else", () => {
    for (const name of ["minimal.pmd", "form.pmd", "invoice.pmd", "invalid/unsupported-version.pmd"]) {
      expect(isPmdText(fixture(name)), name).toBe(true);
      expect(sniffHead(bytes(fixture(name).slice(0, 64))), name).toBe("pmd");
    }
    for (const s of ["# Title\n", "PMD-0.1\n", " %PMD-0.1\n", "%PMD:meta\n", "%PMD-x\n", "%PDF-1.7\n"]) expect(isPmdText(s), s).toBe(false);
    expect(isPmdText("%PMD-0.1")).toBe(true);
    expect(isPmdText("%PMD-0.1\r\n")).toBe(true);
  });

  it("claims PMD by content under any name, and .pmd by its extension", () => {
    expect(pmdFormat.detect({ sample: fixture("minimal.pmd") })).toBeGreaterThan(0.95);
    expect(engine.detect({ filename: "notes.txt", sample: fixture("minimal.pmd") })?.descriptor.manifest.id).toBe("pmd");
    expect(engine.detect({ sample: fixture("minimal.pmd") })?.descriptor.manifest.id).toBe("pmd");
    expect(engine.detect({ filename: "a.pmd", sample: "%PMD-0.1\n" })?.descriptor.manifest.id).toBe("pmd");
    expect(engine.detect({ filename: "a.md", sample: "# Title\n" })?.descriptor.manifest.id).not.toBe("pmd");
  });

  it("opens a .pmd that is text as text, and a PageMaker .pmd in the hex view", () => {
    const text = bytes(fixture("minimal.pmd"));
    expect(routeOpen(text.slice().buffer, "doc.pmd", undefined, engine.formats).route).toEqual({ kind: "text" });
    const pm = routeOpen(PAGEMAKER.slice().buffer, "layout.pmd", "application/octet-stream", engine.formats).route;
    expect(pm.kind === "binary" && pm.formatId).toBe(GENERIC_BINARY);
    expect(sniffHead(PAGEMAKER)).toBeNull();
  });

  it("keeps the text byte for byte", async () => {
    const impl = await pmdFormat.load();
    const src = fixture("invoice.pmd");
    const parsed = impl.parse(src);
    expect(parsed.ok && impl.serialize(parsed.model)).toBe(src);
  });
});
