import { addLine, type Comp, escapeText, first, type Line, lines, makeLine, param, remove, render, setParam, splitEscaped, unescapeText } from "./lines";

// Reading and changing one contact. Everything the form does not show stays in the file untouched.

const version = (c: Comp): string => first(c, "VERSION")?.value.trim() ?? "3.0";
const is21 = (c: Comp): boolean => version(c).startsWith("2");

const qpParam = (p: { name: string; value: string }): boolean => /^QUOTED-PRINTABLE$/i.test(p.value) && (p.name === "" || p.name === "ENCODING");

function decodeQp(value: string, charset: string): string {
  const bytes: number[] = [];
  for (const tok of value.match(/=[0-9A-Fa-f]{2}|[^]/gu) ?? []) {
    if (/^=[0-9A-Fa-f]{2}$/.test(tok)) bytes.push(parseInt(tok.slice(1), 16));
    else bytes.push(...new TextEncoder().encode(tok));
  }
  try {
    return new TextDecoder(charset).decode(Uint8Array.from(bytes));
  } catch {
    return new TextDecoder().decode(Uint8Array.from(bytes));
  }
}

const encodeQp = (s: string): string =>
  Array.from(new TextEncoder().encode(s), (b) => (b >= 33 && b <= 126 && b !== 61 ? String.fromCharCode(b) : b === 32 ? " " : `=${b.toString(16).toUpperCase().padStart(2, "0")}`))
    .join("")
    .replace(/ $/, "=20");

const plain = (l: Line): string => (l.params.some(qpParam) ? decodeQp(l.value, param(l, "CHARSET") ?? "utf-8") : l.value);

/** vCard 2.1 escapes only backslash and semicolon; newlines are quoted-printable. */
const esc = (c: Comp, s: string): string => (is21(c) ? s.replace(/\r\n|\r/g, "\n").replace(/\\/g, "\\\\").replace(/;/g, "\\;") : escapeText(s));

function write(c: Comp, l: Line, escaped: string, eol: string): void {
  const v21 = is21(c);
  l.params = l.params.filter((p) => !qpParam(p) && !(p.name === "CHARSET" && v21));
  if (v21 && /[^\x20-\x7e]/.test(escaped)) {
    l.params.push({ name: "CHARSET", value: "UTF-8" }, { name: "ENCODING", value: "QUOTED-PRINTABLE" });
    l.value = encodeQp(escaped.replace(/\n/g, "\r\n"));
  } else l.value = escaped;
  render(l, eol);
}

const unNl = (s: string): string => s.replace(/\r\n/g, "\n");

export function text(c: Comp, name: string): string {
  const l = first(c, name);
  return l ? unNl(unescapeText(plain(l))) : "";
}

export const lineText = (l: Line): string => unNl(unescapeText(plain(l)));

/** A URL is not escaped text: it is kept as it is. */
const RAW_VALUES = new Set(["URL", "TEL", "BDAY"]);

export function setLineText(c: Comp, l: Line, s: string, eol: string): void {
  // vCard 4 may write a phone as a tel: URI; a typed number is text.
  if (l.name === "TEL" && /^tel:/i.test(l.value) && !/^tel:/i.test(s)) setParam(l, "VALUE", null);
  write(c, l, RAW_VALUES.has(l.name) ? s.trim() : esc(c, s), eol);
}

export function setText(c: Comp, name: string, s: string, eol: string): void {
  const l = first(c, name);
  if (s === "") {
    if (l) removeLine(c, l);
  } else if (l) setLineText(c, l, s, eol);
  else addLine(c, textLine(c, name, s, eol), eol);
}

function textLine(c: Comp, name: string, s: string, eol: string): Line {
  const l = makeLine(name, [], "", eol);
  setLineText(c, l, s, eol);
  return l;
}

/** Removes a property, with the label Apple keeps on a line of its own in the same group. */
export function removeLine(c: Comp, l: Line): void {
  remove(c, l);
  if (l.group && !lines(c).some((x) => x.group === l.group && !x.name.startsWith("X-AB"))) {
    for (const x of lines(c)) if (x.group === l.group) remove(c, x);
  }
}

