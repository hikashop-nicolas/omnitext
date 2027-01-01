// Browser bookmark exports (the "Netscape bookmark file" every browser writes and imports), as a
// tree whose nodes keep their own piece of the file. An edit rewrites only what it touches: dates,
// icons, descriptions and attributes of other browsers stay as they were, character for character.

interface Base {
  /** Stable across edits; the root is 0. */
  id: number;
  /** What comes before the node: its line break and indent, and anything unknown between two nodes. */
  lead: string;
}
export interface Link extends Base {
  kind: "link";
  /** `<DT><A HREF="...">`, the name as written, and `</A>` with a description after it. */
  open: string;
  inner: string;
  close: string;
}
export interface Folder extends Base {
  kind: "folder";
  open: string;
  inner: string;
  close: string;
  /** From the name to the start of the list, `<DL><p>` included. */
  mid: string;
  children: readonly Node[];
  /** From the last child to the end of the list, `</DL><p>` included. */
  end: string;
}
export interface Separator extends Base {
  kind: "separator";
  raw: string;
}
export type Node = Link | Folder | Separator;

/** The sniff for a bookmark file: the doctype every browser writes first. */
export const isBookmarkFile = (head: string): boolean => /^\s*<!DOCTYPE\s+NETSCAPE-Bookmark-file/i.test(head);

const UNIT = "    ";
let nextId = 1;

interface Tag {
  name: string;
  closing: boolean;
  start: number;
  end: number;
}

/** The next tag at or after `from`; comments and declarations are passed over. */
function nextTag(s: string, from: number): Tag | null {
  for (let i = s.indexOf("<", from); i >= 0; i = s.indexOf("<", i)) {
    if (s.startsWith("<!--", i)) {
      const e = s.indexOf("-->", i + 4);
      if (e < 0) return null;
      i = e + 3;
      continue;
    }
    let p = i + 1;
    const closing = s[p] === "/";
    if (closing) p++;
    const from2 = p;
    while (p < s.length && /[A-Za-z0-9]/.test(s[p]!)) p++;
    if (p === from2) {
      i++;
      continue;
    }
    const name = s.slice(from2, p).toUpperCase();
    // to the closing bracket, past quoted values (an icon is a long one)
    for (;;) {
      const c = s[p];
      if (c === undefined) return null;
      if (c === ">") break;
      if ((c === '"' || c === "'") && s[p - 1] === "=") {
        const q = s.indexOf(c, p + 1);
        if (q < 0) return null;
        p = q;
      }
      p++;
    }
    return { name, closing, start: i, end: p + 1 };
  }
  return null;
}

/** Past the `<p>` browsers write after a list's tags. */
function pastP(s: string, at: number): number {
  const re = /[ \t]*<p>/iy;
  re.lastIndex = at;
  return re.test(s) ? re.lastIndex : at;
}

