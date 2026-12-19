// A text file too large to hold, edited without holding it: the document is a list of pieces,
// each either a range of the original file's lines or lines changed here. Only the changes are
// in memory; reading, searching and saving go through the pieces.
import { findLine, lineOffset, readLines, type LineIndex } from "./line-index";

export type Piece = { readonly kind: "file"; readonly from: number; readonly to: number } | { readonly kind: "text"; readonly lines: readonly string[] };

export type LineBreak = "\n" | "\r\n";

/** A document's edits over its file, as a recovery copy stores them. */
export interface PieceEdits {
  pieces: readonly Piece[];
  lineBreak: LineBreak;
  /** The file's size and line count, to check the edits still belong to it. */
  size: number;
  lines: number;
  /** When the file was last changed, where known (a File). */
  modified?: number;
}

const size = (p: Piece): number => (p.kind === "file" ? p.to - p.from : p.lines.length);

/** Text as bytes in the file's own encoding. */
export function encodeLines(text: string, encoding: LineIndex["encoding"]): Uint8Array {
  if (encoding === "utf-8") return new TextEncoder().encode(text);
  const out = new Uint8Array(text.length * 2);
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    out[i * 2 + (encoding === "utf-16le" ? 0 : 1)] = c & 0xff;
    out[i * 2 + (encoding === "utf-16le" ? 1 : 0)] = c >> 8;
  }
  return out;
}

/** The file's line break, from its first one; LF when it has none. */
export async function detectLineBreak(blob: Blob, index: LineIndex): Promise<LineBreak> {
  const head = new Uint8Array(await blob.slice(index.bom, Math.min(blob.size, index.bom + 1024 * 1024)).arrayBuffer());
  const unit = index.encoding === "utf-8" ? 1 : 2;
  for (let i = 0; i + unit <= head.length; i += unit) {
    const lf = index.encoding === "utf-16be" ? head[i] === 0 && head[i + 1] === 0x0a : head[i] === 0x0a && (unit === 1 || head[i + 1] === 0);
    if (!lf) continue;
    if (i < unit) return "\n";
    const crAt = i - unit;
    const cr = index.encoding === "utf-16be" ? head[crAt] === 0 && head[crAt + 1] === 0x0d : head[crAt] === 0x0d && (unit === 1 || head[crAt + 1] === 0);
    return cr ? "\r\n" : "\n";
  }
  return "\n";
}

export class PieceDoc {
  private pieces: Piece[];
  private undoStack: Piece[][] = [];
  private redoStack: Piece[][] = [];

  constructor(
    readonly blob: Blob,
    readonly index: LineIndex,
    readonly lineBreak: LineBreak = "\n",
  ) {
    this.pieces = [{ kind: "file", from: 0, to: index.lines }];
  }

  get lines(): number {
    let n = 0;
    for (const p of this.pieces) n += size(p);
    return n;
  }

  /** Whether anything differs from the file. */
  /** The document as it stands, to compare with a later one: undo and redo bring back the same value. */
  get version(): unknown {
    return this.pieces;
  }

  get edited(): boolean {
    return !(this.pieces.length === 1 && this.pieces[0]!.kind === "file" && this.pieces[0]!.from === 0 && this.pieces[0]!.to === this.index.lines);
  }

  /** The pieces covering document lines [from, to), each clipped to that range. */
  private span(from: number, to: number): Piece[] {
    const out: Piece[] = [];
    let at = 0;
    for (const p of this.pieces) {
      const n = size(p);
      const a = Math.max(from, at);
      const b = Math.min(to, at + n);
      if (a < b) out.push(p.kind === "file" ? { kind: "file", from: p.from + a - at, to: p.from + b - at } : { kind: "text", lines: p.lines.slice(a - at, b - at) });
      at += n;
      if (at >= to) break;
    }
    return out;
  }

  /** Lines [from, from + count) for display: long lines cut at `maxChars`. */
  async read(from: number, count: number, maxChars = 4000): Promise<string[]> {
    const out: string[] = [];
    for (const p of this.span(from, Math.min(this.lines, from + count))) {
      if (p.kind === "text") out.push(...p.lines.map((l) => (l.length > maxChars ? l.slice(0, maxChars) : l)));
      else out.push(...(await readLines(this.blob, this.index, p.from, p.to - p.from, maxChars)));
    }
    return out;
  }

  /** Bytes of the original file that lines [from, to) take, for budgeting an exact read. */
  async byteSize(from: number, to: number): Promise<number> {
    let n = 0;
    for (const p of this.span(from, to)) {
      if (p.kind === "text") for (const l of p.lines) n += l.length * 3 + 2;
      else n += (await this.fileEnd(p.to)) - (await lineOffset(this.blob, this.index, p.from));
    }
    return n;
  }

  private async fileEnd(line: number): Promise<number> {
    return line >= this.index.lines ? this.blob.size : lineOffset(this.blob, this.index, line);
  }

