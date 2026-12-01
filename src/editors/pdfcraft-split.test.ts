// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { OmnitextEngine } from "../core/engine";
import { PdfCraftInstance, pdfCraftEditor } from "./pdfcraft.impl";
import { PptxCraftInstance } from "./pptxcraft.impl";
import { renderMethods } from "./pdfcraft-render";
import { mediaMethods } from "./pdfcraft-media";
import { pointerMethods } from "./pdfcraft-pointer";
import { selectionMethods } from "./pdfcraft-selection";
import { commandMethods } from "./pdfcraft-commands";
import { dialogMethods } from "./pdfcraft-dialogs";
import { formScriptMethods } from "./pdfcraft-formjs";
import { textEditMethods } from "./pdfcraft-textedit";
import { sessionMethods } from "./pdfcraft-session";
import { commandMethods as deckCommands } from "./pptxcraft-commands";
import { presentMethods } from "./pptxcraft-present";
import { actionChoice, actionDetails, actionFrom, bounds, hex, plainLetters, rgb } from "./pdfcraft-shared";

// The two big editors are split into method modules mixed into their class: each must land on it.
describe("editor method modules", () => {
  const pdf = [renderMethods, mediaMethods, pointerMethods, selectionMethods, commandMethods, dialogMethods, formScriptMethods, textEditMethods, sessionMethods];
  it.each(pdf.map((m, i) => [i, m] as const))("pdfcraft module %i is on the class", (_, m) => {
    for (const k of Object.keys(m)) expect((PdfCraftInstance.prototype as unknown as Record<string, unknown>)[k]).toBe((m as Record<string, unknown>)[k]);
  });
  it("pptxcraft modules are on the class", () => {
    for (const m of [deckCommands, presentMethods]) for (const k of Object.keys(m)) expect((PptxCraftInstance.prototype as unknown as Record<string, unknown>)[k]).toBe((m as Record<string, unknown>)[k]);
  });

  it("pdfcraft mounts and disposes cleanly without an engine", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const inst = pdfCraftEditor.create(new OmnitextEngine({ fallbackEditorId: "codemirror" }).host("test"));
    inst.mount(host, { text: "", bytes: new Uint8Array([37, 80, 68, 70]), binary: true, model: null, format: null, view: "pdf", onChange: () => undefined });
    expect(host.querySelector(".ot-pc")).not.toBeNull();
    await new Promise((r) => setTimeout(r, 20));
    inst.dispose();
    expect(host.querySelector(".ot-pc")).toBeNull();
  });
});

describe("pdfcraft shared helpers", () => {
  it("round-trips a field action through the properties dialog's choice and details", () => {
    const go = { kind: "goto", page: 4 } as const;
    expect(actionChoice(go)).toBe("goto");
    expect(actionDetails(go)).toBe("5");
    expect(actionFrom("goto", "5")).toEqual(go);
    expect(actionFrom("hide", "a, b ,")).toEqual({ kind: "showhide", fields: ["a", "b"], hide: true });
    expect(actionChoice({ kind: "named", name: "SaveAs" })).toBe("keep");
    expect(actionFrom("keep", "")).toBeNull();
  });

  it("converts colours, joins boxes and unfolds ligatures", () => {
    expect(hex([1, 0.5, 0])).toBe("#ff8000");
    expect(rgb("#ff0000")).toEqual([1, 0, 0]);
    expect(bounds([[0, 5, 10, 10], [2, 1, 4, 20]])).toEqual([0, 1, 10, 20]);
    expect(plainLetters("ﬁne")).toBe("fine");
  });
});