export function parseBookmarks(s: string): Folder {
  let pos = 0;
  /** The name and closing tag of a link or folder whose open tag ended at `at`. */
  const named = (at: number, tag: string): { inner: string; close: string; end: number } => {
    for (let t = nextTag(s, at); t; t = nextTag(s, t.end)) {
      if (t.name === tag && t.closing) return { inner: s.slice(at, t.start), close: s.slice(t.start, t.end), end: t.end };
      if (/^(DT|DL|DD|HR|H3|A)$/.test(t.name)) return { inner: s.slice(at, t.start).trimEnd(), close: "", end: at + s.slice(at, t.start).trimEnd().length };
    }
    return { inner: s.slice(at), close: "", end: s.length };
  };
  /** A description after a name: up to the next entry or the end of the list. */
  const described = (at: number): number => {
    const dd = nextTag(s, at);
    if (!dd || dd.name !== "DD" || dd.closing || s.slice(at, dd.start).trim()) return at;
    for (let t = nextTag(s, dd.end); ; t = nextTag(s, t.end)) {
      if (t && !/^(DT|DL|HR|H3|A|BODY|HTML)$/.test(t.name)) continue;
      const stop = t ? t.start : s.length;
      return dd.end + s.slice(dd.end, stop).trimEnd().length;
    }
  };
  /** The entries from `pos` to the end of this list; leaves `pos` after the last one. */
  const list = (): { children: Node[]; stop: Tag | null } => {
    const children: Node[] = [];
    let dt: number | null = null;
    let inner = 0; // lists without a folder name of their own
    let from = pos;
    for (;;) {
      const t = nextTag(s, from);
      if (!t) return { children, stop: null };
      from = t.end;
      if (t.name === "DT") {
        dt = t.closing ? null : t.start;
      } else if (t.name === "DL" && !t.closing) {
        inner++;
      } else if (t.name === "DL") {
        if (!inner) return { children, stop: t };
        inner--;
      } else if (t.closing) {
        continue;
      } else if (t.name === "HR") {
        const start = dt ?? t.start;
        children.push({ kind: "separator", id: nextId++, lead: s.slice(pos, start), raw: s.slice(start, t.end) });
        pos = t.end;
        dt = null;
      } else if (t.name === "A" || t.name === "H3") {
        const start = dt ?? t.start;
        dt = null;
        const lead = s.slice(pos, start);
        const open = s.slice(start, t.end);
        const n = named(t.end, t.name);
        const after = described(n.end);
        const id = nextId++;
        if (t.name === "A") {
          children.push({ kind: "link", id, lead, open, inner: n.inner, close: n.close + s.slice(n.end, after) });
          pos = from = after;
          continue;
        }
        const dl = nextTag(s, after);
        if (!dl || dl.name !== "DL" || dl.closing) {
          children.push({ kind: "folder", id, lead, open, inner: n.inner, close: n.close + s.slice(n.end, after), mid: "", children: [], end: "" });
          pos = from = after;
          continue;
        }
        pos = pastP(s, dl.end);
        const mid = s.slice(n.end, pos);
        const sub = list();
        const end = sub.stop ? pastP(s, sub.stop.end) : pos;
        children.push({ kind: "folder", id, lead, open, inner: n.inner, close: n.close, mid, children: sub.children, end: s.slice(pos, end) });
        pos = from = end;
      }
    }
  };
  // The file's own list starts at the first <DL>; Safari writes its entries without one.
  for (let t = nextTag(s, 0); t; t = nextTag(s, t.end)) {
    if (t.name === "DL" && !t.closing) pos = pastP(s, t.end);
    else if (!/^(DT|H3|A|HR)$/.test(t.name)) {
      pos = t.end;
      continue;
    }
    break;
  }
  const mid = s.slice(0, pos);
  const children = list().children;
  return { kind: "folder", id: 0, lead: "", open: "", inner: "", close: "", mid, children, end: s.slice(pos) };
}

export function writeBookmarks(n: Node): string {
  const out: string[] = [];
  const put = (x: Node): void => {
    if (x.kind === "separator") return void out.push(x.lead, x.raw);
    out.push(x.lead, x.open, x.inner, x.close);
    if (x.kind === "link") return;
    out.push(x.mid);
    x.children.forEach(put);
    out.push(x.end);
  };
  put(n);
  return out.join("");
}

// --- names and attributes ---

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,30});/gi, (all, e: string) => {
    if (e[0] === "#") {
      const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
    }
    const known = NAMED[e.toLowerCase()];
    if (known) return known;
    if (typeof document === "undefined") return all;
    const box = document.createElement("textarea");
    box.innerHTML = all;
    return box.value;
  });
}

