// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("localml/consent", () => ({ setRemoteConsentHandler: () => {} }));
const { requestBasemap } = await import("./remote-consent");
const { getSettings, saveSettings } = await import("./settings");

describe("map background consent", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    saveSettings({ mapBasemap: "ask" });
  });

  it("shows one dialog for maps opened while it is up, and remembers the answer", async () => {
    const first = requestBasemap();
    const second = requestBasemap();
    expect(document.querySelectorAll(".modal")).toHaveLength(1);
    document.querySelector<HTMLButtonElement>(".modal-actions .btn-primary")!.click();
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(getSettings().mapBasemap).toBe("allow");
    expect(document.querySelector(".modal")).toBeNull();
  });

  it("asks again after a dialog closed without an answer", async () => {
    const closed = requestBasemap();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(await closed).toBe(false);
    void requestBasemap();
    expect(document.querySelectorAll(".modal")).toHaveLength(1);
  });
});
