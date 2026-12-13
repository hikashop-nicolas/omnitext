// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { enhanceTopBar } from "./milkdown-ui";

function topBar(): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML =
    '<div class="milkdown-top-bar"><div class="top-bar-inner">' +
    '<div class="top-bar-heading-selector"><button class="top-bar-heading-button"><span>Paragraph</span></button></div>' +
    '<button class="top-bar-item active"></button><button class="top-bar-item"></button></div></div>';
  document.body.appendChild(root);
  return root;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("enhanceTopBar", () => {
  it("names the buttons and says which are on", async () => {
    const root = topBar();
    enhanceTopBar(root, root);
    root.querySelector(".top-bar-item")!.classList.toggle("active");
    await tick();
    const [bold, italic] = root.querySelectorAll(".top-bar-item");
    expect(bold!.getAttribute("aria-label")).toBeTruthy();
    expect(italic!.getAttribute("aria-label")).not.toBe(bold!.getAttribute("aria-label"));
    expect(bold!.getAttribute("aria-pressed")).toBe("false");
    expect(root.querySelector(".top-bar-heading-button")!.getAttribute("aria-label")).toContain("Paragraph");
  });

  it("works a button from the keyboard, which the editor only hears as a pointer press", () => {
    const root = topBar();
    enhanceTopBar(root, root);
    const bold = root.querySelector<HTMLElement>(".top-bar-item")!;
    let pressed = 0;
    bold.addEventListener("pointerdown", () => pressed++);
    bold.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));
    expect(pressed).toBe(1);
    bold.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })); // a real tap already sent its own
    expect(pressed).toBe(1);
  });
});
