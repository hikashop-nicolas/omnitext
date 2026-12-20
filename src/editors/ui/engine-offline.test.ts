import { afterEach, describe, expect, it, vi } from "vitest";
import { engineUnreachable } from "./engine-offline";

describe("engineUnreachable", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("is a failed fetch", () => expect(engineUnreachable(new TypeError("Failed to fetch"))).toBe(true));
  it("is Safari's failed load", () => expect(engineUnreachable(new TypeError("Load failed"))).toBe(true));
  it("is not a broken file", () => expect(engineUnreachable(new Error("invalid xref table"))).toBe(false));
  it("is anything while offline", () => {
    vi.stubGlobal("navigator", { onLine: false });
    expect(engineUnreachable(new Error("x"))).toBe(true);
  });
});
