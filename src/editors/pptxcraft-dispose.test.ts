// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { HostAPI } from "../core/types";
import { pptxCraftEditor } from "./pptxcraft.impl";

// A slideshow left running when the editor goes must not keep listening on the page.
describe("the presentation editor's dispose", () => {
  it("ends a running slideshow", async () => {
    const inst = pptxCraftEditor.create({} as HostAPI) as unknown as Record<string, unknown> & { dispose(): void };
    const session = { close: () => undefined, showInfo: async () => ({ steps: 0, auto: [], durations: [] }) };
    Object.assign(inst, {
      session,
      inspector: { dispose: () => undefined },
      ov: { open: true, slides: 3, slide: 0 },
      showHost: async (_s: unknown, surfaces: () => unknown[], hooks: { onSlide(i: number): void; onLeave(): void }) => ({
        session,
        call: async (fn: () => unknown) => fn(),
        total: 3,
        slideW: 960,
        slideH: 540,
        surfaces,
        transition: async () => null,
        ...hooks,
      }),
      mountMedia: async () => () => undefined,
      drawTo: async () => undefined,
    });
    const added: string[] = [];
    const removed: string[] = [];
    const add = vi.spyOn(document, "addEventListener").mockImplementation((type) => void added.push(type));
    const rem = vi.spyOn(document, "removeEventListener").mockImplementation((type) => void removed.push(type));
    void (inst.present as (from?: number) => Promise<void>).call(inst, 0);
    await vi.waitFor(() => expect(added).toContain("keydown"));
    inst.dispose();
    add.mockRestore();
    rem.mockRestore();
    expect(removed.sort()).toEqual(added.sort());
    expect(document.querySelector(".ot-px-show")).toBeNull();
  });
});
