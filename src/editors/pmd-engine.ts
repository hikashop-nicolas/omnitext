// The Portable Markdown reference engine (pmd-rs's pmd-web crate, MIT, Gianluca Esposito) as wasm.
// A typed port of pmd-web's pmd.js (MIT, same author): no bindings, the module imports nothing.

/** What the engine says of a file before any of its pages. */
export interface PmdProblem {
  line: number;
  code: string;
  message: string;
  warning: boolean;
}

export interface PmdInfo {
  valid: boolean;
  problems: PmdProblem[];
  stale: boolean;
  recorded?: boolean;
  title?: string;
  lang?: string;
  pages?: number;
  /** Page size in points. */
  width?: number;
  height?: number;
  labels?: string[];
  faces?: number;
  /** id -> [page, y in points]. */
  anchors?: Record<string, [number, number]>;
  /** [level, text, page, y in points]. */
  outline?: [number, string, number, number][];
}

/** Words, links and form fields of a page, in points from the top left corner. */
export interface PmdPageText {
  words: [number, number, number, number, string][];
  links: [string, number, number, number, number][];
  fields: [string, string, string | null, string | null, number, number, number, number, number, number][];
}

interface PmdExports {
  memory: WebAssembly.Memory;
  pmd_input(len: number): number;
  pmd_result(): number;
  pmd_result_len(): number;
  pmd_open(): number;
  pmd_page(i: number): number;
  pmd_text(i: number): number;
  pmd_face(i: number): number;
  pmd_pdf(): number;
  pmd_json(): number;
}

/** Larger files are refused before they reach the engine (the format is one text file, assets inline). */
export const PMD_MAX_BYTES = 64 << 20;

const decoder = new TextDecoder();
const encoder = new TextEncoder();

/** An open file; each has its own instance, so files never share memory. */
export class PmdFile {
  readonly info: PmdInfo;

  constructor(private readonly ex: PmdExports, bytes: Uint8Array) {
    const at = ex.pmd_input(bytes.length);
    new Uint8Array(ex.memory.buffer, at, bytes.length).set(bytes);
    this.info = JSON.parse(decoder.decode(this.answer(() => ex.pmd_open()))) as PmdInfo;
  }

  /** Calls the engine and copies its answer; a 0 return means the answer is an error message. */
  private answer(call: () => number): Uint8Array {
    const ok = call();
    // The memory may have grown during the call, so it is looked up after it.
    const bytes = new Uint8Array(this.ex.memory.buffer, this.ex.pmd_result(), this.ex.pmd_result_len()).slice();
    if (!ok) throw new Error(decoder.decode(bytes));
    return bytes;
  }

  /** A page as a self-contained SVG document (glyphs are paths). Pages count from zero. */
  page(index: number): string {
    return decoder.decode(this.answer(() => this.ex.pmd_page(index)));
  }

  text(index: number): PmdPageText {
    return JSON.parse(decoder.decode(this.answer(() => this.ex.pmd_text(index)))) as PmdPageText;
  }

  /** The structure of the document (meta, body, assets...). */
  json(): Record<string, unknown> {
    return JSON.parse(decoder.decode(this.answer(() => this.ex.pmd_json()))) as Record<string, unknown>;
  }

  pdf(): Uint8Array {
    return this.answer(() => this.ex.pmd_pdf());
  }
}

/** Opens a file with a compiled engine module. */
export async function openPmd(module: WebAssembly.Module, source: string | Uint8Array): Promise<PmdFile> {
  const bytes = typeof source === "string" ? encoder.encode(source) : source;
  if (bytes.length > PMD_MAX_BYTES) throw new Error(`the file is larger than ${PMD_MAX_BYTES >> 20} MB`);
  const instance = await WebAssembly.instantiate(module, {});
  return new PmdFile(instance.exports as unknown as PmdExports, bytes);
}

/** Only web and mail links leave the document; anything else (javascript:, file:, data:) is dropped. */
export function linkKind(target: string): "anchor" | "external" | null {
  if (/^#[^\s]+$/.test(target)) return "anchor";
  if (/^(https?:\/\/|mailto:)/i.test(target)) return "external";
  return null;
}

/** The text a file shows when it cannot be laid out: its body section, or the whole text. */
const RAW_CAP = 200_000;
export function rawText(text: string): string {
  const body = /^%PMD:body[^\n]*\n([\s\S]*?)(?=^%PMD:)/m.exec(text)?.[1] ?? text;
  return body.length > RAW_CAP ? body.slice(0, RAW_CAP) + "\n…" : body;
}
