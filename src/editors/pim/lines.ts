// The text model of iCalendar and vCard files: lines in nested components. Every line keeps its
// original characters (folding included), so a file is written back as it was except for what changed.

export interface Param {
  /** Upper case; "" for a bare vCard 2.1 value such as TEL;HOME. */
  name: string;
  /** As written, quotes included. */
  value: string;
}

export interface Line {
  kind: "line";
  raw: string;
  group: string;
  /** Upper case. */
  name: string;
  params: Param[];
  /** Unfolded, still escaped or encoded. */
  value: string;
}

export interface Comp {
  kind: "comp";
  name: string;
  begin: string;
  end: string;
  items: Item[];
}

export type Item = Line | Comp;

export interface Doc {
  items: Item[];
  eol: string;
}

/** Splits at the first `sep` outside double quotes. */
function cut(s: string, sep: string): [string, string] | null {
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '"') quoted = !quoted;
    else if (s[i] === sep && !quoted) return [s.slice(0, i), s.slice(i + 1)];
  }
  return null;
}

/** Splits at every `sep` outside double quotes. */
export function splitQuoted(s: string, sep: string): string[] {
  const out: string[] = [];
  let rest = s;
  for (let c = cut(rest, sep); c; c = cut(rest, sep)) {
    out.push(c[0]);
    rest = c[1];
  }
  return [...out, rest];
}

function parseLine(raw: string, text: string): Line {
  const c = cut(text, ":") ?? (text.indexOf(":") >= 0 ? [text.slice(0, text.indexOf(":")), text.slice(text.indexOf(":") + 1)] as [string, string] : null);
  if (!c) return { kind: "line", raw, group: "", name: "", params: [], value: text };
  const [head, ...ps] = splitQuoted(c[0], ";");
  const dot = head!.lastIndexOf(".");
  return {
    kind: "line",
    raw,
    group: dot >= 0 ? head!.slice(0, dot) : "",
    name: head!.slice(dot + 1).trim().toUpperCase(),
    params: ps.map((p) => {
      const eq = p.indexOf("=");
      return eq < 0 ? { name: "", value: p } : { name: p.slice(0, eq).trim().toUpperCase(), value: p.slice(eq + 1) };
    }),
    value: c[1],
  };
}

const isQp = (text: string): boolean => {
  const c = cut(text, ":");
  return !!c && /;(ENCODING=)?QUOTED-PRINTABLE(;|$)/i.test(c[0]);
};

export function parseDoc(text: string): Doc {
  const physical = text.match(/[^\r\n]*(?:\r\n|\n|\r)|[^\r\n]+$/g) ?? [];
  const bare = (s: string): string => s.replace(/[\r\n]+$/, "");
  const root: Item[] = [];
  const stack: Comp[] = [];
  const here = (): Item[] => stack[stack.length - 1]?.items ?? root;
  for (let i = 0; i < physical.length; ) {
    let raw = physical[i]!;
    let line = bare(raw);
    i++;
    // vCard 2.1 quoted-printable goes on with "=" at the end of the line instead of a leading space.
    while (i < physical.length && /=$/.test(line) && isQp(line)) {
      raw += physical[i]!;
      line = line.slice(0, -1) + bare(physical[i]!);
      i++;
    }
    while (i < physical.length && /^[ \t]/.test(physical[i]!)) {
      raw += physical[i]!;
      // A blank-looking line ends a vCard 2.1 base64 value; it adds nothing to the value.
      line += bare(physical[i]!).slice(1);
      i++;
    }
    const begin = /^(?:[\w-]+\.)?BEGIN:(.*)$/i.exec(line.trim());
    const end = /^(?:[\w-]+\.)?END:(.*)$/i.exec(line.trim());
    if (begin) {
      const comp: Comp = { kind: "comp", name: begin[1]!.trim().toUpperCase(), begin: raw, end: "", items: [] };
      here().push(comp);
      stack.push(comp);
    } else if (end && stack.length && stack[stack.length - 1]!.name === end[1]!.trim().toUpperCase()) {
      stack.pop()!.end = raw;
    } else {
      here().push(parseLine(raw, line));
    }
  }
  return { items: root, eol: /\r\n|\n|\r/.exec(text)?.[0] ?? "\r\n" };
}

export function serializeItems(items: readonly Item[]): string {
  return items.map((i) => (i.kind === "line" ? i.raw : i.begin + serializeItems(i.items) + i.end)).join("");
}

export const serializeDoc = (d: Doc): string => serializeItems(d.items);

