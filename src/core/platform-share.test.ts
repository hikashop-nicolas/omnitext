import { expect, it, vi } from "vitest";
import { saveBytesNative } from "./platform";

const share = vi.fn();
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => true },
  registerPlugin: () => ({}),
}));
vi.mock("@capacitor/filesystem", () => ({
  Directory: { Cache: "CACHE" },
  Filesystem: { writeFile: vi.fn(), getUri: async () => ({ uri: "file:///cache/example.zip" }) },
}));
vi.mock("@capacitor/share", () => ({ Share: { share } }));

it("dismissal after writing to cache does not count as a successful share", async () => {
  share.mockRejectedValueOnce(new Error("Share canceled")).mockResolvedValueOnce({});
  expect(await saveBytesNative(new Uint8Array([1]), "example.zip")).toBe(false);
  expect(await saveBytesNative(new Uint8Array([1]), "example.zip")).toBe(true);
});
