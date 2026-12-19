import JSON5 from "json5";

// Tree edits written back into a JSON5 file's own text, so comments, quotes, trailing commas
// and layout outside the edited values survive. Anything this cannot place (a reordered object)
// falls back to rewriting the file, as before; every result is parsed back and checked.

interface Scalar { kind: "scalar"; start: number; end: number; quote: string | null }
interface Member { key: string; keyStart: number; keyEnd: number; keyQuote: string | null; value: Node }
interface Obj { kind: "object"; start: number; end: number; members: Member[] }
interface Arr { kind: "array"; start: number; end: number; items: Node[] }
type Node = Scalar | Obj | Arr;

/** Positions of every key and value; JSON5.parse has already said the text is valid. */
function locate(text: string): Node {
  let i = 0;
  const space = (): void => {
    for (;;) {
      if (/\s/.test(text[i] ?? "") || text[i] === "﻿") i++;
      else if (text.startsWith("//", i)) i = text.indexOf("\n", i) < 0 ? text.length : text.indexOf("\n", i);
      else if (text.startsWith("/*", i)) i = text.indexOf("*/", i + 2) + 2;
      else return;
    }
  };
  const string = (): void => {
    const q = text[i++];
    while (text[i] !== q) i += text[i] === "\\" ? 2 : 1;
    i++;
  };
  const value = (): Node => {
    space();
    const start = i;
    const c = text[i];
    if (c === "{") {
      i++;
      const members: Member[] = [];
      for (space(); text[i] !== "}"; space()) {
        const keyStart = i;
        const keyQuote = text[i] === '"' || text[i] === "'" ? text[i]! : null;
        if (keyQuote) string();
        else while (/[\w$\\\u0080-￿]/.test(text[i] ?? "")) i++;
        const keyEnd = i;
        space();
        i++; // the colon
        const v = value();
        const key = Object.keys(JSON5.parse(`{${text.slice(keyStart, keyEnd)}:0}`) as object)[0]!;
        members.push({ key, keyStart, keyEnd, keyQuote, value: v });
        space();
        if (text[i] === ",") i++;
      }
      i++;
      return { kind: "object", start, end: i, members };
    }
    if (c === "[") {
      i++;
      const items: Node[] = [];
      for (space(); text[i] !== "]"; space()) {
        items.push(value());
        space();
        if (text[i] === ",") i++;
      }
      i++;
      return { kind: "array", start, end: i, items };
    }
    if (c === '"' || c === "'") {
      string();
      return { kind: "scalar", start, end: i, quote: c };
    }
    while (i < text.length && !/[\s,\]}/]/.test(text[i]!)) i++;
    return { kind: "scalar", start, end: i, quote: null };
  };
  return value();
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (isRecord(a) && isRecord(b)) {
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k, i) => k === kb[i] && same(a[k], b[k]));
  }
  return false;
}

interface Splice { from: number; to: number; text: string }
class Reorder extends Error {}