  /** Lines [from, to) exactly, nothing cut: for editing them. */
  async readExact(from: number, to: number): Promise<string[]> {
    const out: string[] = [];
    for (const p of this.span(from, to)) {
      if (p.kind === "text") {
        out.push(...p.lines);
        continue;
      }
      const start = await lineOffset(this.blob, this.index, p.from);
      const end = await this.fileEnd(p.to);
      const text = new TextDecoder(this.index.encoding, { ignoreBOM: true }).decode(await this.blob.slice(start, end).arrayBuffer());
      const lines = text.split("\n").map((l) => (l.endsWith("\r") ? l.slice(0, -1) : l));
      // Up to the start of line `to` takes line `to - 1`'s break too: drop the empty tail that leaves.
      if (p.to < this.index.lines) lines.pop();
      out.push(...lines.slice(0, p.to - p.from));
    }
    return out;
  }

  /** Replaces document lines [from, to) with `lines`; undoable. */
  replace(from: number, to: number, lines: readonly string[]): void {
    this.undoStack.push(this.pieces);
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    const total = this.lines;
    const next = [...this.span(0, from), ...(lines.length ? [{ kind: "text", lines: [...lines] } as Piece] : []), ...this.span(to, total)];
    // Neighbouring changed lines join into one piece.
    const merged: Piece[] = [];
    for (const p of next) {
      const last = merged[merged.length - 1];
      if (last?.kind === "text" && p.kind === "text") merged[merged.length - 1] = { kind: "text", lines: [...last.lines, ...p.lines] };
      else if (last?.kind === "file" && p.kind === "file" && last.to === p.from) merged[merged.length - 1] = { kind: "file", from: last.from, to: p.to };
      else if (size(p) > 0) merged.push(p);
    }
    this.pieces = merged.length ? merged : [{ kind: "text", lines: [""] }];
  }

  /** The edits, for a recovery copy: small, and only meaningful over this same file. */
  exportEdits(): PieceEdits {
    const modified = this.blob instanceof File ? this.blob.lastModified : undefined;
    return { pieces: this.pieces, lineBreak: this.lineBreak, lines: this.index.lines, size: this.blob.size, ...(modified ? { modified } : {}) };
  }

  /** Puts recovered edits back; false when they were made over a different file. */
  restoreEdits(edits: PieceEdits): boolean {
    if (edits.size !== this.blob.size || edits.lines !== this.index.lines) return false;
    if (edits.modified && this.blob instanceof File && this.blob.lastModified && edits.modified !== this.blob.lastModified) return false;
    const valid = edits.pieces.every((p) => (p.kind === "text" ? Array.isArray(p.lines) : p.from >= 0 && p.to <= this.index.lines && p.from < p.to));
    if (!valid || !edits.pieces.length) return false;
    this.undoStack.push(this.pieces);
    this.pieces = [...edits.pieces];
    return true;
  }

  /** Goes back to an earlier `version` (text put back as it was); undoable. */
  revertTo(version: unknown): void {
    if (version === this.pieces) return;
    this.undoStack.push(this.pieces);
    this.redoStack = [];
    this.pieces = version as Piece[];
  }

  undo(): boolean {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    this.redoStack.push(this.pieces);
    this.pieces = prev;
    return true;
  }

  redo(): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.undoStack.push(this.pieces);
    this.pieces = next;
    return true;
  }

  /** The first line at or after `from` (and before `until`) containing `needle`, case ignored; -1 if none. */
  async find(needle: string, from: number, until: number, keepGoing: () => Promise<boolean>): Promise<number> {
    const want = needle.toLowerCase();
    let at = 0;
    for (const p of this.pieces) {
      const n = size(p);
      const a = Math.max(from, at);
      const b = Math.min(until, at + n);
      if (a < b) {
        if (p.kind === "text") {
          for (let i = a; i < b; i++) if (p.lines[i - at]!.toLowerCase().includes(want)) return i;
        } else {
          const hit = await findLine(this.blob, this.index, needle, p.from + a - at, p.from + b - at, keepGoing);
          if (hit >= 0) return hit - p.from + at;
          if (!(await keepGoing())) return -1;
        }
      }
      at += n;
      if (at >= until) break;
    }
    return -1;
  }

  /** The whole document as a Blob: slices of the file and the changed lines, nothing else copied. */
  async toBlob(): Promise<Blob> {
    const { encoding, bom } = this.index;
    const eol = this.lineBreak;
    const out: BlobPart[] = bom ? [this.blob.slice(0, bom)] : [];
    for (const [i, p] of this.pieces.entries()) {
      const last = i === this.pieces.length - 1;
      if (p.kind === "text") {
        out.push(encodeLines(p.lines.join(eol) + (last ? "" : eol), encoding) as BlobPart);
        continue;
      }
      // Up to the next line's start, which takes this range's last line break with it.
      out.push(this.blob.slice(await lineOffset(this.blob, this.index, p.from), await this.fileEnd(p.to)));
      // The file's last line has no break after it: one is needed when changed lines follow.
      if (p.to >= this.index.lines && !last) out.push(encodeLines(eol, encoding) as BlobPart);
    }
    return new Blob(out);
  }
}
