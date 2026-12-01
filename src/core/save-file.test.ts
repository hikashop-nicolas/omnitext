// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { downloadBytes } from "./save-file";

afterEach(() => vi.useRealTimers());

it("downloads under the given name and revokes the URL only later", () => {
  vi.useFakeTimers();
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    expect(this.download).toBe("a.bin");
    expect(this.href).toMatch(/^blob:/);
  });
  downloadBytes(new Uint8Array([1]), "a.bin");
  expect(click).toHaveBeenCalledOnce();
  expect(revoke).not.toHaveBeenCalled();
  vi.advanceTimersByTime(60_000);
  expect(revoke).toHaveBeenCalledOnce();
});
