// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import type { EditorMountContext, HostAPI } from "../core/types";
import { binaryEditor } from "./binary.impl";

const host = {
  workspace: { getActiveDocument: () => null, exportFile: () => undefined, openActiveAsText: () => undefined },
} as unknown as HostAPI;

function mount(filename: string, bytes: Uint8Array): HTMLElement {
  const box = document.createElement("div");
  const ctx = { text: "", bytes, binary: true, filename, model: null, format: null, view: "binary", onChange: () => undefined };
  binaryEditor.create(host).mount(box, ctx as unknown as EditorMountContext);
  return box;
}

const bytes = Uint8Array.from({ length: 1024 }, (_, i) => (i * 37 + 11) % 256);

describe("hex view of a WhatsApp backup", () => {
  it("shows a card above the hex dump saying what the file is and why it stays shut", () => {
    const box = mount("msgstore-2024-03-01.1.db.crypt14", bytes);
    const card = box.querySelector(".ot-bin-card")!;
    expect(card).not.toBeNull();
    const text = card.textContent!;
    expect(card.querySelector("h2")!.textContent).toBe("WhatsApp encrypted chat backup (version 14)");
    expect(text).toContain("It holds your chats and messages.");
    expect(text).toContain("which WhatsApp keeps");
    expect(text).toContain("msgstore-2024-03-01.1.db.crypt14");
    expect(text).toContain("1.0 KB");
    expect(card.querySelector("code")!.textContent).toBe("0b 30 55 7a 9f c4 e9 0e 33 58 7d a2 c7 ec 11 36 …");
    expect(text).toContain("never changes this file");
    // card first, hex below
    expect(card.compareDocumentPosition(box.querySelector(".ot-bin-hex")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("offers neither Open as text nor the ask for this format", () => {
    const box = mount("wa.db.crypt15", bytes);
    const buttons = [...box.querySelectorAll("button")].map((b) => b.textContent);
    expect(buttons).toEqual(["Download"]);
    expect(box.querySelector(".ot-bin-ask")).toBeNull();
    expect(box.querySelector(".ot-bin-card")!.textContent).toContain("It holds your WhatsApp contacts.");
  });

  it("leaves other binary files to the plain hex view", () => {
    const box = mount("mystery.bin", bytes);
    expect(box.querySelector(".ot-bin-card")).toBeNull();
    expect(box.querySelector(".ot-bin-ask")).not.toBeNull();
  });
});