const encodeText = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** As browsers write addresses: a plain & stays, unless it would read as a character code. */
const encodeUrl = (s: string): string =>
  s.replace(/&(?=#?\w+;)/g, "&amp;").replace(/"/g, "%22").replace(/</g, "%3C").replace(/>/g, "%3E");

const ATTR = (name: string): RegExp => new RegExp(`(\\s${name}\\s*=\\s*)("[^"]*"|'[^']*'|[^\\s>]+)`, "i");

/** An attribute of an entry's tag, decoded; null without it. */
export function attr(n: Link | Folder, name: string): string | null {
  const m = ATTR(name).exec(n.open);
  return m ? decode(m[2]!.replace(/^(["'])([^]*)\1$/, "$2")) : null;
}

export const titleOf = (n: Link | Folder): string => decode(n.inner.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
export const hrefOf = (n: Link): string => (attr(n, "HREF") ?? "").trim();

// --- finding ---

/** The folders from the root to the node with this id, that node last; null when it is gone. */
export function pathTo(root: Folder, id: number): Node[] | null {
  if (root.id === id) return [root];
  for (const c of root.children) {
    if (c.id === id) return [root, c];
    if (c.kind !== "folder") continue;
    const p = pathTo(c, id);
    if (p) return [root, ...p];
  }
  return null;
}

// --- editing: each call returns a new tree that shares everything it did not change ---

const mapNode = (root: Folder, id: number, f: (n: Node) => Node): Folder => {
  const go = (n: Node): Node => {
    if (n.id === id) return f(n);
    if (n.kind !== "folder") return n;
    let changed = false;
    const children = n.children.map((c) => {
      const x = go(c);
      if (x !== c) changed = true;
      return x;
    });
    return changed ? { ...n, children } : n;
  };
  return go(root) as Folder;
};

export function editBookmark(root: Folder, id: number, to: { title?: string; href?: string }): Folder {
  return mapNode(root, id, (n) => {
    if (n.kind === "separator") return n;
    let { open, inner } = n;
    if (to.title !== undefined && to.title !== titleOf(n)) inner = encodeText(to.title);
    if (to.href !== undefined && n.kind === "link" && to.href !== hrefOf(n)) {
      const value = `"${encodeUrl(to.href)}"`;
      open = ATTR("HREF").test(open) ? open.replace(ATTR("HREF"), (_, k: string) => k + value) : open.replace(/<A\b/i, (a) => `${a} HREF=${value}`);
    }
    return open === n.open && inner === n.inner ? n : { ...n, open, inner };
  });
}

/** What follows the last line break: the indent of what comes next. */
const indentOf = (lead: string): string | null => /\r?\n([ \t]*)$/.exec(lead)?.[1] ?? null;
const newlineOf = (root: Folder): string => (/\r?\n/.exec(root.mid)?.[0] ?? "\n");

/** The whitespace a new child of this folder starts with, as its siblings have it. */
function childLead(root: Folder, folder: Folder): string {
  const like = folder.children[0];
  if (like) return /\r?\n[ \t]*$|[ \t]*$/.exec(like.lead)![0];
  return newlineOf(root) + (folder.id === 0 ? UNIT : (indentOf(folder.lead) ?? "") + UNIT);
}

/** The node with its lines indented for a new place. */
function placed(n: Node, lead: string): Node {
  if (n.kind !== "folder") return { ...n, lead };
  const indent = indentOf(lead);
  if (indent === null) return { ...n, lead };
  const nl = /\r?\n/.exec(lead)![0];
  const tags = (s: string): string => s.replace(/\r?\n[ \t]*(?=<\/?DL)/i, nl + indent);
  const old = indentOf(n.lead);
  if (old === indent) return { ...n, lead };
  return { ...n, lead, mid: tags(n.mid), end: tags(n.end), children: n.children.map((c) => (indentOf(c.lead) === null ? c : placed(c, c.lead.replace(/\r?\n[ \t]*$/, nl + indent + UNIT)))) };
}

function insert(root: Folder, parent: number, index: number, node: Node): Folder {
  return mapNode(root, parent, (n) => {
    const f = n as Folder;
    const at = Math.max(0, Math.min(index, f.children.length));
    const nl = newlineOf(root) + (indentOf(f.lead) ?? "");
    const lists = f.mid ? {} : { mid: `${nl}<DL><p>`, end: `${nl}</DL><p>` };
    return { ...f, ...lists, children: [...f.children.slice(0, at), placed(node, childLead(root, f)), ...f.children.slice(at)] };
  });
}

export function removeBookmark(root: Folder, id: number): Folder {
  const parent = pathTo(root, id)?.at(-2) as Folder | undefined;
  if (!parent) return root;
  const at = parent.children.findIndex((c) => c.id === id);
  // Something unknown before the node (a comment) belongs to the file, not to it.
  const lead = parent.children[at]!.lead;
  const junk = lead.trim() ? lead.trimEnd() : "";
  return mapNode(root, parent.id, (n) => {
    const f = n as Folder;
    const children = f.children.filter((_, i) => i !== at);
    if (!junk) return { ...f, children };
    const next = children[at];
    if (!next) return { ...f, children, end: junk + f.end };
    children[at] = { ...next, lead: junk + next.lead };
    return { ...f, children };
  });
}

/** Moves a node to `index` in a folder, counted with the node still in its old place. */
export function moveBookmark(root: Folder, id: number, parent: number, index: number): Folder {
  const path = pathTo(root, id);
  const to = pathTo(root, parent);
  if (!path || path.length < 2 || to?.at(-1)?.kind !== "folder" || to.some((n) => n.id === id)) return root;
  const from = path.at(-2) as Folder;
  const at = from.children.findIndex((c) => c.id === id);
  if (from.id === parent && (index === at || index === at + 1)) return root;
  const node = path.at(-1)!;
  return insert(removeBookmark(root, id), parent, from.id === parent && at < index ? index - 1 : index, node);
}

export function addBookmark(root: Folder, parent: number, index: number, what: { title: string; href?: string }, now = Date.now()): { root: Folder; id: number } {
  const id = nextId++;
  const date = `ADD_DATE="${Math.floor(now / 1000)}"`;
  const inner = encodeText(what.title);
  if (what.href !== undefined) {
    return { id, root: insert(root, parent, index, { kind: "link", id, lead: "", open: `<DT><A HREF="${encodeUrl(what.href)}" ${date}>`, inner, close: "</A>" }) };
  }
  const nl = newlineOf(root);
  // Written for no indent; insert() sets the folder's own.
  return { id, root: insert(root, parent, index, { kind: "folder", id, lead: "", open: `<DT><H3 ${date}>`, inner, close: "</H3>", mid: `${nl}<DL><p>`, children: [], end: `${nl}</DL><p>` }) };
}