export function parts(l: Line | undefined, count: number): string[] {
  const vals = l ? splitEscaped(plain(l), ";").map((s) => unNl(unescapeText(s))) : [];
  while (vals.length < count) vals.push("");
  return vals;
}

/** Changes one part of N, ADR or ORG; the other parts keep their exact characters. */
export function setPart(c: Comp, l: Line, index: number, count: number, s: string, eol: string): void {
  const raw = splitEscaped(plain(l), ";");
  while (raw.length < count) raw.push("");
  raw[index] = esc(c, s);
  if (l.name === "ORG") while (raw.length > 1 && raw[raw.length - 1] === "") raw.pop();
  write(c, l, raw.join(";"), eol);
}

export function ensure(c: Comp, name: string, value: string, eol: string): Line {
  let l = first(c, name);
  if (!l) {
    l = makeLine(name, [], value, eol);
    addLine(c, l, eol);
  }
  return l;
}

export const N_PARTS = ["family", "given", "middle", "prefix", "suffix"] as const;

export function composeName(n: readonly string[]): string {
  return [n[3], n[1], n[2], n[0], n[4]].filter(Boolean).join(" ");
}

/** Changes a part of the name; a display name that was made from the parts follows. */
export function setName(c: Comp, index: number, s: string, eol: string): void {
  const old = parts(first(c, "N"), 5);
  const shown = text(c, "FN");
  const follows = shown === "" || shown === composeName(old) || shown === [old[1], old[0]].filter(Boolean).join(" ") || shown === [old[0], old[1]].filter(Boolean).join(" ");
  const familyFirst = !!old[0] && !!old[1] && shown === `${old[0]} ${old[1]}`;
  setPart(c, ensure(c, "N", ";;;;", eol), index, 5, s, eol);
  if (!follows) return;
  const n = parts(first(c, "N"), 5);
  // FN is required, so it is kept even when empty.
  const fn = familyFirst && !n[2] && !n[3] && !n[4] ? [n[0], n[1]].filter(Boolean).join(" ") : composeName(n);
  setLineText(c, ensure(c, "FN", "", eol), fn, eol);
}

export function displayName(c: Comp): string {
  return text(c, "FN") || composeName(parts(first(c, "N"), 5)) || parts(first(c, "ORG"), 1)[0] || text(c, "EMAIL") || text(c, "TEL");
}

export const KINDS = ["HOME", "WORK", "CELL"] as const;

