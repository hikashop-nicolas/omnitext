// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("localml/consent", () => ({ setRemoteConsentHandler: () => {} }));
const { requestWebPictures } = await import("./remote-consent");
const { saveSettings } = await import("./settings");

const button = (cls: string) => document.querySelector<HTMLButtonElement>(`.modal-actions .${cls}`);

describe("web pictures consent", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    saveSettings({ webPictures: "ask" });
  });

  it("follows the setting without asking", async () => {
    saveSettings({ webPictures: "allow" });
    expect(await requestWebPictures(["a.test"], "d")).toBe(true);
    saveSettings({ webPictures: "deny" });
    expect(await requestWebPictures(["a.test"], "d")).toBe(false);
    expect(document.querySelector(".modal")).toBeNull();
  });

  it("asks once per document and site, naming the sites", async () => {
    const first = requestWebPictures(["a.test", "b.test"], "one.md");
    expect(document.querySelector(".modal-card")!.textContent).toContain("a.test, b.test");
    button("btn-primary")!.click();
    expect(await first).toBe(true);
    expect(await requestWebPictures(["a.test"], "one.md")).toBe(true);
    expect(document.querySelector(".modal")).toBeNull();

    const other = requestWebPictures(["a.test"], "two.md");
    button("btn:not(.btn-primary)")!.click();
    expect(await other).toBe(false);
    expect(await requestWebPictures(["a.test"], "two.md")).toBe(false);
  });

  it("leaves pictures unloaded when the dialog is closed, and asks again next time", async () => {
    const closed = requestWebPictures(["c.test"], "three.md");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(await closed).toBe(false);
    const again = requestWebPictures(["c.test"], "three.md");
    expect(document.querySelector(".modal")).not.toBeNull();
    button("btn-primary")!.click();
    expect(await again).toBe(true);
  });
});

describe("web pictures consent, two views", () => {
  it("shares a question still open", async () => {
    document.body.innerHTML = "";
    saveSettings({ webPictures: "ask" });
    const a = requestWebPictures(["e.test"], "four.md");
    const b = requestWebPictures(["e.test"], "four.md");
    expect(document.querySelectorAll(".modal").length).toBe(1);
    button("btn-primary")!.click();
    expect([await a, await b]).toEqual([true, true]);
  });
});
