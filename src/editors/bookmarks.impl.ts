import { openExternal } from "../core/external";
import type { EditorInstance, EditorModule, EditorMountContext, ViewPosition } from "../core/types";
import {
  addBookmark, attr, editBookmark, hrefOf, moveBookmark, parseBookmarks, pathTo, removeBookmark, titleOf, writeBookmarks,
  type Folder, type Link, type Node,
} from "../formats/bookmarks-doc";
import { t } from "../i18n";
import { formDialog } from "./ui/dialogs";
import { el, injectStyle } from "./ui/dom";
import { popupMenu, type MenuEntry } from "./ui/menu";

// A browser's exported bookmarks as the browser shows them: one folder at a time, with its
// entries to open, rename, move (dragged, from the menu or with the keyboard) and delete.

const svg = (body: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
// Lucide icons, as on the app's toolbar.
const ICONS = {
  folder: svg('<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>'),
  link: svg('<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>'),
  grip: svg('<circle cx="9" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="18" r="1"/>'),
  more: svg('<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>'),
  newLink: svg('<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/><path d="M12 7v6"/><path d="M9 10h6"/>'),
  newFolder: svg('<path d="M12 10v6"/><path d="M9 13h6"/><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>'),
  undo: svg('<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/>'),
  redo: svg('<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 15-6.7L21 13"/>'),
};

const canOpen = (href: string): boolean => /^(https?:|mailto:)/i.test(href);
/** The address under a name, as browsers shorten it. */
const shortUrl = (href: string): string => {
  let s = /^(data|javascript):/i.test(href) ? href.slice(0, 80) : href.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
  try {
    s = decodeURI(s);
  } catch {
    // shown as written
  }
  return s;
};
/** The site's icon kept in the file. Never one from the web: opening a file fetches nothing. */
const iconOf = (n: Link): string | null => {
  const icon = attr(n, "ICON");
  return icon && /^data:image\/(png|jpe?g|gif|webp|x-icon|vnd\.microsoft\.icon|svg\+xml|bmp)[;,]/i.test(icon) ? icon : null;
};
const nameOf = (n: Node): string => (n.kind === "separator" ? t("viewers.richMarkdown.divider") : titleOf(n) || (n.kind === "link" ? shortUrl(hrefOf(n)) : t("pim.untitled")));

function styles(): void {
  injectStyle("omnitext-bookmarks-style", `
    .ot-bm { height:100%; display:flex; flex-direction:column; position:relative; background:var(--canvas); color:var(--text); font:14px/1.4 system-ui, sans-serif; }
    .ot-bm-bar { display:flex; align-items:center; gap:4px; padding:8px 10px; border-bottom:1px solid var(--border); background:var(--chrome); }
    .ot-bm-bar input { flex:1; min-width:0; box-sizing:border-box; min-height:36px; padding:6px 10px; border:1px solid var(--border); border-radius:8px;
      background:var(--canvas); color:var(--text); font:inherit; }
    .ot-bm-ic { flex:none; display:grid; place-items:center; width:36px; height:36px; padding:0; border:0; border-radius:8px; background:none; color:var(--text); cursor:pointer; }
    .ot-bm-ic:hover { background:var(--surface-hover); }
    .ot-bm-ic:disabled { opacity:.35; cursor:default; }
    .ot-bm-ic svg { width:18px; height:18px; }
    .ot-bm-path { display:flex; flex-wrap:wrap; align-items:center; gap:2px; padding:6px 10px; color:var(--muted); }
    .ot-bm-path[hidden] { display:none; }
    .ot-bm-path button { border:0; border-radius:6px; padding:4px 7px; background:none; color:var(--muted); font:inherit; cursor:pointer; max-width:14em; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .ot-bm-path button:hover { background:var(--surface-hover); color:var(--text); }
    .ot-bm-path button[aria-current] { color:var(--text); font-weight:600; }
    .ot-bm-list { flex:1; min-height:0; overflow:auto; padding:4px 6px 40px; overscroll-behavior:contain; }
    .ot-bm-row { display:flex; align-items:center; max-width:860px; margin:0 auto; border-radius:9px; position:relative; }
    .ot-bm-row:hover { background:var(--surface-hover); }
    .ot-bm-main { flex:1; min-width:0; display:flex; align-items:center; gap:12px; min-height:52px; padding:5px 6px; border:0; background:none; color:inherit; font:inherit; text-align:start; cursor:pointer; }
    .ot-bm-main > i { flex:none; display:grid; place-items:center; width:24px; height:24px; color:var(--muted); }
    .ot-bm-main > i svg { width:22px; height:22px; }
    .ot-bm-main > i img { width:18px; height:18px; object-fit:contain; }
    .ot-bm-main > span { min-width:0; }
    .ot-bm-main b, .ot-bm-main small { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:500; }
    .ot-bm-main small { color:var(--muted); font-weight:400; font-size:12px; }
    .ot-bm-main hr { width:100%; margin:0; border:0; border-top:1px solid color-mix(in srgb, var(--text) 30%, transparent); }
    .ot-bm-row.line .ot-bm-main { min-height:28px; cursor:default; }
    .ot-bm-row.line .ot-bm-main > span { flex:1; }
    .ot-bm-grip { cursor:grab; color:var(--muted); touch-action:none; width:30px; }
    .ot-bm-row.moving { opacity:.45; }
    .ot-bm-row.before::before, .ot-bm-row.after::after { content:""; position:absolute; inset-inline:6px; height:3px; border-radius:2px; background:var(--accent); pointer-events:none; }
    .ot-bm-row.before::before { top:-2px; }
    .ot-bm-row.after::after { bottom:-2px; }
    .ot-bm-row.into, .ot-bm-path button.into { background:color-mix(in srgb, var(--accent) 28%, transparent); color:var(--text); }
    .ot-bm :is(button, input):focus-visible { outline:2px solid var(--accent); outline-offset:-2px; }
    .ot-bm-msg { padding:40px 20px; text-align:center; color:var(--muted); }
    .ot-bm-menu { position:absolute; z-index:20; min-width:190px; max-height:80%; overflow:auto; padding:5px; display:flex; flex-direction:column; border:1px solid var(--border);
      border-radius:9px; background:var(--chrome); box-shadow:0 6px 24px rgba(0,0,0,.28); }
    .ot-bm-menu button { display:flex; align-items:center; gap:20px; min-height:36px; padding:5px 11px; border:0; border-radius:6px; background:none; color:var(--text); font:inherit; text-align:start; cursor:pointer; }
    .ot-bm-menu .keys { margin-inline-start:auto; color:var(--muted); font-size:12px; }
    .ot-bm-menu button:hover { background:var(--surface-hover); }
    .ot-bm-menu .sep { width:auto; height:1px; margin:4px 6px; background:var(--border); flex:none; }
    .ot-bm-ghost { position:fixed; z-index:60; pointer-events:none; max-width:260px; padding:7px 12px; border-radius:8px; background:var(--surface); color:var(--text);
      border:1px solid var(--border); box-shadow:0 6px 20px rgba(0,0,0,.35); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font:14px system-ui, sans-serif; }
    .ot-bm-live { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
    .ot-bm-print ul { margin:2px 0 8px; padding-inline-start:20px; }
    .ot-bm-print small { color:#555; overflow-wrap:anywhere; }
  `);
}

/** Where a dragged entry would land. */
interface Drop {
  parent: number;
  index: number;
  at: HTMLElement;
  how: "before" | "after" | "into";
}

const UNDO_STEPS = 200;

class BookmarksInstance implements EditorInstance {
  private doc: Folder = parseBookmarks("");
  private text = "";
  /** The open folder. */
  private folder = 0;
  private query = "";
  private undone: Folder[] = [];
  private done: Folder[] = [];
  private changed: () => void = () => {};
  private readOnly = false;
  private root = el("div", "ot-bm");
  private search = el("input");
  private path = el("nav", "ot-bm-path");
  private list = el("div", "ot-bm-list");
  private live = el("div", "ot-bm-live");
  private undoBtn: HTMLButtonElement;
  private redoBtn: HTMLButtonElement;
  /** Where each folder was scrolled to, for the way back up. */
  private tops = new Map<number, number>();
  private stopDrag: (() => void) | null = null;

  constructor() {
    this.undoBtn = this.iconButton("undo", t("pim.undo"), () => this.step(this.done, this.undone));
    this.redoBtn = this.iconButton("redo", t("pim.redo"), () => this.step(this.undone, this.done));
  }

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    styles();
    this.text = ctx.text;
    this.doc = parseBookmarks(ctx.text);
    this.changed = ctx.onChange;
    this.readOnly = !!ctx.readOnly;
    this.search.type = "search";
    this.search.autocomplete = "off";
    this.search.placeholder = t("pim.search");
    this.search.setAttribute("aria-label", t("pim.search"));
    this.search.addEventListener("input", () => {
      this.query = this.search.value.trim().toLocaleLowerCase();
      this.draw();
      this.list.scrollTop = 0;
    });
    const bar = el("div", "ot-bm-bar");
    bar.append(this.search);
    if (!this.readOnly) {
      bar.append(
        this.iconButton("newLink", t("bookmarks.newLink"), () => void this.add("link")),
        this.iconButton("newFolder", t("bookmarks.newFolder"), () => void this.add("folder")),
        this.undoBtn, this.redoBtn,
      );
    }
    this.path.setAttribute("aria-label", t("bookmarks.folder"));
    this.list.setAttribute("role", "list");
    this.live.setAttribute("role", "status");
    this.root.append(bar, this.path, this.list, this.live);
    this.root.addEventListener("keydown", (e) => this.key(e));
    container.appendChild(this.root);
    this.draw();
  }

  private iconButton(icon: keyof typeof ICONS, label: string, run: () => void): HTMLButtonElement {
    const b = el("button", "ot-bm-ic");
    b.type = "button";
    b.title = label;
    b.setAttribute("aria-label", label);
    b.innerHTML = ICONS[icon];
    b.addEventListener("click", run);
    return b;
  }

  private open(): Folder {
    const n = pathTo(this.doc, this.folder)?.at(-1);
    return n?.kind === "folder" ? n : this.doc;
  }

  /** Takes an edited tree, as one step to undo. */
  private take(next: Folder, focus?: number): void {
    if (next === this.doc) return;
    this.done.push(this.doc);
    if (this.done.length > UNDO_STEPS) this.done.shift();
    this.undone = [];
    this.show(next, focus);
  }

  private step(from: Folder[], to: Folder[]): void {
    const next = from.pop();
    if (!next) return;
    to.push(this.doc);
    this.show(next);
  }

  private show(next: Folder, focus?: number): void {
    this.doc = next;
    this.text = writeBookmarks(next);
    // The open folder may be the one that went: the nearest that is left.
    if (!pathTo(next, this.folder)) this.folder = 0;
    this.draw();
    if (focus !== undefined) {
      const row = this.row(focus);
      row?.scrollIntoView?.({ block: "nearest" });
      row?.querySelector<HTMLElement>(".ot-bm-main")?.focus({ preventScroll: true });
    }
    this.changed();
  }

  private row(id: number): HTMLElement | null {
    return this.list.querySelector<HTMLElement>(`[data-id="${id}"]`);
  }

  private go(folder: number): void {
    const back = pathTo(this.doc, this.folder)?.some((n) => n.id === folder);
    this.tops.set(this.folder, this.list.scrollTop);
    const from = this.folder;
    this.folder = folder;
    this.query = this.search.value = "";
    this.draw();
    this.list.scrollTop = back ? (this.tops.get(folder) ?? 0) : 0;
    (this.row(from) ?? this.list).querySelector<HTMLElement>(".ot-bm-main")?.focus({ preventScroll: true });
  }

  private draw(): void {
    this.stopDrag?.();
    this.undoBtn.disabled = !this.done.length;
    this.redoBtn.disabled = !this.undone.length;
    const path = (pathTo(this.doc, this.folder) ?? [this.doc]) as Folder[];
    this.path.hidden = !!this.query;
    this.path.replaceChildren();
    path.forEach((f, i) => {
      if (i) this.path.append(el("span", "", "›"));
      const b = el("button", "", f.id ? nameOf(f) : t("bookmarks.all"));
      b.type = "button";
      b.dataset.folder = String(f.id);
      if (i === path.length - 1) b.setAttribute("aria-current", "page");
      b.addEventListener("click", () => this.go(f.id));
      this.path.append(b);
    });
    const rows = this.query ? this.found() : this.open().children.map((n) => this.entry(n));
    if (!rows.length) rows.push(el("div", "ot-bm-msg", t(this.query ? "pim.noMatch" : "pim.empty")));
    this.list.replaceChildren(...rows);
  }

  private found(): HTMLElement[] {
    const out: HTMLElement[] = [];
    const walk = (f: Folder, where: string): void => {
      for (const n of f.children) {
        if (n.kind === "separator") continue;
        const name = titleOf(n);
        if (`${name}\n${n.kind === "link" ? hrefOf(n) : ""}`.toLocaleLowerCase().includes(this.query)) out.push(this.entry(n, where));
        if (n.kind === "folder") walk(n, where ? `${where} › ${name}` : name);
      }
    };
    walk(this.doc, "");
    return out;
  }

  /** One row; `where` names its folder in search results. */
  private entry(n: Node, where?: string): HTMLElement {
    const row = el("div", n.kind === "separator" ? "ot-bm-row line" : "ot-bm-row");
    row.setAttribute("role", "listitem");
    row.dataset.id = String(n.id);
    const name = nameOf(n);
    const main = el("button", "ot-bm-main");
    main.type = "button";
    const text = el("span");
    if (n.kind === "separator") {
      main.setAttribute("aria-label", name);
      text.append(el("hr"));
      main.append(text);
    } else {
      const icon = el("i");
      const own = n.kind === "link" ? iconOf(n) : null;
      icon.innerHTML = n.kind === "folder" ? ICONS.folder : ICONS.link;
      if (own) {
        const img = el("img");
        img.alt = "";
        img.addEventListener("error", () => (icon.innerHTML = ICONS.link));
        img.src = own;
        icon.replaceChildren(img);
      }
      const title = el("b", "", name);
      title.dir = "auto";
      const sub = el("small", "", n.kind === "folder" ? t("bookmarks.items", { n: n.children.length, count: n.children.length }) : shortUrl(hrefOf(n)));
      if (where) sub.textContent += ` · ${where}`;
      text.append(title, sub);
      main.append(icon, text);
      if (n.kind === "link") main.title = hrefOf(n).slice(0, 500);
      main.addEventListener("click", () => this.activate(n));
    }
    const more = this.iconButton("more", t("bookmarks.options", { name }), () => this.menu(n, more));
    more.setAttribute("aria-haspopup", "menu");
    row.append(main);
    if (!this.readOnly && where === undefined) {
      const grip = this.iconButton("grip", t("bookmarks.drag"), () => {});
      grip.classList.add("ot-bm-grip");
      grip.tabIndex = -1; // the keyboard has Alt+arrows and the menu
      grip.addEventListener("pointerdown", (e) => this.drag(e, grip, n));
      row.append(grip); // not at the edge, where a phone's Back gesture starts
    }
    row.append(more);
    row.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      this.menu(n, more);
    });
    return row;
  }

  private activate(n: Link | Folder): void {
    if (n.kind === "folder") this.go(n.id);
    else if (!this.readOnly) void this.edit(n);
    else if (canOpen(hrefOf(n))) openExternal(hrefOf(n));
  }

  private menu(n: Node, anchor: HTMLElement): void {
    const items: MenuEntry[] = [];
    if (n.kind === "link") {
      const href = hrefOf(n);
      if (canOpen(href)) items.push({ label: t("vault.openSite"), run: () => openExternal(href) });
      items.push({ label: t("collab.copyLink"), run: () => void navigator.clipboard?.writeText(href).then(() => this.say(t("collab.linkCopied")), () => {}) });
    } else if (n.kind === "folder") {
      items.push({ label: t("vault.openSite"), run: () => this.go(n.id) });
    }
    if (!this.readOnly) {
      if (n.kind !== "separator") items.push({ label: t("viewers.diagram.edit"), run: () => void this.edit(n) });
      const parent = pathTo(this.doc, n.id)?.at(-2) as Folder;
      const at = parent.children.findIndex((c) => c.id === n.id);
      if (!this.query) {
        if (at > 0) items.push({ label: t("pdfcraft.nudgeUp"), keys: "Alt+↑", run: () => this.take(moveBookmark(this.doc, n.id, parent.id, at - 1), n.id) });
        if (at < parent.children.length - 1) items.push({ label: t("pdfcraft.nudgeDown"), keys: "Alt+↓", run: () => this.take(moveBookmark(this.doc, n.id, parent.id, at + 2), n.id) });
      }
      items.push("sep", { label: t("pim.delete"), run: () => this.remove(n) });
    }
    popupMenu(this.root, anchor, items, { className: "ot-bm-menu" });
  }

  private say(text: string): void {
    this.live.textContent = "";
    requestAnimationFrame(() => (this.live.textContent = text));
  }

  private remove(n: Node): void {
    // no question first: Undo brings it back, with everything in it
    const rows = [...this.list.querySelectorAll<HTMLElement>(".ot-bm-row")];
    const at = rows.findIndex((r) => r.dataset.id === String(n.id));
    const next = rows[at + 1] ?? rows[at - 1];
    this.take(removeBookmark(this.doc, n.id), next ? Number(next.dataset.id) : undefined);
    this.say(t("bookmarks.deleted", { name: nameOf(n) }));
  }

  /** Every folder something can go in, indented as a tree; `not` and what is in it are left out. */
  private folders(not?: number): [string, string][] {
    const out: [string, string][] = [["0", t("bookmarks.all")]];
    const walk = (f: Folder, depth: number): void => {
      for (const c of f.children) {
        if (c.kind !== "folder" || c.id === not) continue;
        out.push([String(c.id), `${"\u2003".repeat(depth)}${nameOf(c)}`]);
        walk(c, depth + 1);
      }
    };
    walk(this.doc, 1);
    return out;
  }

  private async edit(n: Link | Folder): Promise<void> {
    const parent = pathTo(this.doc, n.id)?.at(-2)?.id ?? 0;
    const v = await formDialog(this.root, {
      title: t(n.kind === "link" ? "bookmarks.editLink" : "bookmarks.editFolder"),
      ok: t("pim.ok"),
      cancel: t("pim.cancel"),
      fields: [
        { key: "title", label: t("pdfcraft.idName"), kind: "text", value: titleOf(n) },
        ...(n.kind === "link" ? [{ key: "href", label: t("pptxcraft.address"), kind: "text" as const, value: hrefOf(n) }] : []),
        { key: "folder", label: t("bookmarks.folder"), kind: "select", value: String(parent), options: this.folders(n.id) },
      ],
      extra: n.kind === "link" && canOpen(hrefOf(n)) ? {
        label: t("vault.openSite"),
        run: (x) => {
          const href = String(x.href).trim();
          if (canOpen(href)) openExternal(href);
        },
      } : undefined,
      validate: (x) => (n.kind === "link" && !String(x.href).trim() ? t("bookmarks.needAddress") : null),
    });
    if (!v || !pathTo(this.doc, n.id)) return;
    let next = editBookmark(this.doc, n.id, { title: String(v.title).trim(), ...(n.kind === "link" ? { href: String(v.href).trim() } : {}) });
    const to = Number(v.folder);
    if (to !== parent) next = moveBookmark(next, n.id, to, Infinity);
    this.take(next, n.id);
  }

  private async add(kind: "link" | "folder"): Promise<void> {
    const v = await formDialog(this.root, {
      title: t(kind === "link" ? "bookmarks.newLink" : "bookmarks.newFolder"),
      ok: t("pim.ok"),
      cancel: t("pim.cancel"),
      fields: [
        { key: "title", label: t("pdfcraft.idName"), kind: "text" },
        ...(kind === "link" ? [{ key: "href", label: t("pptxcraft.address"), kind: "text" as const, placeholder: "https://" }] : []),
        { key: "folder", label: t("bookmarks.folder"), kind: "select", value: String(this.open().id), options: this.folders() },
      ],
      validate: (x) => (kind === "link" && !String(x.href).trim() ? t("bookmarks.needAddress") : null),
    });
    if (!v) return;
    let href = String(v.href ?? "").trim();
    if (kind === "link" && /^[\w-]+(\.[\w-]+)+([/?#:]|$)/.test(href)) href = `https://${href}`; // "example.com", as in an address bar
    const title = String(v.title).trim() || (kind === "link" ? shortUrl(href) : t("bookmarks.newFolder"));
    const parent = Number(v.folder);
    const r = addBookmark(this.doc, parent, Infinity, kind === "link" ? { title, href } : { title });
    if (parent !== this.folder || this.query) {
      this.folder = parent;
      this.query = this.search.value = "";
    }
    this.take(r.root, r.id);
  }

  private key(e: KeyboardEvent): void {
    const target = e.target as HTMLElement;
    if (this.readOnly || target.closest(".ot-pcd") || target.tagName === "INPUT") return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (k === "z" || k === "y")) {
      e.preventDefault();
      if (k === "y" || e.shiftKey) this.step(this.undone, this.done);
      else this.step(this.done, this.undone);
      return;
    }
    const id = Number(target.closest<HTMLElement>(".ot-bm-row")?.dataset.id);
    const path = id ? pathTo(this.doc, id) : null;
    if (!path) return;
    if (e.key === "Delete") {
      e.preventDefault();
      this.remove(path.at(-1)!);
    } else if (e.altKey && !this.query && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      const parent = path.at(-2) as Folder;
      const at = parent.children.findIndex((c) => c.id === id);
      const to = e.key === "ArrowUp" ? at - 1 : at + 2;
      if (to >= 0 && to <= parent.children.length) this.take(moveBookmark(this.doc, id, parent.id, to), id);
    } else if (!e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      const row = target.closest(".ot-bm-row")!;
      const next = e.key === "ArrowUp" ? row.previousElementSibling : row.nextElementSibling;
      next?.querySelector<HTMLElement>(".ot-bm-main")?.focus();
    }
  }

  // --- dragging ---

  private drag(down: PointerEvent, grip: HTMLElement, n: Node): void {
    if (down.button !== 0 || this.stopDrag) return;
    down.preventDefault();
    const row = this.row(n.id)!;
    const ghost = el("div", "ot-bm-ghost", nameOf(n));
    let drop: Drop | null = null;
    let x = down.clientX;
    let y = down.clientY;
    let started = false;
    let frame = 0;
    const mark = (d: Drop | null): void => {
      if (drop) drop.at.classList.remove("before", "after", "into");
      drop = d;
      d?.at.classList.add(d.how);
    };
    const look = (): void => {
      const over = document.elementFromPoint(x, y);
      const crumb = over?.closest<HTMLElement>(".ot-bm-path button");
      if (crumb && this.root.contains(crumb)) {
        const id = Number(crumb.dataset.folder);
        return mark(id === this.open().id ? null : { parent: id, index: Infinity, at: crumb, how: "into" });
      }
      const box = this.list.getBoundingClientRect();
      if (y < box.top || y > box.bottom || x < box.left || x > box.right) return mark(null);
      const rows = [...this.list.querySelectorAll<HTMLElement>(".ot-bm-row")];
      const at = over?.closest<HTMLElement>(".ot-bm-row") ?? rows.at(-1)!; // under the last one: the end
      const index = rows.indexOf(at);
      if (index < 0) return mark(null);
      const r = at.getBoundingClientRect();
      const part = (y - r.top) / r.height;
      const folder = this.open();
      if (folder.children[index]?.kind === "folder" && at !== row && part > 0.28 && part < 0.72) {
        return mark({ parent: folder.children[index].id, index: Infinity, at, how: "into" });
      }
      const after = part >= 0.5;
      mark({ parent: folder.id, index: after ? index + 1 : index, at, how: after ? "after" : "before" });
    };
    // Near the top or bottom edge the list scrolls along.
    const scroll = (): void => {
      const box = this.list.getBoundingClientRect();
      const by = y < box.top + 44 ? y - box.top - 44 : y > box.bottom - 44 ? y - box.bottom + 44 : 0;
      if (by) {
        this.list.scrollTop += Math.max(-44, Math.min(44, by)) / 3;
        look();
      }
      frame = requestAnimationFrame(scroll);
    };
    const move = (e: PointerEvent): void => {
      x = e.clientX;
      y = e.clientY;
      if (!started) {
        if (Math.hypot(x - down.clientX, y - down.clientY) < 5) return;
        started = true;
        row.classList.add("moving");
        document.body.append(ghost);
        frame = requestAnimationFrame(scroll);
      }
      ghost.style.left = `${Math.min(x + 12, innerWidth - 120)}px`;
      ghost.style.top = `${y + 10}px`;
      look();
    };
    const stop = (): void => {
      this.stopDrag = null;
      cancelAnimationFrame(frame);
      mark(null);
      ghost.remove();
      row.classList.remove("moving");
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      grip.removeEventListener("pointercancel", stop);
      document.removeEventListener("keydown", esc, true);
    };
    const up = (): void => {
      const to = drop;
      stop();
      if (!to) return;
      const inside = to.parent !== this.open().id;
      this.take(moveBookmark(this.doc, n.id, to.parent, to.index), inside ? undefined : n.id);
    };
    const esc = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      stop();
    };
    grip.setPointerCapture(down.pointerId);
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", stop);
    document.addEventListener("keydown", esc, true);
    this.stopDrag = stop;
  }

  // --- the host's side ---

  getText(): string {
    return this.text;
  }

  /** Android Back: out of the search, then up a folder. */
  back(): boolean {
    if (this.query) {
      this.query = this.search.value = "";
      this.draw();
      return true;
    }
    const up = pathTo(this.doc, this.folder)?.at(-2);
    if (!up) return false;
    this.go(up.id);
    return true;
  }

  /** The whole tree, whatever folder is open. */
  printable(): HTMLElement {
    const list = (f: Folder): HTMLElement => {
      const ul = el("ul");
      for (const n of f.children) {
        const li = el("li", "", n.kind === "separator" ? "" : nameOf(n));
        if (n.kind === "separator") li.append(el("hr"));
        if (n.kind === "link") li.append(el("br"), el("small", "", hrefOf(n).slice(0, 300)));
        if (n.kind === "folder") li.append(list(n));
        ul.append(li);
      }
      return ul;
    };
    const out = el("div", "ot-bm-print");
    out.append(list(this.doc));
    return out;
  }

  /** The open folder as positions in the tree: ids are new each time the file is read. */
  getPosition(): ViewPosition {
    const path = (pathTo(this.doc, this.folder) ?? [this.doc]) as Folder[];
    return { folder: path.slice(1).map((n, i) => path[i]!.children.indexOf(n)), top: Math.round(this.list.scrollTop) };
  }

  setPosition(pos: ViewPosition): void {
    let f = this.doc;
    for (const i of Array.isArray(pos.folder) ? pos.folder : []) {
      const c = f.children[Number(i)];
      if (c?.kind !== "folder") break;
      f = c;
    }
    this.folder = f.id;
    this.draw();
    this.list.scrollTop = Number(pos.top) || 0;
  }

  selection(): unknown {
    return null;
  }

  focus(): void {
    (this.list.querySelector<HTMLElement>(".ot-bm-main") ?? this.search).focus({ preventScroll: true });
  }

  dispose(): void {
    this.stopDrag?.();
    this.root.remove();
  }
}

export const bookmarksEditor: EditorModule = { create: () => new BookmarksInstance() };
