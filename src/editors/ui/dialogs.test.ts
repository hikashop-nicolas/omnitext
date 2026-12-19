// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { formDialog, messageDialog } from "./dialogs";

describe("editor dialogs", () => {
  it("give the keys back to what had them when they close", async () => {
    const root = document.body.appendChild(document.createElement("div"));
    const tool = root.appendChild(document.createElement("button"));
    tool.focus();
    const shown = messageDialog(root, { title: "Find", message: "1 found.", ok: "OK" });
    expect(document.activeElement).not.toBe(tool); // OK has them while it is open
    (root.querySelector(".ot-pcd-card button.primary") as HTMLButtonElement).click();
    await shown;
    expect(document.activeElement).toBe(tool);

    const asked = formDialog(root, { title: "Find", fields: [{ key: "find", label: "Find", kind: "text", value: "" }], ok: "Find", cancel: "Cancel" });
    (root.querySelector(".ot-pcd-card input") as HTMLInputElement).focus();
    (root.querySelector(".ot-pcd-card button:not(.primary)") as HTMLButtonElement).click();
    expect(await asked).toBeNull();
    expect(document.activeElement).toBe(tool);
    root.remove();
  });
});
