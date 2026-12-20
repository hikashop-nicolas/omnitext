// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { chooseBetween } from "./choice-dialog";

const buttons = () => [...document.querySelectorAll<HTMLButtonElement>(".choice-dialog button")];
const key = (k: string, shiftKey = false) => document.dispatchEvent(new KeyboardEvent("keydown", { key: k, shiftKey, bubbles: true }));

describe("chooseBetween with a Cancel button", () => {
  it("focuses the first answer and cycles Tab through all three", async () => {
    const answer = chooseBetween("T", "B", "Copy", "Overwrite", "Cancel");
    const [cancel, second, first] = buttons();
    expect(buttons().map((b) => b.textContent)).toEqual(["Cancel", "Overwrite", "Copy"]);
    expect(document.activeElement).toBe(first);
    key("Tab");
    expect(document.activeElement).toBe(second);
    key("Tab");
    expect(document.activeElement).toBe(cancel);
    key("Tab");
    expect(document.activeElement).toBe(first);
    key("Tab", true);
    expect(document.activeElement).toBe(cancel);
    cancel!.click();
    expect(await answer).toBeNull();
    expect(buttons()).toHaveLength(0);
  });

  it("answers with the button pressed, or null on Escape", async () => {
    const a = chooseBetween("T", "B", "Copy", "Overwrite", "Cancel");
    buttons()[1]!.click();
    expect(await a).toBe("second");
    const b = chooseBetween("T", "B", "Copy", "Overwrite", "Cancel");
    key("Escape");
    expect(await b).toBeNull();
  });

  it("keeps two buttons without one", async () => {
    const a = chooseBetween("T", "B", "Yes", "No");
    expect(buttons()).toHaveLength(2);
    buttons()[1]!.click();
    expect(await a).toBe("first");
  });
});