export function json5TreeWriter(text: string): (v: unknown) => string {
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  const unit = /\n([ \t]+)\S/.exec(text)?.[1] ?? "  ";

  const lineStart = (at: number): number => text.lastIndexOf("\n", at - 1) + 1;
  const indentAt = (at: number): string => /^[ \t]*/.exec(text.slice(lineStart(at)))![0];
  const onOwnLine = (at: number): boolean => /^[ \t]*$/.test(text.slice(lineStart(at), at));
  /** After a value: its comma and a comment on the same line, up to the line break, or null if more follows. */
  const restOfLine = (at: number): { comma: boolean; end: number } | null => {
    const m = /^[ \t]*(,?)[ \t]*(\/\/[^\n]*|\/\*.*?\*\/[ \t]*)?\r?\n/.exec(text.slice(at));
    return m ? { comma: m[1] === ",", end: at + m[0].length } : null;
  };

  const render = (v: unknown, quote: string | null, indent: string): string => {
    if (typeof v === "string") {
      if (quote === "'") return `'${JSON.stringify(v).slice(1, -1).replace(/\\"/g, '"').replace(/'/g, "\\'")}'`;
      return JSON.stringify(v);
    }
    const out = JSON5.stringify(v, null, isRecord(v) || Array.isArray(v) ? unit : undefined);
    return out.split("\n").join(nl + indent);
  };
  const renderKey = (key: string, like: Member | undefined): string => {
    if (like && !like.keyQuote && /^[A-Za-z_$][\w$]*$/.test(key)) return key;
    return render(key, like?.keyQuote ?? '"', "");
  };

  function merge(node: Node, value: unknown, old: unknown, out: Splice[]): void {
    if (same(value, old)) return;
    if (node.kind === "object" && isRecord(value) && isRecord(old)) return mergeObject(node, value, old, out);
    if (node.kind === "array" && Array.isArray(value) && Array.isArray(old)) return mergeArray(node, value, old, out);
    out.push({ from: node.start, to: node.end, text: render(value, node.kind === "scalar" ? node.quote : null, indentAt(node.start)) });
  }

  /** Takes an entry out with its line when it has one, else with its comma. */
  function remove(start: number, end: number, prevEnd: number | null, nextStart: number | null, out: Splice[]): void {
    const rest = restOfLine(end);
    if (onOwnLine(start) && rest) out.push({ from: lineStart(start), to: rest.end, text: "" });
    else if (nextStart !== null) out.push({ from: start, to: nextStart, text: "" });
    else if (prevEnd !== null) out.push({ from: prevEnd, to: end, text: "" });
    else out.push({ from: start, to: end + (/^\s*,/.exec(text.slice(end))?.[0].length ?? 0), text: "" });
  }

  /** Adds entries after the last one, in its layout, or replaces an empty container. */
  function append(node: Obj | Arr, last: { start: number; end: number } | undefined, entries: string[], out: Splice[]): void {
    if (!entries.length) return;
    if (!last) {
      const inner = unit;
      const base = indentAt(node.start);
      const [open, close] = node.kind === "object" ? ["{", "}"] : ["[", "]"];
      out.push({ from: node.start, to: node.end, text: `${open}${nl}${entries.map((e) => base + inner + e).join("," + nl)}${nl}${base}${close}` });
      return;
    }
    const rest = restOfLine(last.end);
    if (onOwnLine(last.start) && rest) {
      const indent = indentAt(last.start);
      if (!rest.comma) out.push({ from: last.end, to: last.end, text: "," });
      out.push({ from: rest.end, to: rest.end, text: entries.map((e, k) => `${indent}${e}${k < entries.length - 1 || rest.comma ? "," : ""}${nl}`).join("") });
    } else {
      out.push({ from: last.end, to: last.end, text: entries.map((e) => `, ${e}`).join("") });
    }
  }

  function mergeObject(node: Obj, value: Record<string, unknown>, old: Record<string, unknown>, out: Splice[]): void {
    const keys = Object.keys(value);
    const members = node.members;
    const kept = members.filter((m) => m.key in value);
    const gone = members.filter((m) => !(m.key in value));
    const added = keys.filter((k) => !members.some((m) => m.key === k));
    // A new key in the place of one that went away is a rename.
    const renamed = new Map<string, Member>();
    for (const k of added) {
      const at = keys.indexOf(k);
      const m = members[at];
      if (m && gone.includes(m) && !renamed.has(k)) renamed.set(k, m);
    }
    const inPlace = members.filter((m) => m.key in value || [...renamed.values()].includes(m));
    const order = inPlace.map((m) => [...renamed].find(([, r]) => r === m)?.[0] ?? m.key);
    if (order.some((k, n) => keys[n] !== k)) throw new Reorder();
    for (const m of kept) merge(m.value, value[m.key], old[m.key], out);
    for (const [k, m] of renamed) {
      out.push({ from: m.keyStart, to: m.keyEnd, text: renderKey(k, m) });
      merge(m.value, value[k], old[m.key], out);
    }
    members.forEach((m, n) => {
      if (inPlace.includes(m)) return;
      remove(m.keyStart, m.value.end, n > 0 ? members[n - 1]!.value.end : null, members[n + 1]?.keyStart ?? null, out);
    });
    const fresh = keys.slice(order.length);
    const lastKept = [...inPlace].pop();
    const indent = lastKept ? indentAt(lastKept.keyStart) : indentAt(node.start) + unit;
    append(node, lastKept && { start: lastKept.keyStart, end: lastKept.value.end }, fresh.map((k) => `${renderKey(k, lastKept)}: ${render(value[k], lastKept?.value.kind === "scalar" ? lastKept.value.quote : '"', indent)}`), out);
  }

  function mergeArray(node: Arr, value: unknown[], old: unknown[], out: Splice[]): void {
    const shared = Math.min(value.length, node.items.length);
    for (let n = 0; n < shared; n++) merge(node.items[n]!, value[n], old[n], out);
    for (let n = node.items.length - 1; n >= value.length; n--) {
      const it = node.items[n]!;
      remove(it.start, it.end, n > 0 ? node.items[n - 1]!.end : null, null, out);
    }
    const last = shared ? node.items[shared - 1] : undefined;
    const quote = last?.kind === "scalar" ? last.quote : '"';
    const indent = last ? indentAt(last.start) : indentAt(node.start) + unit;
    append(node, last, value.slice(shared).map((v) => render(v, quote, indent)), out);
  }

  return (value) => {
    const old: unknown = JSON5.parse(text);
    if (same(value, old)) return text;
    const whole = (): string => JSON5.stringify(value, null, 2);
    try {
      const out: Splice[] = [];
      merge(locate(text), value, old, out);
      let result = text;
      for (const s of out.sort((a, b) => b.from - a.from || b.to - a.to)) result = result.slice(0, s.from) + s.text + result.slice(s.to);
      return same(JSON5.parse(result), value) ? result : whole();
    } catch {
      return whole();
    }
  };
}
