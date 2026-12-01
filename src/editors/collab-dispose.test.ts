// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { EditorInstance, EditorModule, HostAPI } from "../core/types";

// An editor disposed during a session must drop its Y observers itself: the session may never unbind it.
const host = { notifications: { info() {}, warn() {}, error() {} } } as unknown as HostAPI;

describe("an editor disposed while shared", () => {
  it.each([
    ["docx", async () => (await import("./docx.impl")).docxEditor],
    ["odt", async () => (await import("./odt.impl")).odtEditor],
    ["doc", async () => (await import("./doc.impl")).docEditor],
  ])("%s unbinds the binding it handed out", async (_name, load: () => Promise<EditorModule>) => {
    const inst = (await load()).create(host);
    const binding = inst.collab!()!;
    expect(inst.collab!()).toBe(binding);
    const unbind = vi.spyOn(binding, "unbind");
    inst.dispose();
    expect(unbind).toHaveBeenCalled();
  });

  it("score unbinds its binding before the viewer goes", async () => {
    const inst = (await import("./score.impl")).scoreEditor.create(host) as EditorInstance & { handle: unknown };
    inst.handle = { destroy: () => undefined };
    const unbind = vi.spyOn(inst.collab!()!, "unbind");
    inst.dispose();
    expect(unbind).toHaveBeenCalled();
  });

  it("sheet drops its ordered and sheet-list observers", async () => {
    const inst = (await import("./sheet.impl")).sheetEditor.create(host) as unknown as Record<string, unknown> & { dispose(): void };
    const ordered = vi.fn();
    const sheets = vi.fn();
    Object.assign(inst, { unwatchOrdered: ordered, unwatchSheets: sheets });
    inst.dispose();
    expect(ordered).toHaveBeenCalled();
    expect(sheets).toHaveBeenCalled();
  });
});
