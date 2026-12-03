import type { EditorInstance, EditorModule, EditorMountContext } from "../core/types";
import { openExternal } from "../core/external";
import { Handoff, isNative } from "../core/platform";
import { saveFile } from "../core/save-file";
import { getLocale, t } from "../i18n";
import * as H from "./pim/handoff";
import * as I from "./pim/ical";
import { append, type Comp, comps, type Doc, first, type Line, lines, parseDoc, remove, serializeDoc } from "./pim/lines";
import * as V from "./pim/vcard";
import { messageDialog } from "./ui/dialogs";
import { el, injectStyle } from "./ui/dom";
import { type MenuHandle, popupMenu } from "./ui/menu";

const PAGE = 200;
const UNDO_STEPS = 100;
const UNDO_CHARS = 20_000_000;

function ensureStyles(): void {
  injectStyle("omnitext-pim-style", `
    .ot-pim { height:100%; display:flex; background:var(--canvas); color:var(--text); font:14px/1.45 system-ui, sans-serif;
      container-type:inline-size; position:relative; }
    .ot-pim-side { flex:0 0 280px; min-width:0; display:flex; flex-direction:column; border-right:1px solid var(--border); background:var(--chrome); }
    .ot-pim-tools { display:flex; flex-wrap:wrap; gap:6px; padding:10px; }
    .ot-pim-tools input { flex:1 1 100%; }
    .ot-pim-form label > :is(input:not([type=checkbox]), select) { width:100%; }
    .ot-pim input:not([type=checkbox]):not([type=file]), .ot-pim select, .ot-pim textarea { box-sizing:border-box; min-width:0; min-height:36px;
      padding:6px 9px; border:1px solid color-mix(in srgb, var(--text) 24%, transparent); border-radius:7px; background:var(--canvas); color:var(--text); font:inherit; }
    .ot-pim textarea { min-height:92px; resize:vertical; width:100%; }
    .ot-pim :is(input, select, textarea, button):focus-visible { outline:2px solid var(--accent); outline-offset:1px; }
    .ot-pim button { min-height:36px; padding:5px 11px; border:1px solid var(--border); border-radius:7px; background:var(--surface); color:var(--text); font:inherit; cursor:pointer; }
    .ot-pim button:hover { background:var(--surface-hover); }
    .ot-pim button:disabled { opacity:.45; cursor:default; }
    .ot-pim button.danger { color:#d13438; }
    .ot-pim-list { flex:1; overflow:auto; padding:0 6px 10px; }
    .ot-pim button.ot-pim-item { display:block; width:100%; text-align:left; border:0; background:transparent; padding:8px 10px; }
    .ot-pim button.ot-pim-item:hover { background:var(--surface-hover); }
    .ot-pim button.ot-pim-item[aria-current=true] { background:var(--surface); box-shadow:inset 3px 0 var(--accent); }
    .ot-pim-item b, .ot-pim-item small { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:500; }
    .ot-pim-item small { color:var(--muted); font-weight:400; }
    .ot-pim-main { flex:1; min-width:0; overflow:auto; }
    .ot-pim-form { max-width:680px; margin:0 auto; padding:18px 20px 60px; display:flex; flex-direction:column; gap:14px; }
    .ot-pim-form label, .ot-pim-field { display:flex; flex-direction:column; gap:4px; min-width:0; }
    .ot-pim-form label > span, .ot-pim-field > span { font-size:12px; color:var(--muted); }
    .ot-pim-form label.check { flex-direction:row; align-items:center; gap:8px; min-height:36px; }
    .ot-pim-form label.check > span { font-size:14px; color:var(--text); }
    .ot-pim-grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:10px; }
    .ot-pim-rest { display:flex; flex-direction:column; gap:14px; }
    .ot-pim-row { display:flex; gap:6px; align-items:flex-start; }
    .ot-pim-row > .grow { flex:1; min-width:0; }
    .ot-pim-row select { flex:0 0 112px; }
    .ot-pim-days { display:flex; flex-wrap:wrap; gap:6px; }
    .ot-pim-days button[aria-pressed=true] { background:var(--accent); color:var(--accent-fg); border-color:var(--accent); }
    .ot-pim-note { margin:0; color:var(--muted); font-size:13px; white-space:pre-wrap; overflow-wrap:anywhere; }
    .ot-pim-note.warn { color:var(--amber); }
    .ot-pim-photo { display:flex; gap:12px; align-items:center; flex-wrap:wrap; }
    .ot-pim-photo img, .ot-pim-photo i { width:72px; height:72px; border-radius:50%; object-fit:cover; background:var(--surface); display:grid; place-items:center; font:600 24px system-ui; color:var(--muted); }
    .ot-pim-bar { display:flex; flex-wrap:wrap; gap:6px; }
    .ot-pim-bar .danger { margin-left:auto; }
    .ot-pim-menu { position:absolute; z-index:20; min-width:200px; padding:5px; display:flex; flex-direction:column; border:1px solid var(--border);
      border-radius:9px; background:var(--chrome); box-shadow:0 6px 24px rgba(0,0,0,.22); }
    .ot-pim .ot-pim-menu button { border:0; background:transparent; text-align:left; }
    .ot-pim .ot-pim-menu button:hover { background:var(--surface-hover); }
    .ot-pim-back { display:none; }
    .ot-pim-msg { margin:auto; padding:24px; color:var(--muted); text-align:center; }
    .ot-pim-print section { break-inside:avoid; margin:0 0 16px; }
    .ot-pim-print p { margin:2px 0; white-space:pre-wrap; }
    @container (max-width: 640px) {
      .ot-pim-side { flex:1 1 100%; border:0; }
      .ot-pim-main { display:none; }
      .ot-pim-split.open .ot-pim-side { display:none; }
      .ot-pim-split.open .ot-pim-main { display:block; }
      .ot-pim-back { display:inline-block; }
      .ot-pim :is(input, select, textarea) { font-size:16px !important; }
    }
    .ot-pim-split { display:flex; width:100%; height:100%; }
  `);
}

