import { describe, expect, it, vi } from "vitest";

const calls: { op: string; path: string; data: string; recursive?: boolean }[] = [];
vi.mock("@capacitor/filesystem", () => ({
  Directory: { Cache: "CACHE" },
  Filesystem: {
    writeFile: async (o: { path: string; data: string; recursive?: boolean }) => void calls.push({ op: "write", ...o }),
    appendFile: async (o: { path: string; data: string }) => void calls.push({ op: "append", ...o }),
  },
}));

import { CACHE_WRITE_CHUNK, writeCacheFile } from "./platform";

const decode = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

describe("writeCacheFile", () => {
  it("writes a big file in pieces that join back to the same bytes", async () => {
    calls.length = 0;
    const bytes = new Uint8Array(CACHE_WRITE_CHUNK * 2 + 1234).map((_, i) => (i * 31 + 7) & 255);
    await writeCacheFile("x.bin", bytes, true);
    expect(calls.map((c) => c.op)).toEqual(["write", "append", "append"]);
    expect(calls[0].recursive).toBe(true);
    for (const c of calls) expect(c.data.length).toBeLessThanOrEqual((CACHE_WRITE_CHUNK / 3) * 4);
    const joined = new Uint8Array(calls.flatMap((c) => [...decode(c.data)]));
    expect(joined).toEqual(bytes);
  });

  it("writes an empty or small file in one call", async () => {
    calls.length = 0;
    await writeCacheFile("e.bin", new Uint8Array(0));
    await writeCacheFile("s.bin", new Uint8Array([1, 2, 3]));
    expect(calls.map((c) => c.op)).toEqual(["write", "write"]);
    expect(decode(calls[1].data)).toEqual(new Uint8Array([1, 2, 3]));
  });
});

it("passes just the requested slice to the WebView encoder, with an older-WebView fallback", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(Uint8Array.prototype, "toBase64");
  const direct = vi.fn(function (this: Uint8Array) { return btoa(String.fromCharCode(...this)); });
  try {
    calls.length = 0;
    const bytes = new Uint8Array([99, 0, 255, 88]).subarray(1, 3);
    Object.defineProperty(Uint8Array.prototype, "toBase64", { configurable: true, value: direct });
    await writeCacheFile("native.bin", bytes);
    expect(direct).toHaveBeenCalledOnce();
    Object.defineProperty(Uint8Array.prototype, "toBase64", { configurable: true, value: undefined });
    await writeCacheFile("fallback.bin", bytes);
    expect(calls.map(c => c.data)).toEqual(["AP8=", "AP8="]);
  } finally {
    if (descriptor) Object.defineProperty(Uint8Array.prototype, "toBase64", descriptor);
    else Reflect.deleteProperty(Uint8Array.prototype, "toBase64");
  }
});
