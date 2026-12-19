import { isAlias, isMap, isScalar, isSeq, parseDocument, stringify, type Document, type Pair, type Scalar } from "yaml";
import { dump, load } from "js-yaml";

// Tree edits written back into the parsed file, so comments, quoting and layout of the
// untouched parts survive. js-yaml reads the tree (as before); yaml only writes it.

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (isRecord(a) && isRecord(b)) {
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k, i) => k === kb[i] && same(a[k], b[k]));
  }
  return Number.isNaN(a) && Number.isNaN(b);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof Date);
}

const keyOf = (pair: Pair): string => String(isScalar(pair.key) ? pair.key.value : pair.key);

/** Text splices for plain value changes; `whole` once anything else changed. */
interface Edits { splices: { from: number; to: number; text: string }[]; whole: boolean }

/** A scalar's new source text in the style it had, or null when it needs more than one line. */
function scalarText(node: Scalar, value: unknown): string | null {
  if (typeof value === "string" && node.type === "QUOTE_DOUBLE") return JSON.stringify(value);
  if (typeof value === "string" && node.type === "QUOTE_SINGLE" && !value.includes("\n")) return `'${value.replace(/'/g, "''")}'`;
  if (node.type === "BLOCK_LITERAL" || node.type === "BLOCK_FOLDED") return null;
  const text = stringify(value).replace(/\n$/, "");
  return text.includes("\n") ? null : text;
}

function setScalar(node: Scalar, value: unknown, edits: Edits): void {
  const text = scalarText(node, value);
  if (text !== null && node.range) edits.splices.push({ from: node.range[0], to: node.range[1], text });
  else edits.whole = true;
  if (typeof value !== typeof node.value) node.type = undefined; // let yaml pick the quoting
  node.value = value;
}

/** Brings one node to `value`; `old` is what js-yaml read there, to leave unchanged parts alone. */
function merge(doc: Document, node: unknown, value: unknown, old: unknown, edits: Edits): unknown {
  if (same(value, old) && node !== undefined) return node; // aliases, tags and dates included
  const fresh = () => { edits.whole = true; return doc.createNode(value); };
  if (isAlias(node)) return fresh();
  if (isMap(node) && isRecord(value) && isRecord(old)) {
    const pairs = node.items as Pair[];
    const byKey = new Map(pairs.map((p) => [keyOf(p), p]));
    const keys = Object.keys(value);
    // A key that is new where an old key went away is taken as a rename: its comments stay.
    const gone = pairs.filter((p) => !(keyOf(p) in value));
    if (keys.length !== pairs.length) edits.whole = true;
    node.items = keys.map((k, i) => {
      let pair = byKey.get(k);
      if (!pair) {
        const renamed = gone.find((p) => pairs.indexOf(p) === i);
        if (renamed) {
          const was = keyOf(renamed);
          if (isScalar(renamed.key)) setScalar(renamed.key, k, edits);
          else { renamed.key = doc.createNode(k); edits.whole = true; }
          renamed.value = merge(doc, renamed.value, value[k], old[was], edits);
          return renamed;
        }
        edits.whole = true;
        return doc.createPair(k, value[k]) as Pair;
      }
      if (pairs.indexOf(pair) !== i) edits.whole = true;
      pair.value = merge(doc, pair.value, value[k], old[k], edits);
      return pair;
    });
    return node;
  }
  if (isSeq(node) && Array.isArray(value) && Array.isArray(old)) {
    if (value.length !== node.items.length) edits.whole = true;
    node.items = value.map((v, i) => (i < node.items.length ? merge(doc, node.items[i], v, old[i], edits) : doc.createNode(v))) as never;
    return node;
  }
  if (isScalar(node) && !isRecord(value) && !Array.isArray(value)) {
    setScalar(node, value, edits);
    return node;
  }
  return fresh();
}

/** A tree writer for one YAML text: the edited value goes back into that text's own document. */
export function stringifyKeepingComments(text: string): (v: unknown) => string {
  return (value) => {
    const old = load(text) ?? null;
    if (same(value, old)) return text;
    const doc = parseDocument(text);
    const edits: Edits = { splices: [], whole: false };
    doc.contents = merge(doc, doc.contents ?? undefined, value, old, edits) as never;
    // Each way of writing is checked by reading it back; the last resort rewrites the file.
    const rendered = doc.toString();
    let out = text;
    for (const e of edits.splices.sort((a, b) => b.from - a.from)) out = out.slice(0, e.from) + e.text + out.slice(e.to);
    for (const candidate of edits.whole ? [rendered] : [out, rendered]) {
      try {
        if (same(load(candidate), value)) return candidate;
      } catch {
        // not valid YAML: try the next way
      }
    }
    return dump(value);
  };
}