const utf8 = new TextEncoder();

/** Folds at 75 octets without splitting a character. */
export function fold(line: string, eol: string): string {
  if (utf8.encode(line).length <= 75) return line + eol;
  let out = "";
  let size = 0;
  for (const ch of line) {
    const n = utf8.encode(ch).length;
    if (size + n > 75) {
      out += eol + " ";
      size = 1;
    }
    out += ch;
    size += n;
  }
  return out + eol;
}

/** Quoted-printable is folded its own way. */
function foldQp(line: string, eol: string): string {
  let out = "";
  let size = 0;
  for (const tok of line.match(/=[0-9A-F]{2}|[^]/g) ?? []) {
    if (size + tok.length > 72) {
      out += "=" + eol;
      size = 0;
    }
    out += tok;
    size += tok.length;
  }
  return out + eol;
}

/** Rewrites a line from its parts. */
export function render(line: Line, eol: string): void {
  const head = (line.group ? `${line.group}.` : "") + line.name + line.params.map((p) => `;${p.name ? `${p.name}=` : ""}${p.value}`).join("");
  const full = `${head}:${line.value}`;
  line.raw = isQp(full) ? foldQp(full, eol) : fold(full, eol);
}

export function makeLine(name: string, params: Param[], value: string, eol: string, group = ""): Line {
  const line: Line = { kind: "line", raw: "", group, name, params, value };
  render(line, eol);
  return line;
}

export function makeComp(name: string, eol: string, items: Item[] = []): Comp {
  return { kind: "comp", name, begin: `BEGIN:${name}${eol}`, end: `END:${name}${eol}`, items };
}

export const lines = (c: Comp, name?: string): Line[] => c.items.filter((i): i is Line => i.kind === "line" && (!name || i.name === name));
export const comps = (c: { items: Item[] }, name?: string): Comp[] => c.items.filter((i): i is Comp => i.kind === "comp" && (!name || i.name === name));
export const first = (c: Comp, name: string): Line | undefined => lines(c, name)[0];

export function remove(c: { items: Item[] }, item: Item): void {
  const i = c.items.indexOf(item);
  if (i >= 0) c.items.splice(i, 1);
}

/** Adds an item, making sure what comes before it ends its line (a file may not end with one). */
export function append(c: { items: Item[] }, item: Item, eol: string): void {
  const last = c.items[c.items.length - 1];
  if (last?.kind === "line" && !/[\r\n]$/.test(last.raw)) last.raw += eol;
  if (last?.kind === "comp") {
    if (!last.end) last.end = `END:${last.name}${eol}`;
    else if (!/[\r\n]$/.test(last.end)) last.end += eol;
  }
  c.items.push(item);
}

/** Adds a property after the others, before nested components. */
export function addLine(c: Comp, line: Line, eol: string): void {
  let at = c.items.length;
  while (at > 0 && c.items[at - 1]!.kind === "comp") at--;
  // A blank line at the end belongs to the base64 value before it and must stay there.
  const before = c.items[at - 1];
  if (before?.kind === "line" && !/[\r\n]$/.test(before.raw)) before.raw += eol;
  c.items.splice(at, 0, line);
}

/** Copies an item so it can be changed without touching the original. */
export function clone<T extends Item>(i: T): T {
  return structuredClone(i);
}

export function param(line: Line, name: string): string | undefined {
  const p = line.params.find((x) => x.name === name);
  return p?.value.replace(/^"(.*)"$/, "$1");
}

export function setParam(line: Line, name: string, value: string | null): void {
  const i = line.params.findIndex((p) => p.name === name);
  if (value === null) {
    if (i >= 0) line.params.splice(i, 1);
    return;
  }
  const v = /[:;,]/.test(value) ? `"${value.replace(/"/g, "'")}"` : value;
  if (i >= 0) line.params[i]!.value = v;
  else line.params.push({ name, value: v });
}

export const escapeText = (s: string): string => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n|\n|\r/g, "\\n");
export const unescapeText = (s: string): string => s.replace(/\\([\\;,:nN])/g, (_, c: string) => (c === "n" || c === "N" ? "\n" : c));

/** Splits a structured value at unescaped `sep`, still escaped. */
export function splitEscaped(s: string, sep: string): string[] {
  const out = [""];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && i + 1 < s.length) out[out.length - 1] += s[i]! + s[++i]!;
    else if (s[i] === sep) out.push("");
    else out[out.length - 1] += s[i]!;
  }
  return out;
}