/** The TYPE tokens of a line, upper case, in every vCard spelling. */
export function types(l: Line): string[] {
  return l.params.flatMap((p) => (p.name === "TYPE" ? p.value.replace(/"/g, "").split(",") : p.name === "" ? [p.value] : [])).map((s) => s.trim().toUpperCase());
}

export const kindOf = (l: Line): string => KINDS.find((k) => types(l).includes(k) || (k === "CELL" && types(l).includes("MOBILE"))) ?? "";

/** Sets home, work or cell; other tokens such as PREF or FAX stay. */
export function setKind(c: Comp, l: Line, kind: string, eol: string): void {
  const drop = new Set<string>([...KINDS, "MOBILE"]);
  const kept: Line["params"] = [];
  for (const p of l.params) {
    if (p.name === "TYPE") {
      const left = p.value.replace(/"/g, "").split(",").filter((s) => s.trim() && !drop.has(s.trim().toUpperCase()));
      if (left.length) kept.push({ name: "TYPE", value: left.length > 1 && p.value.includes('"') ? `"${left.join(",")}"` : left.join(",") });
    } else if (p.name !== "" || !drop.has(p.value.trim().toUpperCase())) kept.push(p);
  }
  if (kind) kept.unshift(is21(c) ? { name: "", value: kind } : { name: "TYPE", value: version(c).startsWith("4") ? kind.toLowerCase() : kind });
  l.params = kept;
  render(l, eol);
}

/** Apple's own label for a line, "_$!<HomePage>!$_" unwrapped. */
export function label(c: Comp, l: Line): string {
  if (!l.group) return "";
  const x = lines(c, "X-ABLABEL").find((y) => y.group === l.group);
  return x ? lineText(x).replace(/^_\$!<(.*)>!\$_$/, "$1") : "";
}

export function addContactLine(c: Comp, name: string, eol: string): Line {
  const l = makeLine(name, [], name === "ADR" ? ";;;;;;" : "", eol);
  if (name === "ADR" || name === "TEL" || name === "EMAIL") setKind(c, l, name === "TEL" ? "CELL" : "HOME", eol);
  addLine(c, l, eol);
  return l;
}

/** The birthday as YYYY-MM-DD, or null when it is written in a way the date field cannot hold. */
export function birthday(c: Comp): string | null {
  const v = first(c, "BDAY")?.value.trim() ?? "";
  if (!v) return "";
  const m = /^(\d{4})-?(\d{2})-?(\d{2})(?:T.*)?$/.exec(v);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

export function setBirthday(c: Comp, iso: string, eol: string): void {
  const l = first(c, "BDAY");
  if (!iso) {
    if (l) removeLine(c, l);
    return;
  }
  const compact = iso.replace(/-/g, "");
  const line = l ?? ensure(c, "BDAY", "", eol);
  // Apple marks a birthday without a year with X-APPLE-OMIT-YEAR: the new one has a year.
  setParam(line, "X-APPLE-OMIT-YEAR", null);
  setParam(line, "VALUE", null);
  line.value = version(c).startsWith("4") || (l && /^\d{8}/.test(l.value)) ? compact : iso;
  render(line, eol);
}

/** The photo as a data: URL, or null. Web links are not fetched. */
export function photo(c: Comp): string | null {
  const l = first(c, "PHOTO");
  if (!l) return null;
  if (/^data:image\/(?:jpeg|jpg|png|gif|webp)[;,]/i.test(l.value)) return l.value;
  const base64 = l.params.some((p) => /^(b|base64)$/i.test(p.value) && (p.name === "" || p.name === "ENCODING"));
  const body = l.value.replace(/\s/g, "");
  if (!base64 || !/^[A-Za-z0-9+/=]+$/.test(body)) return null;
  const mime = body.startsWith("iVBOR") ? "png" : body.startsWith("R0lG") ? "gif" : body.startsWith("UklG") ? "webp" : "jpeg";
  return `data:image/${mime};base64,${body}`;
}

/** `jpeg` is base64 JPEG data, null removes the photo. */
export function setPhoto(c: Comp, jpeg: string | null, eol: string): void {
  for (const l of lines(c, "PHOTO")) removeLine(c, l);
  if (jpeg === null) return;
  const v = version(c);
  const l = v.startsWith("4")
    ? makeLine("PHOTO", [], `data:image/jpeg;base64,${jpeg}`, eol)
    : makeLine("PHOTO", [{ name: "ENCODING", value: v.startsWith("2") ? "BASE64" : "b" }, { name: "TYPE", value: "JPEG" }], jpeg, eol);
  // vCard 2.1 ends a base64 value with an empty line.
  if (v.startsWith("2")) l.raw += eol;
  addLine(c, l, eol);
}

/** Notes when the card was changed, if it says so at all. */
export function touch(c: Comp, eol: string, now = new Date()): void {
  const l = first(c, "REV");
  if (!l) return;
  const iso = now.toISOString().replace(/\.\d+Z$/, "Z");
  l.value = l.value.includes("-") ? iso : iso.replace(/[-:]/g, "");
  render(l, eol);
}

export function newContact(doc: { eol: string }, like: Comp | undefined): Comp {
  const eol = doc.eol;
  const c: Comp = { kind: "comp", name: "VCARD", begin: `BEGIN:VCARD${eol}`, end: `END:VCARD${eol}`, items: [] };
  for (const [n, v] of [["VERSION", like ? version(like) : "3.0"], ["N", ";;;;"], ["FN", ""]] as const) c.items.push(makeLine(n, [], v, eol));
  return c;
}
