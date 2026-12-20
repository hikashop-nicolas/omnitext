// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { renderWelcome, setWelcomeRecent, type RecentView, type WelcomeActions } from "./welcome";

const tr = (k: string, v?: Record<string, string | number>) => (v ? `${k}:${Object.values(v).join(",")}` : k);
const actions = (): WelcomeActions => ({ open: vi.fn(), newDialog: vi.fn(), create: vi.fn(), dismiss: vi.fn(), formats: vi.fn(), openRecent: vi.fn(), forgetRecent: vi.fn() });
const quick = [{ id: "docx", label: "Document", ext: "DOCX", tint: "#2b579a" }];
const recent = (n: number): RecentView[] => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, name: `file${i}.md`, ext: "MD", tint: "#7c3aed", when: "now" }));
const mount = (native = false, a = actions()) => {
  const root = renderWelcome(tr, quick, a, { native });
  document.body.replaceChildren(root);
  return { root, a };
};
const rows = (root: HTMLElement) => root.querySelectorAll(".ot-welcome-recent-item");

describe("start screen", () => {
  it("leaves out the recent section when there is nothing to show", () => {
    const { root } = mount();
    setWelcomeRecent(root, []);
    expect(root.querySelector(".ot-welcome-recent")).toBeNull();
  });

  it("shows three recent files, then all of them in place", () => {
    const { root } = mount();
    setWelcomeRecent(root, recent(5));
    expect(rows(root)).toHaveLength(3);
    const toggle = root.querySelector<HTMLButtonElement>(".ot-welcome-recent-toggle")!;
    expect(toggle.textContent).toBe("welcome.showAll:5");
    toggle.click();
    expect(rows(root)).toHaveLength(5);
    expect(root.querySelector(".ot-welcome-recent-toggle")!.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(root.querySelector(".ot-welcome-recent-toggle"));
  });

  it("does not move focus when the list arrives late", () => {
    const { root } = mount();
    const tile = root.querySelector<HTMLButtonElement>(".ot-welcome-tile")!;
    tile.focus();
    setWelcomeRecent(root, recent(2));
    expect(rows(root)).toHaveLength(2);
    expect(document.activeElement).toBe(tile);
  });

  it("removes an entry from the list, never the file, and moves focus to the next row", () => {
    const { root, a } = mount();
    setWelcomeRecent(root, recent(3));
    root.querySelectorAll<HTMLButtonElement>(".ot-welcome-recent-more")[1]!.click();
    const item = document.querySelector<HTMLButtonElement>(".ot-welcome-menu-item")!;
    expect(item.textContent).toBe("welcome.forget");
    item.click();
    expect(a.forgetRecent).toHaveBeenCalledWith("r1");
    setWelcomeRecent(root, recent(3).filter((r) => r.id !== "r1"));
    expect(document.activeElement).toBe(root.querySelectorAll(".ot-welcome-recent-open")[1]);
  });

  it("names each row's options button after its file", () => {
    const { root } = mount();
    setWelcomeRecent(root, recent(1));
    expect(root.querySelector(".ot-welcome-recent-more")!.getAttribute("aria-label")).toBe("welcome.fileOptions:file0.md");
  });

  it("has no drop hint on Android, and both pictures with their own gradients", () => {
    expect(mount(true).root.querySelector(".ot-welcome-lead")).toBeNull();
    const root = mount(false).root;
    expect(root.querySelector(".ot-welcome-lead")).not.toBeNull();
    const ids = [...root.querySelectorAll("linearGradient")].map((g) => g.id);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    expect(root.querySelector(".ot-welcome-art-slot .ot-welcome-art-low")).not.toBeNull();
  });

  it("opens the New dialog from the More tile and the formats catalogue from its link", () => {
    const { root, a } = mount();
    root.querySelector<HTMLButtonElement>(".ot-welcome-more")!.click();
    expect(a.newDialog).toHaveBeenCalled();
    [...root.querySelectorAll<HTMLButtonElement>(".ot-welcome-link")].find((b) => b.textContent?.startsWith("welcome.formats"))!.click();
    expect(a.formats).toHaveBeenCalled();
  });
});
