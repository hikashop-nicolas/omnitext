// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

const freed: string[] = [];
vi.mock("libheif-js/wasm-bundle", () => ({
  default: {
    HeifDecoder: class {
      decoder = "ctx";
      decode = () => [
        {
          get_width: () => 2,
          get_height: () => 2,
          display: (d: ImageData, cb: (x: ImageData | null) => void) => setTimeout(() => cb(d), 0),
          free: () => freed.push("image"),
        },
      ];
    },
    heif_context_free: (ctx: string) => freed.push(ctx),
  },
}));

// Each render's wasm image handles and decoder context must be released.
describe("the HEIC viewer", () => {
  it("frees the decoder after drawing", async () => {
    if (typeof ImageData === "undefined") vi.stubGlobal("ImageData", class { data: Uint8ClampedArray; constructor(public width: number, public height: number) { this.data = new Uint8ClampedArray(width * height * 4); } });
    const { heicViewer } = await import("./heicviewer.impl");
    const inst = heicViewer.create({} as never);
    inst.mount(document.createElement("div"), { text: "", bytes: new Uint8Array(4) } as never);
    await vi.waitFor(() => expect(freed).toEqual(["image", "ctx"]));
    inst.dispose();
  });
});
