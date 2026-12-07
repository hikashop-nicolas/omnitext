import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorInstance, EditorMountContext } from "../core/types";

// The richdoc adapter against a stand-in editor: what it passes at mount, and how each host
// call (text, focus, Back, save warnings, exports, read failure) reaches the editor.

interface Opts {
  fileName?: string;
  spellcheck?: boolean;
  onSpellcheckChange?: (on: boolean) => void;
  author?: string;
}

class StubEditor {
  opts: Opts;
  focused = 0;
  topmost = [true, false];
  constructor(opts: Opts, public via: string) {
    this.opts = opts;
  }
  getText = (): string => "One\nTwo";
  focus = (): void => void this.focused++;
  closeTopmost = (): boolean => this.topmost.shift() ?? false;
  saveLosses = () => [{ code: "macros", message: "Its macros (VBA code) are not saved." }];
  getBytes = async (): Promise<Uint8Array> => new Uint8Array([1, 2, 3]);
  setPrintHandler = (): void => undefined;
  destroy = (): void => undefined;
}

const made: StubEditor[] = [];
let info: { format: string | null; flat?: boolean; problem?: unknown } = { format: "docx" };
let failCreate = false;

const factory = (via: string) => async (_c: unknown, _b: Uint8Array, opts: Opts) => {
  if (failCreate) throw new Error("boom");
  const e = new StubEditor(opts, via);
  made.push(e);
  return e;
};

vi.mock("richdoc", () => ({
  initLocale: () => Promise.resolve(),
  inspectDocument: () => info,
  createEditorAsync: factory("sniffed"),
  createDocxEditorAsync: factory("docx"),
  createOdtEditorAsync: factory("odt"),
  createDocEditorAsync: factory("doc"),
  odtToFodt: (b: Uint8Array) => new Uint8Array([...b, 70]),
  fodtToOdt: (b: Uint8Array) => new Uint8Array([...b, 79]),
}));

const errors: string[] = [];
const host = { notifications: { error: (m: string) => errors.push(m) }, workspace: {} } as never;

async function mount(module: "docx" | "odt" | "doc", filename = `a.${module}`): Promise<{ inst: EditorInstance; editor: StubEditor | undefined }> {
  const mod = await import(`./${module}.impl`);
  const editorModule = mod[`${module}Editor`] as { create(h: unknown): EditorInstance };
  const inst = editorModule.create(host);
  inst.mount({} as HTMLElement, { text: "", bytes: new Uint8Array([9]), binary: true, filename, model: null, format: null, view: "richtext", onChange: () => undefined } as unknown as EditorMountContext);
  await new Promise((r) => setTimeout(r, 20));
  return { inst, editor: made[made.length - 1] };
}

describe("richdoc adapter", () => {
  beforeEach(() => {
    made.length = 0;
    errors.length = 0;
    info = { format: "docx" };
    failCreate = false;
  });

  it("passes the file name and the spell check choice at mount", async () => {
    const { editor } = await mount("docx", "report.docx");
    expect(editor?.via).toBe("docx");
    expect(editor?.opts.fileName).toBe("report.docx");
    expect(editor?.opts.spellcheck).toBe(false);
    expect(typeof editor?.opts.onSpellcheckChange).toBe("function");
  });

  it("forwards text, focus, Back and save warnings", async () => {
    const { inst, editor } = await mount("docx");
    expect(inst.getText()).toBe("One\nTwo");
    inst.focus();
    expect(editor?.focused).toBe(1);
    expect(inst.back?.()).toBe(true); // a richdoc popover was open
    expect(inst.back?.()).toBe(false); // nothing left: the host goes on
    expect(inst.saveWarnings?.()).toEqual(["Its macros (VBA code) are not saved."]);
  });

  it("opens a .docx saved under a .doc name as the .docx it is", async () => {
    info = { format: "docx" };
    const { editor } = await mount("doc", "letter.doc");
    expect(editor?.via).toBe("sniffed");
  });

  it("keeps its own editor for a file that is none of the three", async () => {
    info = { format: null, problem: { kind: "unsupported", format: "WordPerfect" } };
    const { editor } = await mount("doc", "old.doc");
    expect(editor?.via).toBe("doc");
  });

  it("offers only the real conversion: .odt to flat .fodt and back", async () => {
    info = { format: "odt" };
    const odt = await mount("odt");
    const [toFlat] = odt.inst.exports?.() ?? [];
    expect(toFlat?.ext).toBe(".fodt");
    expect(Array.from((await toFlat!.build()) as Uint8Array)).toEqual([1, 2, 3, 70]);
    info = { format: "odt", flat: true };
    const flat = await mount("odt", "a.fodt");
    expect(flat.inst.exports?.()[0]?.ext).toBe(".odt");
    info = { format: "docx" };
    expect((await mount("docx")).inst.exports?.()).toEqual([]);
  });

  it("reports a construction failure", async () => {
    failCreate = true;
    await mount("docx");
    expect(errors.length).toBe(1);
  });
});
