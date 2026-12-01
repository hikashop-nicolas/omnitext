// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

let opened = 0;
let release: () => void = () => undefined;
vi.mock("sql.js/dist/sql-wasm.wasm?url", () => ({ default: "" }));
vi.mock("sql.js", () => ({
  default: () =>
    new Promise((resolve) => {
      release = () =>
        resolve({
          Database: class {
            constructor() {
              opened++;
            }
            exec = () => [];
            close = () => undefined;
          },
        });
    }),
}));

// Disposed while sql.js was still loading, the viewer must not open the database afterwards.
describe("the SQLite viewer", () => {
  it("does not open the database after dispose", async () => {
    const { sqliteViewer } = await import("./sqliteviewer.impl");
    const inst = sqliteViewer.create({} as never);
    inst.mount(document.createElement("div"), { text: "", bytes: new Uint8Array(4) } as never);
    inst.dispose();
    release();
    await new Promise((r) => setTimeout(r, 0));
    expect(opened).toBe(0);
  });
});
