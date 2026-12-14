// Printing a password-protected PDF on Android: the printer closes the app on such a file, so
// the editor prints an unlocked copy. Runs only with the craftbridge wasm built (see vite.config.ts).
import { describe, expect, it } from "vitest";
import fs from "node:fs";

const dir = process.env.CRAFTBRIDGE_DIR;
const built = !!dir && fs.existsSync(`${dir}/wasm/pdf/pdfcraft_wasm_bg.wasm`);

function fixture(): Uint8Array {
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 200 300] >>",
    "<< /Type /Page /Parent 2 0 R >>",
  ];
  let out = "%PDF-1.7\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

describe.skipIf(!built)("an unlocked copy for the printer", () => {
  it("opens without the password the original needs", async () => {
    const glue = await import(/* @vite-ignore */ `${dir}/wasm/pdf/pdfcraft_wasm.js`);
    glue.initSync({ module: fs.readFileSync(`${dir}/wasm/pdf/pdfcraft_wasm_bg.wasm`) });
    const { Engine } = await import(/* @vite-ignore */ `${dir}/src/pdf/engine.ts`);
    type Handle = { handle(call: unknown): { value: unknown } };
    const engine = (): Handle => new Engine({ open: (b: Uint8Array, p?: string) => new glue.Pdf(b, p) }) as Handle;

    const a = engine();
    a.handle({ op: "open", bytes: fixture() });
    a.handle({ op: "protect", spec: { open: "pw" } });
    const locked = a.handle({ op: "save", full: true }).value as Uint8Array;
    expect(() => engine().handle({ op: "open", bytes: locked })).toThrow();

    const b = engine();
    b.handle({ op: "open", bytes: locked, password: "pw" });
    b.handle({ op: "removeProtection" });
    const unlocked = b.handle({ op: "save", full: true }).value as Uint8Array;
    const info = engine().handle({ op: "open", bytes: unlocked }).value as { pageCount: number; encrypted: boolean };
    expect(info).toMatchObject({ pageCount: 1, encrypted: false });
  });
});