const ADR = ["street", "city", "region", "postcode", "country"] as const;
const ADR_INDEX = { street: 2, city: 3, region: 4, postcode: 5, country: 6 };

function weekday(code: string): string {
  const i = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"].indexOf(code);
  return new Intl.DateTimeFormat(getLocale(), { weekday: "short", timeZone: "UTC" }).format(Date.UTC(2023, 0, 1 + i));
}

/** Not the year 0002 that a date field reports while 2026 is being typed. */
const typedDate = (key: "date" | "time", v: string): boolean => key === "time" ? v !== "" : /^[1-9]\d{3}-/.test(v);

function whenText(w: I.When | null): string {
  if (!w) return "";
  const ms = Date.parse(`${w.date}T${w.time || "00:00"}Z`);
  if (Number.isNaN(ms)) return w.date;
  return new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium", ...(w.time ? { timeStyle: "short" as const } : {}), timeZone: "UTC" }).format(ms);
}

class PimInstance implements EditorInstance {
  private root: HTMLElement | null = null;
  private split = el("div", "ot-pim-split");
  private list = el("div", "ot-pim-list");
  private main = el("div", "ot-pim-main");
  private search = el("input");
  private undoBtn!: HTMLButtonElement;
  private redoBtn!: HTMLButtonElement;
  private doc: Doc = parseDoc("");
  private text = "";
  private stale = false;
  private menu: MenuHandle | null = null;
  private calendar = false;
  private current: Comp | null = null;
  private shown = PAGE;
  private undo: string[] = [];
  private redo: string[] = [];
  private changed: () => void = () => {};
  /** The field being typed in: one undo step for the whole visit. */
  private typing: unknown = null;
  private touched = new WeakSet<Comp>();
  private buttons = new Map<Comp, HTMLButtonElement>();

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    ensureStyles();
    this.changed = ctx.onChange;
    this.text = ctx.text;
    this.doc = parseDoc(ctx.text);
    this.calendar = (ctx.model as { kind?: string } | null)?.kind === "ics";
    const root = el("div", "ot-pim");
    this.root = root;
    const side = el("div", "ot-pim-side");
    const tools = el("div", "ot-pim-tools");
    this.search.type = "search";
    this.search.placeholder = t("pim.search");
    this.search.setAttribute("aria-label", t("pim.search"));
    this.search.addEventListener("input", () => {
      this.shown = PAGE;
      this.drawList();
    });
    const add = this.button(this.calendar ? t("pim.newEvent") : t("pim.newContact"), () => this.add());
    this.undoBtn = this.button("↶", () => this.travel(this.undo, this.redo));
    this.redoBtn = this.button("↷", () => this.travel(this.redo, this.undo));
    for (const [b, key] of [[this.undoBtn, "pim.undo"], [this.redoBtn, "pim.redo"]] as const) {
      b.title = t(key);
      b.setAttribute("aria-label", t(key));
    }
    tools.append(this.search, add, this.undoBtn, this.redoBtn);
    side.append(tools, this.list);
    this.split.append(side, this.main);
    root.append(this.split);
    root.addEventListener("keydown", (e) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.target === this.search) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) this.travel(this.undo, this.redo);
      else if (k === "y" || (k === "z" && e.shiftKey)) this.travel(this.redo, this.undo);
      else return;
      e.preventDefault();
    });
    container.appendChild(root);
    this.drawList();
    const all = this.sorted();
    this.current = all[0] ?? null;
    if (ctx.created && !all.length) this.add();
    else this.select(this.current, false);
    this.drawHistory();
  }

  private button(label: string, run: () => void, cls = ""): HTMLButtonElement {
    const b = el("button", cls, label);
    b.type = "button";
    b.addEventListener("click", run);
    return b;
  }

  // --- changes and undo ---

  /** Runs a change. Changes under the same `field` in a row are one undo step. */
  private edit(field: unknown, change: () => void): void {
    if (field === null || field !== this.typing) {
      this.undo.push(this.getText());
      let size = this.undo.reduce((n, s) => n + s.length, 0);
      while (this.undo.length > 1 && (this.undo.length > UNDO_STEPS || size > UNDO_CHARS)) size -= this.undo.shift()!.length;
    }
    this.typing = field;
    this.redo.length = 0;
    change();
    const c = this.current;
    if (c && !this.touched.has(c)) {
      this.touched.add(c);
      if (c.name === "VCARD") V.touch(c, this.doc.eol);
      else I.touch(c, this.doc.eol);
    }
    this.stale = true;
    if (c) this.drawItem(c);
    this.drawHistory();
    this.changed();
  }

  private travel(from: string[], to: string[]): void {
    const text = from.pop();
    if (text === undefined) return;
    const at = this.current ? this.items().indexOf(this.current) : -1;
    const open = this.split.classList.contains("open");
    to.push(this.getText());
    this.text = text;
    this.stale = false;
    this.doc = parseDoc(text);
    this.typing = null;
    const all = this.items();
    this.drawList();
    this.select(all[Math.min(Math.max(at, 0), all.length - 1)] ?? null, open);
    this.drawHistory();
    this.changed();
  }

  private drawHistory(): void {
    this.undoBtn.disabled = !this.undo.length;
    this.redoBtn.disabled = !this.redo.length;
  }

  // --- the list ---

  private items(): Comp[] {
    return this.calendar ? [...I.allOf(this.doc, "VEVENT"), ...I.allOf(this.doc, "VTODO")] : comps(this.doc, "VCARD");
  }

  private title(c: Comp): string {
    return (c.name === "VCARD" ? V.displayName(c) : I.text(c, "SUMMARY")) || t("pim.untitled");
  }

  private subtitle(c: Comp): string {
    if (c.name === "VCARD") return V.parts(first(c, "ORG"), 1)[0] || V.text(c, "EMAIL") || V.text(c, "TEL");
    if (c.name === "VTODO") return [t("pim.task"), whenText(I.due(c))].filter(Boolean).join(" · ");
    return [whenText(I.start(c)), first(c, "RRULE") ? t("pim.repeats") : first(c, "RECURRENCE-ID") ? t("pim.changedDate") : ""].filter(Boolean).join(" · ");
  }

  private sorted(): Comp[] {
    const all = this.items();
    if (!this.calendar) {
      const order = new Intl.Collator(getLocale(), { numeric: true });
      return all.map((c) => [c, this.title(c)] as const).sort((a, b) => order.compare(a[1], b[1])).map((x) => x[0]);
    }
    const key = (c: Comp): string => {
      const w = I.start(c) ?? I.due(c);
      return w ? `${w.date}T${w.time}` : "9";
    };
    return all.map((c) => [c, key(c)] as const).sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)).map((x) => x[0]);
  }

  private matches(c: Comp, q: string): boolean {
    if (!q) return true;
    const names = c.name === "VCARD" ? ["FN", "N", "ORG", "TITLE", "EMAIL", "TEL", "ADR", "NOTE"] : ["SUMMARY", "LOCATION", "DESCRIPTION"];
    return lines(c).some((l) => names.includes(l.name) && V.lineText(l).toLocaleLowerCase().includes(q));
  }

  private drawList(): void {
    const q = this.search.value.trim().toLocaleLowerCase();
    const found = this.sorted().filter((c) => this.matches(c, q));
    this.buttons.clear();
    this.list.replaceChildren();
    for (const c of found.slice(0, this.shown)) {
      const b = this.button("", () => this.select(c, true), "ot-pim-item");
      b.append(el("b"), el("small"));
      this.buttons.set(c, b);
      this.drawItem(c);
      this.list.append(b);
    }
    if (!found.length) this.list.append(el("div", "ot-pim-msg", q ? t("pim.noMatch") : t("pim.empty")));
    if (found.length > this.shown) {
      this.list.append(this.button(t("pim.more", { n: found.length - this.shown }), () => {
        this.shown += PAGE;
        this.drawList();
      }));
    }
  }

  private drawItem(c: Comp): void {
    const b = this.buttons.get(c);
    if (!b) return;
    b.children[0]!.textContent = this.title(c);
    b.children[1]!.textContent = this.subtitle(c);
    if (c === this.current) b.setAttribute("aria-current", "true");
    else b.removeAttribute("aria-current");
  }

  private select(c: Comp | null, open: boolean): void {
    const before = this.current;
    this.current = c;
    this.typing = null;
    if (before) this.drawItem(before);
    if (c) this.drawItem(c);
    this.split.classList.toggle("open", open && !!c);
    this.drawForm();
    this.main.scrollTop = 0;
  }

  private add(): void {
    this.search.value = "";
    let made: Comp | null = null;
    this.current = null;
    this.edit(null, () => {
      if (this.calendar) {
        const now = new Date();
        made = I.newEvent(this.doc, `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`);
      } else {
        made = V.newContact(this.doc, comps(this.doc, "VCARD")[0]);
        append(this.doc, made, this.doc.eol);
      }
    });
    this.touched.add(made!);
    this.shown = Math.max(this.shown, this.items().length);
    this.drawList();
    this.select(made, true);
    this.buttons.get(made!)?.scrollIntoView?.({ block: "nearest" });
    this.main.querySelector<HTMLElement>("[data-first]")?.focus();
  }

  private async removeCurrent(): Promise<void> {
    const c = this.current;
    if (!c || !this.root) return;
    const series = c.name !== "VCARD" && (!!first(c, "RRULE") || I.overrides(this.doc, c).length > 0);
    const ok = await messageDialog(this.root, { title: t("pim.delete"), message: series ? t("pim.deleteSeries", { name: this.title(c) }) : t("pim.deleteAsk", { name: this.title(c) }), ok: t("pim.delete"), cancel: t("pim.cancel") });
    if (!ok || this.current !== c || !this.root) return;
    this.current = null;
    this.edit(null, () => {
      if (c.name === "VCARD") remove(this.doc, c);
      else I.deleteEvent(this.doc, c);
    });
    this.drawList();
    this.select(null, false);
  }

  // --- the form ---

  private field(label: string, value: string, set: (v: string) => unknown, o: { type?: string; multi?: boolean; first?: boolean; on?: "input" | "change"; disabled?: boolean } = {}): HTMLElement {
    const wrap = el("label");
    const input = o.multi ? el("textarea") : el("input");
    if (input instanceof HTMLInputElement) input.type = o.type ?? "text";
    input.value = value;
    input.autocomplete = "off";
    input.disabled = !!o.disabled;
    if (o.first) input.dataset.first = "1";
    const key = {};
    input.addEventListener(o.on ?? "input", () => this.edit(key, () => set(input.value)));
    input.addEventListener("blur", () => (this.typing = null));
    wrap.append(el("span", "", label), input);
    return wrap;
  }

  private choice(label: string, value: string, options: readonly (readonly [string, string])[], set: (v: string) => void, disabled = false): HTMLElement {
    const wrap = el("label");
    const s = el("select");
    for (const [v, text] of options) s.add(new Option(text, v, false, v === value));
    s.value = value;
    s.disabled = disabled;
    s.addEventListener("change", () => this.edit(null, () => set(s.value)));
    wrap.append(el("span", "", label), s);
    return wrap;
  }

  private check(label: string, value: boolean, set: (v: boolean) => void, disabled = false): HTMLElement {
    const wrap = el("label", "check");
    const i = el("input");
    i.type = "checkbox";
    i.checked = value;
    i.disabled = disabled;
    i.addEventListener("change", () => this.edit(null, () => set(i.checked)));
    wrap.append(i, el("span", "", label));
    return wrap;
  }

  /** Draws the form again, keeping the place in it. */
  private redraw(): void {
    const at = this.main.scrollTop;
    const n = [...this.main.querySelectorAll("input,select,textarea,button")].indexOf(document.activeElement as HTMLElement);
    this.drawForm();
    this.main.scrollTop = at;
    if (n >= 0) this.main.querySelectorAll<HTMLElement>("input,select,textarea,button")[n]?.focus({ preventScroll: true });
  }

  private drawForm(): void {
    this.main.replaceChildren();
    const c = this.current;
    if (!c) {
      if (this.items().length) this.main.append(el("div", "ot-pim-msg", t("pim.choose")));
      return;
    }
    const form = el("div", "ot-pim-form");
    const bar = el("div", "ot-pim-bar");
    bar.append(this.button(t("pim.back"), () => {
      this.drawList();
      this.select(this.current, false);
    }, "ot-pim-back"), ...this.handoffButtons(c), this.button(t("pim.delete"), () => void this.removeCurrent(), "danger"));
    form.append(bar);
    if (c.name === "VCARD") this.contactForm(form, c);
    else if (c.name === "VTODO") this.taskForm(form, c);
    else this.eventForm(form, c);
    this.main.append(form);
  }

  /** Adding this one event or contact to another app. Tasks have no such form. */
  private handoffButtons(c: Comp): HTMLElement[] {
    const contact = c.name === "VCARD";
    const save = (): void => {
      const text = contact ? H.contactFile(c, this.doc.eol) : H.eventFile(this.doc, c);
      const name = H.fileName(this.title(c), contact ? ".vcf" : ".ics");
      saveFile(new TextEncoder().encode(text), name, contact ? "text/vcard" : "text/calendar").catch((e: unknown) => this.say(String((e as Error)?.message ?? e)));
    };
    const fileItem = { label: t("pim.saveOne"), run: save };
    if (c.name === "VTODO") return [this.button(t("pim.saveOne"), save)];
    const items = contact
      ? [...(isNative() ? [{ label: t("pim.contactsApp"), run: () => void this.toContacts(c) }] : []), fileItem]
      : [
          ...(isNative() ? [{ label: t("pim.calendarApp"), run: () => void this.toCalendar(c, "app") }] : []),
          ...(isNative() ? [] : [{ label: "Google Calendar…", run: () => void this.toCalendar(c, "Google Calendar") }, { label: "Outlook…", run: () => void this.toCalendar(c, "Outlook") }]),
          fileItem,
        ];
    const b = this.button(t(contact ? "pim.addToContacts" : "pim.addToCalendar"), () => {
      this.menu = popupMenu(this.root!, b, items, { className: "ot-pim-menu", escape: true });
    });
    b.setAttribute("aria-haspopup", "menu");
    return [b];
  }

  private async say(message: string, cancel = false): Promise<boolean> {
    if (!this.root) return false;
    return messageDialog(this.root, { title: t("pim.addTitle"), message, ok: t("pim.ok"), ...(cancel ? { cancel: t("pim.cancel") } : {}) });
  }

  private async toCalendar(c: Comp, where: "app" | "Google Calendar" | "Outlook"): Promise<void> {
    const e = H.eventParts(this.doc, c);
    if (!e) return void this.say(t("pim.cannotSend"));
    const notes: string[] = [];
    // The web form is another company's page: nothing is sent before the person agrees.
    if (where !== "app") notes.push(t("pim.sendsTo", { service: where }));
    if (e.rule && where === "Outlook") notes.push(t("pim.noRepeat"));
    else if (e.skips) notes.push(t("pim.noSkips"));
    const reminders = comps(c, "VALARM").length > 0;
    if (reminders) notes.push(t("pim.noReminders"));
    if (notes.length && !(await this.say(notes.join("\n\n"), true))) return;
    if (where === "app") {
      try {
        await Handoff.addEvent({ title: e.title, place: e.place, notes: e.notes, start: e.startMs, end: e.endMs, allDay: e.allDay, rule: e.rule, zone: e.zone });
      } catch {
        void this.say(t("pim.noApp"));
      }
    } else openExternal(where === "Outlook" ? H.outlookUrl(e) : H.googleUrl(e));
  }

  private async toContacts(c: Comp): Promise<void> {
    if (H.contactIsPartial(c) && !(await this.say(t("pim.contactPartial"), true))) return;
    try {
      await Handoff.addContact(H.contactParts(c));
    } catch {
      void this.say(t("pim.noApp"));
    }
  }

  private contactForm(form: HTMLElement, c: Comp): void {
    const eol = this.doc.eol;
    const photo = el("div", "ot-pim-photo");
    const src = V.photo(c);
    if (src) {
      const img = el("img");
      img.alt = "";
      img.src = src;
      photo.append(img);
    } else photo.append(el("i", "", [...this.title(c)][0] ?? ""));
    const file = el("input");
    file.type = "file";
    file.accept = "image/*";
    file.hidden = true;
    file.addEventListener("change", () => void this.pickPhoto(c, file.files?.[0]));
    photo.append(file, this.button(t("pim.choosePhoto"), () => file.click()));
    if (first(c, "PHOTO")) {
      photo.append(this.button(t("pim.removePhoto"), () => {
        this.edit(null, () => V.setPhoto(c, null, eol));
        this.redraw();
      }));
    }
    form.append(photo);
    const names = el("div", "ot-pim-grid");
    const n = V.parts(first(c, "N"), 5);
    let shown: HTMLInputElement | null = null;
    for (const i of [1, 0, 2, 3, 4]) {
      names.append(this.field(t(`pim.${V.N_PARTS[i]}`), n[i]!, (v) => {
        V.setName(c, i, v, eol);
        if (shown) shown.value = V.text(c, "FN");
      }, { first: i === 1 }));
    }
    const fn = this.field(t("pim.displayName"), V.text(c, "FN"), (v) => V.setLineText(c, V.ensure(c, "FN", "", eol), v, eol));
    shown = fn.querySelector("input");
    names.append(fn);
    form.append(names);
    const work = el("div", "ot-pim-grid");
    work.append(
      this.field(t("pim.company"), V.parts(first(c, "ORG"), 1)[0]!, (v) => {
        const l = first(c, "ORG");
        if (!v && l && V.parts(l, 1).filter(Boolean).length <= 1) V.removeLine(c, l);
        else V.setPart(c, V.ensure(c, "ORG", "", eol), 0, 1, v, eol);
      }),
      this.field(t("pim.jobTitle"), V.text(c, "TITLE"), (v) => V.setText(c, "TITLE", v, eol)),
    );
    form.append(work);
    this.contactLines(form, c, "TEL", t("pim.phone"), "tel");
    this.contactLines(form, c, "EMAIL", t("pim.email"), "email");
    this.contactLines(form, c, "ADR", t("pim.address"), "");
    this.contactLines(form, c, "URL", t("pim.website"), "url");
    const b = V.birthday(c);
    if (b === null) form.append(this.kept(t("pim.birthday"), first(c, "BDAY")!.value));
    else form.append(this.field(t("pim.birthday"), b, (v) => (!v || typedDate("date", v)) && V.setBirthday(c, v, eol), { type: "date", on: "change" }));
    form.append(this.field(t("pim.notes"), V.text(c, "NOTE"), (v) => V.setText(c, "NOTE", v, eol), { multi: true }));
  }

  /** A value the form shows but cannot change. */
  private kept(label: string, value: string): HTMLElement {
    const f = el("div", "ot-pim-field");
    f.append(el("span", "", label), el("p", "ot-pim-note", `${value}\n${t("pim.keptAsIs")}`));
    return f;
  }

  private contactLines(form: HTMLElement, c: Comp, name: string, label: string, type: string): void {
    const eol = this.doc.eol;
    const group = el("div", "ot-pim-field");
    group.append(el("span", "", label));
    for (const l of lines(c, name)) {
      const row = el("div", "ot-pim-row");
      const own = V.label(c, l);
      if (name !== "URL") {
        const kinds: [string, string][] = [["", own || t("pim.kindOther")], ["HOME", t("pim.kindHome")], ["WORK", t("pim.kindWork")], ...(name === "TEL" ? [["CELL", t("pim.kindCell")] as [string, string]] : [])];
        const s = this.choice("", V.kindOf(l), kinds, (v) => V.setKind(c, l, v, eol)).querySelector("select")!;
        s.setAttribute("aria-label", t("pim.kind"));
        row.append(s);
      }
      if (name === "ADR") row.append(this.address(c, l));
      else {
        const f = this.field("", V.lineText(l), (v) => V.setLineText(c, l, v, eol)).querySelector("input")!;
        // The type only picks the phone's keyboard: an odd value must still be kept as it is.
        f.inputMode = type as "tel";
        f.setAttribute("aria-label", label);
        f.className = "grow";
        row.append(f);
      }
      const del = this.button("×", () => {
        this.edit(null, () => V.removeLine(c, l));
        this.redraw();
      });
      del.title = t("pim.remove");
      del.setAttribute("aria-label", `${t("pim.remove")}: ${label}`);
      row.append(del);
      group.append(row);
    }
    const row = el("div", "ot-pim-row");
    row.append(this.button(`+ ${label}`, () => {
      let l!: Line;
      this.edit(null, () => (l = V.addContactLine(c, name, eol)));
      this.focusLine(name, lines(c, name).indexOf(l));
    }));
    group.append(row);
    group.dataset.group = name;
    form.append(group);
  }

  /** Draws the form again with the cursor in a line just added. */
  private focusLine(name: string, index: number): void {
    const at = this.main.scrollTop;
    this.drawForm();
    this.main.scrollTop = at;
    const row = this.main.querySelectorAll(`[data-group="${name}"] > .ot-pim-row`)[index];
    row?.querySelector<HTMLElement>("input, textarea")?.focus();
  }

  private address(c: Comp, l: Line): HTMLElement {
    const box = el("div", "grow ot-pim-grid");
    const p = V.parts(l, 7);
    for (const k of ADR) box.append(this.field(t(`pim.${k}`), p[ADR_INDEX[k]]!, (v) => V.setPart(c, l, ADR_INDEX[k], 7, v, this.doc.eol)));
    return box;
  }

  private async pickPhoto(c: Comp, file: File | undefined): Promise<void> {
    if (!file) return;
    try {
      const bmp = await createImageBitmap(file);
      const side = Math.min(bmp.width, bmp.height);
      const size = Math.min(side, 512);
      const canvas = el("canvas");
      canvas.width = canvas.height = size;
      const g = canvas.getContext("2d")!;
      g.fillStyle = "#fff";
      g.fillRect(0, 0, size, size);
      g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
      bmp.close();
      const data = canvas.toDataURL("image/jpeg", 0.88).split(",")[1]!;
      if (this.current !== c || !this.root) return;
      this.edit(null, () => V.setPhoto(c, data, this.doc.eol));
      this.redraw();
    } catch {
      if (this.root) await messageDialog(this.root, { title: t("pim.choosePhoto"), message: t("pim.photoFailed"), ok: t("pim.ok") });
    }
  }

  private zones(current: string, allowNone = true): [string, string][] {
    const local = I.localZone();
    const all = (Intl as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
    const ids = [...new Set([local, "UTC", ...all])];
    const out: [string, string][] = ids.map((z) => [z, z.replace(/_/g, " ")]);
    if (current && !ids.includes(current)) out.unshift([current, current]);
    if (allowNone) out.push(["", t("pim.noZone")]);
    return out;
  }

  private eventForm(form: HTMLElement, c: Comp): void {
    const { doc } = this;
    const eol = doc.eol;
    form.append(this.field(t("pim.title"), I.text(c, "SUMMARY"), (v) => I.setText(c, "SUMMARY", v, eol), { first: true }));
    const s = I.start(c);
    const e = I.end(c);
    if (!s || !e) form.append(this.kept(t("pim.start"), first(c, "DTSTART")?.value ?? ""));
    else {
      const locked = I.startLocked(doc, c);
      const zoneLocked = I.zoneLocked(doc, c);
      const apply = (f: () => void): void => {
        f();
        queueMicrotask(() => this.redraw());
      };
      form.append(this.check(t("pim.allDay"), !s.time, (on) => apply(() => {
        I.setAllDay(doc, c, on, I.localZone(), eol);
        if (!on) I.ensureZone(doc, c, I.localZone());
      }), zoneLocked || locked));
      // Dates update what depends on them in place: drawing the whole form again would take the
      // cursor out of the date being typed, or lose the click that left it.
      const grid = el("div", "ot-pim-grid");
      const rest = el("div", "ot-pim-rest");
      const sync: (() => void)[] = [];
      const part = (label: string, get: () => I.When | null, set: (w: I.When) => void, off: boolean): void => {
        const w = get()!;
        const add = (key: "date" | "time", text: string): void => {
          const f = this.field(text, w[key], (v) => {
            const now = get();
            if (!now || !typedDate(key, v)) return;
            set({ ...now, [key]: v });
            for (const s of sync) s();
            this.eventRest(rest, c);
          }, { type: key, on: "change", disabled: off });
          const input = f.querySelector("input")!;
          if (key === "time" && w.time.length > 5) input.step = "1";
          // An emptied date goes back to the event's own: an event cannot be without one.
          input.addEventListener("blur", () => (input.value = get()?.[key] ?? ""));
          sync.push(() => {
            if (input !== document.activeElement) input.value = get()?.[key] ?? "";
          });
          grid.append(f);
        };
        add("date", label);
        if (w.time) add("time", `${label} (${t("pim.time")})`);
      };
      part(t("pim.start"), () => I.start(c), (w) => I.setStart(doc, c, w, eol), locked);
      part(t("pim.end"), () => I.end(c), (w) => I.setEnd(c, w, eol), false);
      this.eventRest(rest, c);
      form.append(grid, rest);
    }
    form.append(
      this.field(t("pim.place"), I.text(c, "LOCATION"), (v) => I.setText(c, "LOCATION", v, eol)),
      this.field(t("pim.website"), first(c, "URL")?.value ?? "", (v) => I.setText(c, "URL", v, eol)),
      this.field(t("pim.notes"), I.text(c, "DESCRIPTION"), (v) => I.setText(c, "DESCRIPTION", v, eol), { multi: true }),
    );
    this.reminders(form, c);
    const people = [...lines(c, "ORGANIZER"), ...lines(c, "ATTENDEE")];
    if (people.length) {
      const name = (l: Line): string => l.params.find((p) => p.name === "CN")?.value.replace(/"/g, "") || l.value.replace(/^mailto:/i, "");
      const f = el("div", "ot-pim-field");
      f.append(el("span", "", t("pim.people")), el("p", "ot-pim-note", people.map(name).join("\n")), el("p", "ot-pim-note warn", t("pim.invitation")));
      form.append(f);
    }
  }

  /** What depends on the dates: warnings, the time zone and the repeats. */
  private eventRest(form: HTMLElement, c: Comp): void {
    const { doc } = this;
    const eol = doc.eol;
    form.replaceChildren();
    const s = I.start(c);
    const e = I.end(c);
    if (!s || !e) return;
    const locked = I.startLocked(doc, c);
    const zoneLocked = I.zoneLocked(doc, c);
    if (I.endsTooEarly(c)) form.append(el("p", "ot-pim-note warn", t("pim.endsTooEarly")));
    if (locked) form.append(el("p", "ot-pim-note", t("pim.startLocked")));
    if (s.time) {
      form.append(this.choice(t("pim.zone"), s.zone, this.zones(s.zone), (z) => {
        I.setStart(doc, c, { ...s, zone: z }, eol);
        I.setEnd(c, { ...e, zone: z }, eol);
        I.ensureZone(doc, c, z);
        queueMicrotask(() => this.redraw());
      }, zoneLocked || e.zone !== s.zone));
      if (e.zone !== s.zone) form.append(el("p", "ot-pim-note", t("pim.endZone", { zone: e.zone || t("pim.noZone") })));
      if (zoneLocked && !locked && !first(c, "RECURRENCE-ID")) form.append(el("p", "ot-pim-note", t("pim.zoneLocked")));
      const ms = I.instant(s);
      if (ms !== null && s.zone !== I.localZone()) form.append(el("p", "ot-pim-note", t("pim.yourTime", { time: new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium", timeStyle: "short" }).format(ms) })));
    }
    this.repeatForm(form, c, s);
  }

  private repeatForm(form: HTMLElement, c: Comp, s: I.When): void {
    const { doc } = this;
    const eol = doc.eol;
    if (first(c, "RECURRENCE-ID")) {
      form.append(el("p", "ot-pim-note", t("pim.changedDateNote")));
      return;
    }
    const r = I.repeat(c);
    if (r === "custom") {
      form.append(this.kept(t("pim.repeat"), lines(c, "RRULE").map((l) => l.value).join("\n")));
      return;
    }
    const set = (next: I.Repeat | null): void => {
      I.setRepeat(doc, c, next, eol);
      queueMicrotask(() => this.redraw());
    };
    /** Changes a typed part without drawing the form again. */
    const update = (part: Partial<I.Repeat>): void => {
      const now = I.repeat(c);
      if (now && now !== "custom") I.setRepeat(doc, c, { ...now, ...part }, eol);
    };
    const exceptions = I.overrides(doc, c).length + lines(c, "EXDATE").length + lines(c, "RDATE").length > 0;
    const row = el("div", "ot-pim-grid");
    const pick = el("label");
    const freqSel = el("select");
    for (const [v, text] of [["", t("pim.never")], ["DAILY", t("pim.daily")], ["WEEKLY", t("pim.weekly")], ["MONTHLY", t("pim.monthly")], ["YEARLY", t("pim.yearly")]] as const) freqSel.add(new Option(text, v));
    freqSel.value = r?.freq ?? "";
    pick.append(el("span", "", t("pim.repeat")), freqSel);
    freqSel.addEventListener("change", () => void (async () => {
      const v = freqSel.value;
      if (!v && exceptions && this.root) {
        const ok = await messageDialog(this.root, { title: t("pim.repeat"), message: t("pim.stopRepeat"), ok: t("pim.ok"), cancel: t("pim.cancel") });
        if (!this.root || this.current !== c) return;
        if (!ok) {
          freqSel.value = r?.freq ?? "";
          return;
        }
      }
      const now = I.repeat(c);
      const was = now === "custom" ? null : now;
      this.edit(null, () => set(v ? { freq: v as I.Repeat["freq"], interval: was?.interval ?? 1, days: v === "WEEKLY" ? [I.dayCode(s.date)] : [], count: was?.count ?? null, until: was?.until ?? null } : null));
      if (!v) this.drawList();
    })());
    row.append(pick);
    if (r) {
      const every = this.field(t("pim.every"), String(r.interval), (v) => update({ interval: Math.max(1, Math.floor(Number(v)) || 1) }), { type: "number", on: "change" });
      every.querySelector("input")!.min = "1";
      const ends = r.until ? "until" : r.count ? "count" : "";
      row.append(every, this.choice(t("pim.ends"), ends, [["", t("pim.never")], ["until", t("pim.onDate")], ["count", t("pim.afterTimes")]], (v) => {
        const now = I.repeat(c);
        if (now && now !== "custom") set({ ...now, until: v === "until" ? s.date : null, count: v === "count" ? 10 : null });
      }));
      if (r.until) row.append(this.field(t("pim.onDate"), r.until, (v) => v && typedDate("date", v) && update({ until: v }), { type: "date", on: "change" }));
      if (r.count) row.append(this.field(t("pim.afterTimes"), String(r.count), (v) => update({ count: Math.max(1, Math.floor(Number(v)) || 1) }), { type: "number", on: "change" }));
    }
    form.append(row);
    if (r?.freq === "WEEKLY") {
      const days = el("div", "ot-pim-days");
      const on = r.days.length ? r.days : [I.dayCode(s.date)];
      for (const d of ["MO", "TU", "WE", "TH", "FR", "SA", "SU"]) {
        const b = this.button(weekday(d), () => {
          const next = on.includes(d) ? on.filter((x) => x !== d) : [...on, d];
          const now = I.repeat(c);
          if (next.length && now && now !== "custom") this.edit(null, () => set({ ...now, days: next }));
        });
        b.setAttribute("aria-pressed", String(on.includes(d)));
        days.append(b);
      }
      form.append(days);
    }
    if (r) form.append(el("p", "ot-pim-note", t("pim.wholeSeries")));
  }

  private reminders(form: HTMLElement, c: Comp): void {
    const eol = this.doc.eol;
    const label = (m: number): string => {
      if (m === 0) return t("pim.atStart");
      const unit = m % 1440 === 0 ? "day" : m % 60 === 0 ? "hour" : "minute";
      const n = unit === "day" ? m / 1440 : unit === "hour" ? m / 60 : m;
      return t("pim.before", { time: new Intl.NumberFormat(getLocale(), { style: "unit", unit, unitDisplay: "long" }).format(n) });
    };
    const f = el("div", "ot-pim-field");
    f.append(el("span", "", t("pim.reminders")));
    for (const a of comps(c, "VALARM")) {
      const row = el("div", "ot-pim-row");
      const m = I.reminderMinutes(a);
      if (m === null) row.append(el("p", "ot-pim-note grow", `${first(a, "TRIGGER")?.value ?? ""} · ${t("pim.keptAsIs")}`));
      else {
        const opts = [...new Set([m, 0, 5, 10, 15, 30, 60, 120, 1440, 2880, 10_080])].sort((x, y) => x - y);
        const s = this.choice("", String(m), opts.map((o) => [String(o), label(o)] as const), (v) => I.setReminder(a, Number(v), eol)).querySelector("select")!;
        s.setAttribute("aria-label", t("pim.reminders"));
        s.className = "grow";
        row.append(s);
      }
      const del = this.button("×", () => {
        this.edit(null, () => remove(c, a));
        this.redraw();
      });
      del.setAttribute("aria-label", `${t("pim.remove")}: ${t("pim.reminders")}`);
      row.append(del);
      f.append(row);
    }
    const row = el("div", "ot-pim-row");
    row.append(this.button(`+ ${t("pim.addReminder")}`, () => {
      this.edit(null, () => I.addReminder(c, 15, eol));
      this.redraw();
    }));
    f.append(row);
    form.append(f);
  }

  private taskForm(form: HTMLElement, c: Comp): void {
    const eol = this.doc.eol;
    form.append(
      this.field(t("pim.title"), I.text(c, "SUMMARY"), (v) => I.setText(c, "SUMMARY", v, eol), { first: true }),
      this.check(t("pim.done"), /^COMPLETED$/i.test(I.text(c, "STATUS")), (v) => I.setDone(c, v, eol)),
    );
    const d = I.due(c);
    if (first(c, "DUE") && !d) form.append(this.kept(t("pim.dueDate"), first(c, "DUE")!.value));
    else if (first(c, "DURATION") || first(c, "RRULE")) form.append(this.kept(t("pim.dueDate"), whenText(d)));
    else {
      const fits = !first(c, "DTSTART") || !!I.start(c)?.time === !!(d?.time);
      form.append(this.field(t("pim.dueDate"), d?.date ?? "", (v) => (!v || typedDate("date", v)) && I.setDue(c, v ? { date: v, time: d?.time ?? "", zone: d?.zone ?? "" } : null, eol), { type: "date", on: "change", disabled: !fits }));
    }
    form.append(this.field(t("pim.notes"), I.text(c, "DESCRIPTION"), (v) => I.setText(c, "DESCRIPTION", v, eol), { multi: true }));
  }

  // --- the host ---

  getText(): string {
    if (this.stale) {
      this.text = serializeDoc(this.doc);
      this.stale = false;
    }
    return this.text;
  }

  printable(): HTMLElement {
    const out = el("div", "ot-pim-print");
    for (const c of this.sorted()) {
      const s = el("section");
      s.append(el("h3", "", this.title(c)));
      const show = c.name === "VCARD" ? ["ORG", "TITLE", "TEL", "EMAIL", "ADR", "URL", "NOTE"] : ["LOCATION", "URL", "DESCRIPTION"];
      if (c.name !== "VCARD") s.append(el("p", "", [whenText(I.start(c) ?? I.due(c)), whenText(I.end(c))].filter(Boolean).join(" – ")));
      for (const l of lines(c)) {
        if (!show.includes(l.name)) continue;
        const v = l.name === "ADR" || l.name === "ORG" ? V.parts(l, 1).filter(Boolean).join(", ") : V.lineText(l);
        if (v) s.append(el("p", "", v));
      }
      out.append(s);
    }
    return out;
  }

  /** On a phone the form covers the list: Back returns to it. */
  back(): boolean {
    if (this.menu?.el.isConnected) {
      this.menu.close();
      return true;
    }
    if (!this.split.classList.contains("open") || getComputedStyle(this.split.firstElementChild!).display !== "none") return false;
    this.drawList();
    this.select(this.current, false);
    return true;
  }

  selection(): unknown {
    return null;
  }
  focus(): void {
    // Not the search box: it would raise the keyboard on a phone. A new item keeps its title focused.
    if (this.root?.contains(document.activeElement)) return;
    const b = this.current && this.buttons.get(this.current);
    if (b) b.focus({ preventScroll: true });
  }
  dispose(): void {
    this.menu?.close();
    this.root?.remove();
    this.root = null;
  }
}

export const pimViewer: EditorModule = {
  create: () => new PimInstance(),
};
