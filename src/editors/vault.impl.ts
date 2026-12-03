import { generate, parseOtp, passwordOptions, STANDARD, textOf, child, timeOf, totp, uuidOf, Vault, VaultError, type El } from "vaultkit";
import { openExternal } from "../core/external";
import { copySecret, setSecure } from "../core/platform";
import { saveFile } from "../core/save-file";
import type { EditorInstance, EditorModule, EditorMountContext, HostAPI } from "../core/types";
import { getLocale, t } from "../i18n";
import { fileName } from "./pim/handoff";
import { ensureStyles } from "./pim/style";
import { askText, formDialog, listDialog, messageDialog } from "./ui/dialogs";
import { el, injectStyle } from "./ui/dom";
import { addBackup, listBackups } from "./vault/backups";
import { useWorker } from "./vault/kdf";

type Bytes = Uint8Array<ArrayBuffer>;
const own = (b: Uint8Array): Bytes => new Uint8Array(b) as Bytes;

const LOCK_AFTER = 5 * 60_000;
const CLEAR_SECONDS = 30;
const PAGE = 200;
const DOTS = "••••••••";

function styles(): void {
  ensureStyles();
  injectStyle("omnitext-vault-style", `
    .ot-vault-open { margin:auto; width:min(380px, 92%); display:flex; flex-direction:column; gap:12px; padding:20px 0; }
    .ot-vault-open h2 { margin:0; font-size:20px; }
    .ot-vault-open label { display:flex; flex-direction:column; gap:4px; font-size:12px; color:var(--muted); }
    .ot-pim button.primary { background:var(--accent); color:var(--accent-fg); border-color:var(--accent); }
    .ot-vault-mono { font-family:ui-monospace, SFMono-Regular, Menlo, Consolas, monospace !important; }
    .ot-vault-code { font:600 22px ui-monospace, Menlo, Consolas, monospace; letter-spacing:.08em; margin:0; flex:1; }
    .ot-pim-tools select { flex:1 1 100%; }
    .ot-pim-field > .ot-pim-row > input { flex:1; width:auto; }
    @media (max-width:600px) { .ot-pim-field > .ot-pim-row:has(> input.ot-vault-mono) { flex-wrap:wrap; }
      .ot-pim-field > .ot-pim-row > input.ot-vault-mono { flex:1 1 100%; } }
    .ot-vault-say { position:absolute; left:50%; bottom:16px; transform:translateX(-50%); z-index:30; padding:9px 14px; border-radius:9px;
      background:var(--text); color:var(--bg); max-width:90%; }
  `);
}

class VaultInstance implements EditorInstance {
  private root: HTMLElement | null = null;
  private vault: Vault | null = null;
  /** The vault encrypted: what is written while it is locked. */
  private bytes: Bytes = new Uint8Array(0);
  /** The file as last seen on disk. */
  private disk: Bytes = new Uint8Array(0);
  private name = "vault.kdbx";
  private changed: () => void = () => {};
  private rev = 0;
  private writtenRev = 0;
  private split = el("div", "ot-pim-split");
  private list = el("div", "ot-pim-list");
  private main = el("div", "ot-pim-main");
  private search = el("input");
  private groupSel = el("select");
  private group: El | null = null;
  private current: El | null = null;
  private session = {};
  private shown = PAGE;
  private buttons = new Map<El, HTMLButtonElement>();
  private lastSeen = Date.now();
  private tick = 0;
  private locking = false;
  private codeTick: (() => void) | null = null;
  private sub: { dispose(): void } | null = null;

  constructor(private host: HostAPI) {}

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    styles();
    useWorker();
    this.changed = ctx.onChange;
    this.bytes = own(ctx.bytes ?? new Uint8Array(0));
    this.disk = this.bytes;
    this.name = ctx.filename ?? "vault.kdbx";
    const root = el("div", "ot-pim");
    this.root = root;
    container.appendChild(root);
    const side = el("div", "ot-pim-side");
    const tools = el("div", "ot-pim-tools");
    this.search.type = "search";
    this.search.autocomplete = "off";
    this.search.placeholder = t("pim.search");
    this.search.setAttribute("aria-label", t("pim.search"));
    this.search.addEventListener("input", () => {
      this.shown = PAGE;
      this.drawList();
    });
    this.groupSel.setAttribute("aria-label", t("vault.group"));
    this.groupSel.addEventListener("change", () => {
      this.group = this.groupSel.value ? (this.groupById(this.groupSel.value) ?? null) : null;
      this.shown = PAGE;
      this.drawList();
    });
    const more = this.button(t("vault.manage"), () => void this.manage());
    tools.append(this.search, this.groupSel, this.button(t("vault.newEntry"), () => this.add()), more, this.button(t("vault.lock"), () => void this.lock()));
    side.append(tools, this.list);
    this.split.append(side, this.main);
    for (const ev of ["pointerdown", "keydown", "wheel"]) root.addEventListener(ev, () => (this.lastSeen = Date.now()), { passive: true });
    this.tick = window.setInterval(() => {
      this.codeTick?.();
      if (this.vault && Date.now() - this.lastSeen > LOCK_AFTER) void this.lock();
    }, 1000);
    // Back after a long sleep: lock before anything is seen.
    document.addEventListener("visibilitychange", this.onVisible);
    this.sub = this.host.events?.on?.("documentSaved", () => {
      // Edited while the save ran: still unsaved.
      if (this.rev !== this.writtenRev) this.changed();
    }) ?? null;
    void setSecure(true);
    this.drawOpen();
  }

  private onVisible = (): void => {
    if (!document.hidden && this.vault && Date.now() - this.lastSeen > LOCK_AFTER) void this.lock();
  };

  private button(label: string, run: () => void, cls = ""): HTMLButtonElement {
    const b = el("button", cls, label);
    b.type = "button";
    b.addEventListener("click", run);
    return b;
  }

  private say(text: string): void {
    this.root?.querySelector(".ot-vault-say")?.remove();
    const s = el("div", "ot-vault-say", text);
    s.setAttribute("role", "status");
    this.root?.append(s);
    setTimeout(() => s.remove(), 3500);
  }

  private async tell(message: string, cancel = false): Promise<boolean> {
    if (!this.root) return false;
    return messageDialog(this.root, { title: t("vault.title"), message, ok: t("pim.ok"), ...(cancel ? { cancel: t("pim.cancel") } : {}) });
  }

  private problem(e: unknown): string {
    const code = e instanceof VaultError ? e.code : "other";
    const key = { "wrong-key": "vault.wrongKey", damaged: "vault.damaged", "not-kdbx": "vault.damaged", unsupported: "vault.unsupported", "too-costly": "vault.tooCostly", "bad-key-file": "vault.badKeyFile", "save-check": "vault.saveCheck", other: "vault.failed" }[code];
    return t(key);
  }

  // --- opening and locking ---

  private drawOpen(): void {
    const root = this.root!;
    const create = !this.bytes.length;
    const form = el("form", "ot-vault-open");
    const pw = el("input");
    pw.type = "password";
    // Not a web login: the browser must not offer to store the password of the vault.
    pw.autocomplete = create ? "new-password" : "off";
    const again = el("input");
    again.type = "password";
    again.autocomplete = "new-password";
    const key = el("input");
    key.type = "file";
    const field = (label: string, input: HTMLElement): HTMLElement => {
      const l = el("label");
      l.append(el("span", "", label), input);
      return l;
    };
    const go = this.button(t(create ? "vault.create" : "vault.unlock"), () => {}, "primary");
    go.type = "submit";
    const msg = el("p", "ot-pim-note warn");
    msg.setAttribute("role", "alert");
    form.append(el("h2", "", t("vault.title")), field(t("vault.password"), pw));
    if (create) form.append(field(t("vault.passwordAgain"), again));
    const opt = el("details");
    opt.append(el("summary", "", t("vault.useKeyFile")), field(t("vault.keyFile"), key));
    form.append(opt, go, msg, el("p", "ot-pim-note", t("vault.beta")));
    if (create) form.append(el("p", "ot-pim-note", t("vault.noRecovery")));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (go.disabled) return;
      if (create && pw.value !== again.value) {
        msg.textContent = t("vault.notSame");
        return;
      }
      if (create && !pw.value) {
        msg.textContent = t("vault.needPassword");
        return;
      }
      go.disabled = true;
      msg.textContent = t("vault.opening");
      void (async () => {
        try {
          const keyFile = key.files?.[0] ? own(new Uint8Array(await key.files[0].arrayBuffer())) : null;
          const cred = { password: pw.value === "" && keyFile ? null : pw.value, keyFile };
          const v = create ? await Vault.create(t("vault.title"), cred) : await Vault.open(this.bytes, cred);
          if (this.root !== root) return;
          if (v.needsUpgrade) {
            if (!(await this.tell(t("vault.upgrade"), true)) || this.root !== root) {
              go.disabled = false;
              msg.textContent = "";
              return;
            }
            v.upgrade();
          }
          const upgraded = this.bytes.length > 0 && v.file.strong === null;
          this.vault = v;
          this.lastSeen = Date.now();
          this.current = null;
          this.group = null;
          form.remove();
          root.append(this.split);
          this.drawAll();
          if (create || upgraded) this.touched();
        } catch (x) {
          msg.textContent = this.problem(x);
          go.disabled = false;
          pw.select();
        }
      })();
    });
    root.replaceChildren(form);
    pw.focus({ preventScroll: true });
  }

  private async lock(): Promise<void> {
    if (!this.vault || this.locking) return;
    this.locking = true;
    try {
      const v = this.vault;
      let bytes: Bytes;
      let rev: number;
      do {
        rev = this.rev;
        bytes = await v.save();
      } while (rev !== this.rev);
      if (!this.root || this.vault !== v) return;
      this.bytes = bytes;
      this.vault = null;
      this.current = this.group = null;
      this.codeTick = null;
      this.buttons.clear();
      this.search.value = "";
      this.list.replaceChildren();
      this.main.replaceChildren();
      this.groupSel.replaceChildren();
      for (const d of this.root.querySelectorAll(".ot-pcd")) d.remove();
      this.drawOpen();
    } catch (e) {
      this.say(this.problem(e));
    } finally {
      this.locking = false;
    }
  }

  private touched(): void {
    this.rev++;
    this.changed();
  }

  // --- the list ---

  private groupById(id: string): El | undefined {
    for (const { group } of this.vault!.allGroups()) if (uuidOf(group) === id) return group;
    return undefined;
  }

  private nameOf(g: El): string {
    return textOf(child(g, "Name")) || t("pim.untitled");
  }

  private title(e: El): string {
    return this.vault!.field(e, "Title") || this.vault!.field(e, "URL") || t("pim.untitled");
  }

  private drawAll(): void {
    this.drawGroups();
    this.drawList();
    this.drawForm();
    this.split.classList.remove("open");
  }

  private drawGroups(): void {
    const v = this.vault!;
    this.groupSel.replaceChildren(new Option(t("vault.allGroups"), ""));
    const depth = new Map<El, number>();
    for (const { group, parent } of v.allGroups()) {
      const d = parent ? (depth.get(parent) ?? 0) + 1 : 0;
      depth.set(group, d);
      this.groupSel.add(new Option("  ".repeat(d) + this.nameOf(group), uuidOf(group)));
    }
    this.groupSel.value = this.group ? uuidOf(this.group) : "";
  }

  private found(): El[] {
    const v = this.vault!;
    const q = this.search.value.trim().toLocaleLowerCase();
    const bin = v.recycleBin();
    const binned = new Set(bin ? [...v.allEntries()].filter(({ entry }) => this.inside(entry, bin)).map((x) => x.entry) : []);
    const pool = this.group ? v.entries(this.group) : [...v.allEntries()].map((x) => x.entry).filter((e) => !binned.has(e));
    // Passwords and protected fields are not searched.
    const hit = (e: El): boolean => !q || v.fieldNames(e).some((n) => !v.fieldProtected(e, n) && n !== "Password" && v.field(e, n).toLocaleLowerCase().includes(q)) || v.tags(e).some((x) => x.toLocaleLowerCase().includes(q));
    const order = new Intl.Collator(getLocale(), { numeric: true });
    return pool.filter(hit).map((e) => [e, this.title(e)] as const).sort((a, b) => order.compare(a[1], b[1])).map((x) => x[0]);
  }

  private inside(e: El, g: El): boolean {
    return this.vault!.entries(g).includes(e) || this.vault!.groups(g).some((c) => this.inside(e, c));
  }

  private drawList(): void {
    const found = this.found();
    this.buttons.clear();
    this.list.replaceChildren();
    for (const e of found.slice(0, this.shown)) {
      const b = this.button("", () => this.select(e, true), "ot-pim-item");
      b.append(el("b"), el("small"));
      this.buttons.set(e, b);
      this.drawItem(e);
      this.list.append(b);
    }
    if (!found.length) this.list.append(el("div", "ot-pim-msg", this.search.value.trim() ? t("pim.noMatch") : t("pim.empty")));
    if (found.length > this.shown) this.list.append(this.button(t("pim.more", { n: found.length - this.shown }), () => {
      this.shown += PAGE;
      this.drawList();
    }));
  }

  private drawItem(e: El): void {
    const b = this.buttons.get(e);
    if (!b) return;
    b.children[0]!.textContent = this.title(e);
    b.children[1]!.textContent = this.vault!.field(e, "UserName") || this.vault!.field(e, "URL");
    if (e === this.current) b.setAttribute("aria-current", "true");
    else b.removeAttribute("aria-current");
  }

  private select(e: El | null, open: boolean): void {
    const before = this.current;
    this.current = e;
    this.session = {};
    if (before) this.drawItem(before);
    if (e) this.drawItem(e);
    this.split.classList.toggle("open", open && !!e);
    this.drawForm();
    this.main.scrollTop = 0;
  }

  private add(): void {
    const v = this.vault!;
    const bin = v.recycleBin();
    const to = this.group && this.group !== bin ? this.group : v.rootGroup();
    const e = v.addEntry(to);
    this.search.value = "";
    this.select(e, true);
    v.setField(e, "Password", generate(), { session: this.session });
    this.touched();
    this.shown = Math.max(this.shown, this.found().length);
    this.drawList();
    this.drawForm();
    this.main.querySelector<HTMLElement>("[data-first]")?.focus();
  }

  // --- one entry ---

  private set(e: El, name: string, value: string): void {
    this.vault!.setField(e, name, value, { session: this.session });
    this.touched();
    this.drawItem(e);
  }

  private copyButton(get: () => string): HTMLButtonElement {
    return this.button(t("vault.copy"), () => {
      copySecret(get(), CLEAR_SECONDS).then(() => this.say(t("vault.copied", { n: CLEAR_SECONDS })), () => this.say(t("vault.failed")));
    });
  }

  private plain(form: HTMLElement, e: El, name: string, label: string, o: { multi?: boolean; first?: boolean; link?: boolean } = {}): void {
    const v = this.vault!;
    const f = el("div", "ot-pim-field");
    const row = el("div", "ot-pim-row");
    const input = o.multi ? el("textarea") : el("input");
    input.value = v.field(e, name);
    input.autocomplete = "off";
    input.setAttribute("aria-label", label);
    if (o.first) input.dataset.first = "1";
    input.addEventListener("input", () => this.set(e, name, input.value));
    row.append(input);
    if (!o.multi && !o.first) row.append(this.copyButton(() => input.value));
    if (o.link) row.append(this.button(t("vault.openSite"), () => {
      const url = input.value.trim();
      openExternal(/^https?:/i.test(url) ? url : `https://${url}`);
    }));
    f.append(el("span", "", label), row);
    form.append(f);
  }

  private hidden(form: HTMLElement, e: El, name: string, label: string, custom: boolean): void {
    const v = this.vault!;
    const f = el("div", "ot-pim-field");
    const row = el("div", "ot-pim-row");
    const input = el("input", "ot-vault-mono");
    input.type = "password";
    input.autocomplete = "new-password";
    input.spellcheck = false;
    input.value = v.field(e, name);
    input.setAttribute("aria-label", label);
    input.addEventListener("input", () => this.set(e, name, input.value));
    const eye = this.button(t("vault.show"), () => {
      input.type = input.type === "password" ? "text" : "password";
      eye.textContent = t(input.type === "password" ? "vault.show" : "vault.hide");
    });
    row.append(input, eye, this.copyButton(() => input.value));
    if (name === "Password") row.append(this.button(t("vault.generate"), () => void this.generate(e)));
    if (custom) row.append(this.removeField(e, name));
    f.append(el("span", "", label), row);
    form.append(f);
  }

  private removeField(e: El, name: string): HTMLButtonElement {
    const b = this.button("×", () => {
      this.vault!.removeField(e, name);
      this.touched();
      this.drawForm();
    });
    b.setAttribute("aria-label", `${t("pim.remove")}: ${name}`);
    return b;
  }

  private async generate(e: El): Promise<void> {
    const r = await formDialog(this.root!, {
      title: t("vault.generate"), ok: t("vault.generate"), cancel: t("pim.cancel"),
      fields: [
        { key: "length", label: t("vault.length"), kind: "number", value: passwordOptions.length, min: 4, max: 128 },
        { key: "upper", label: "A-Z", kind: "check", value: true }, { key: "lower", label: "a-z", kind: "check", value: true },
        { key: "digits", label: "0-9", kind: "check", value: true }, { key: "symbols", label: "!#$%", kind: "check", value: true },
      ],
    });
    if (!r || this.current !== e || !this.vault) return;
    this.set(e, "Password", generate({ length: Math.min(128, Math.max(4, Number(r.length) || 20)), upper: !!r.upper, lower: !!r.lower, digits: !!r.digits, symbols: !!r.symbols }));
    this.drawForm();
  }

  private drawForm(): void {
    this.codeTick = null;
    this.main.replaceChildren();
    const e = this.current;
    const v = this.vault;
    if (!e || !v) {
      if (v) this.main.append(el("div", "ot-pim-msg", t("pim.choose")));
      return;
    }
    const form = el("div", "ot-pim-form");
    const bar = el("div", "ot-pim-bar");
    bar.append(this.button(t("pim.back"), () => this.back(), "ot-pim-back"), this.button(t("vault.move"), () => void this.move(e)), this.button(t("pim.delete"), () => void this.remove(e), "danger"));
    form.append(bar);
    this.plain(form, e, "Title", t("pim.title"), { first: true });
    this.plain(form, e, "UserName", t("vault.user"));
    this.hidden(form, e, "Password", t("vault.password"), false);
    this.code(form, e);
    this.plain(form, e, "URL", t("pim.website"), { link: true });
    for (const n of v.fieldNames(e)) {
      if ((STANDARD as readonly string[]).includes(n)) continue;
      if (v.fieldProtected(e, n) || n === "otp") this.hidden(form, e, n, n, true);
      else {
        this.plain(form, e, n, n);
        form.lastElementChild!.querySelector(".ot-pim-row")!.append(this.removeField(e, n));
      }
    }
    const add = el("div", "ot-pim-row");
    add.append(this.button(`+ ${t("vault.field")}`, () => void this.addField(e)), this.button(`+ ${t("vault.code")}`, () => void this.addCode(e)));
    form.append(add);
    this.plain(form, e, "Notes", t("pim.notes"), { multi: true });
    const tags = el("label");
    const ti = el("input");
    ti.value = v.tags(e).join(", ");
    ti.addEventListener("change", () => {
      v.setTags(e, ti.value.split(/[,;]/).map((s) => s.trim()).filter(Boolean));
      this.touched();
    });
    tags.append(el("span", "", t("vault.tags")), ti);
    const exp = el("label");
    const ei = el("input");
    ei.type = "date";
    const x = v.expiry(e);
    if (x) {
      const d = new Date(x);
      ei.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }
    ei.addEventListener("change", () => {
      if (ei.value && !/^[1-9]\d{3}-/.test(ei.value)) return;
      v.setExpiry(e, ei.value ? new Date(`${ei.value}T00:00`).getTime() : null);
      this.touched();
    });
    exp.append(el("span", "", x && x < Date.now() ? t("vault.expired") : t("vault.expires")), ei);
    const grid = el("div", "ot-pim-grid");
    grid.append(tags, exp);
    form.append(grid);
    this.files(form, e);
    this.history(form, e);
    this.main.append(form);
  }

  private code(form: HTMLElement, e: El): void {
    const s = parseOtp((n) => this.vault!.field(e, n));
    if (!s) return;
    const f = el("div", "ot-pim-field");
    const row = el("div", "ot-pim-row");
    const out = el("p", "ot-vault-code");
    const left = el("p", "ot-pim-note");
    let now = "";
    const draw = (): void => void totp(s).then((c) => {
      now = c.code;
      out.textContent = c.code.length === 6 ? `${c.code.slice(0, 3)} ${c.code.slice(3)}` : c.code;
      left.textContent = t("vault.secondsLeft", { n: c.left });
    }, () => undefined);
    draw();
    this.codeTick = draw;
    row.append(out, left, this.copyButton(() => now));
    f.append(el("span", "", t("vault.code")), row);
    form.append(f);
  }

  private async addField(e: El): Promise<void> {
    const r = await formDialog(this.root!, {
      title: t("vault.field"), ok: t("pim.ok"), cancel: t("pim.cancel"),
      fields: [{ key: "name", label: t("vault.fieldName"), kind: "text" }, { key: "hide", label: t("vault.fieldHidden"), kind: "check", value: true }],
      validate: (x) => (!String(x.name).trim() ? t("vault.fieldName") : this.vault?.fieldNames(e).includes(String(x.name).trim()) ? t("vault.fieldExists") : null),
    });
    if (!r || this.current !== e || !this.vault) return;
    this.vault.setField(e, String(r.name).trim(), "", { protect: !!r.hide, session: this.session });
    this.touched();
    this.drawForm();
  }

  private async addCode(e: El): Promise<void> {
    const s = await askText(this.root!, { title: t("vault.code"), label: t("vault.codeSecret"), ok: t("pim.ok"), cancel: t("pim.cancel") });
    if (!s || this.current !== e || !this.vault) return;
    const otp = /^otpauth:/i.test(s.trim()) ? s.trim() : `otpauth://totp/${encodeURIComponent(this.title(e))}?secret=${s.replace(/[\s-]/g, "")}&period=30&digits=6`;
    if (!parseOtp((n) => (n === "otp" ? otp : ""))) return void this.tell(t("vault.codeBad"));
    this.vault.setField(e, "otp", otp, { protect: true, session: this.session });
    this.touched();
    this.drawForm();
  }

  private files(form: HTMLElement, e: El): void {
    const v = this.vault!;
    const f = el("div", "ot-pim-field");
    f.append(el("span", "", t("vault.files")));
    for (const a of v.attachments(e)) {
      const row = el("div", "ot-pim-row");
      const del = this.button("×", () => {
        v.detach(e, a.name);
        this.touched();
        this.drawForm();
      });
      del.setAttribute("aria-label", `${t("pim.remove")}: ${a.name}`);
      row.append(el("p", "ot-pim-note grow", a.name), this.button(t("vault.saveFile"), () => {
        saveFile(a.data, fileName(a.name, ""), "application/octet-stream").catch(() => this.say(t("vault.failed")));
      }), del);
      f.append(row);
    }
    const pick = el("input");
    pick.type = "file";
    pick.hidden = true;
    pick.addEventListener("change", () => void (async () => {
      const file = pick.files?.[0];
      if (!file) return;
      if (file.size > 20 * 2 ** 20) return void this.tell(t("vault.fileBig"));
      const data = own(new Uint8Array(await file.arrayBuffer()));
      if (this.vault !== v || this.current !== e) return;
      v.attach(e, file.name, data);
      this.touched();
      this.drawForm();
    })());
    const row = el("div", "ot-pim-row");
    row.append(pick, this.button(`+ ${t("vault.file")}`, () => pick.click()));
    f.append(row);
    form.append(f);
  }

  private history(form: HTMLElement, e: El): void {
    const v = this.vault!;
    const items = v.history(e);
    if (!items.length) return;
    const d = el("details");
    d.append(el("summary", "", `${t("vault.history")} (${items.length})`));
    for (const old of [...items].reverse()) {
      const row = el("div", "ot-pim-row");
      const when = new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium", timeStyle: "short" }).format(timeOf(old, "LastModificationTime"));
      const pw = el("p", "ot-pim-note ot-vault-mono grow", DOTS);
      const eye = this.button(t("vault.show"), () => {
        const show = pw.textContent === DOTS;
        pw.textContent = show ? v.field(old, "Password") : DOTS;
        eye.textContent = t(show ? "vault.hide" : "vault.show");
      });
      const info = el("div", "grow");
      info.append(el("p", "ot-pim-note", [when, v.field(old, "Title"), v.field(old, "UserName")].filter(Boolean).join(" · ")), pw);
      row.append(info, eye, this.copyButton(() => v.field(old, "Password")), this.button(t("vault.restore"), () => {
        v.restore(e, old);
        this.touched();
        this.drawItem(e);
        this.drawForm();
      }));
      d.append(row);
    }
    form.append(d);
  }

  private async move(e: El): Promise<void> {
    const v = this.vault!;
    const options: [string, string][] = [...v.allGroups()].map(({ group }) => [uuidOf(group), this.nameOf(group)]);
    const from = v.parentOf(e);
    const r = await formDialog(this.root!, { title: t("vault.move"), ok: t("pim.ok"), cancel: t("pim.cancel"), fields: [{ key: "to", label: t("vault.group"), kind: "select", options, value: from ? uuidOf(from) : "" }] });
    const to = r && this.vault === v ? this.groupById(String(r.to)) : undefined;
    if (!to) return;
    v.move(e, to);
    this.touched();
    this.drawList();
  }

  private async remove(x: El): Promise<void> {
    const v = this.vault!;
    const bin = v.recycleBin();
    const gone = bin ? x === bin || this.within(x, bin) : textOf(child(v.meta(), "RecycleBinEnabled")).toLowerCase() !== "true";
    const name = x.name === "Entry" ? this.title(x) : this.nameOf(x);
    if (!(await this.tell(gone ? t("vault.deleteForGood", { name }) : t("pim.deleteAsk", { name }), true)) || this.vault !== v) return;
    v.remove(x);
    this.touched();
    this.current = null;
    this.group = null;
    this.drawAll();
  }

  private within(x: El, g: El): boolean {
    return v_kids(this.vault!, g).some((k) => k === x || (k.name === "Group" && this.within(x, k)));
  }

  // --- the vault as a whole ---

  private async manage(): Promise<void> {
    const v = this.vault!;
    const g = this.group;
    const isRoot = !g || g === v.rootGroup();
    const choice = await formDialog(this.root!, {
      title: t("vault.manage"), ok: t("pim.ok"), cancel: t("pim.cancel"),
      fields: [{ key: "what", label: g ? this.nameOf(g) : t("vault.allGroups"), kind: "select", options: [
        ["group", t("vault.newGroup")], ...(isRoot ? [] : [["rename", t("vault.renameGroup")], ["drop", t("vault.deleteGroup")]] as [string, string][]),
        ["key", t("vault.changePassword")], ["backups", t("vault.backups")], ["copy", t("vault.saveCopy")], ["merge", t("vault.mergeFile")],
      ] }],
    });
    if (!choice || this.vault !== v) return;
    switch (choice.what) {
      case "group":
      case "rename": {
        const n = await askText(this.root!, { title: t(choice.what === "group" ? "vault.newGroup" : "vault.renameGroup"), label: t("vault.group"), ok: t("pim.ok"), cancel: t("pim.cancel"), ...(choice.what === "rename" ? { value: this.nameOf(g!) } : {}) });
        if (!n?.trim() || this.vault !== v) return;
        if (choice.what === "rename") v.renameGroup(g!, n.trim());
        else this.group = v.addGroup(g ?? v.rootGroup(), n.trim());
        this.touched();
        this.drawGroups();
        this.drawList();
        return;
      }
      case "drop": return this.remove(g!);
      case "key": return this.changeKey(v);
      case "copy": {
        const bytes = await v.save();
        await saveFile(bytes, this.name, "application/x-keepass2").catch(() => this.say(t("vault.failed")));
        return;
      }
      case "backups":
        return listDialog(this.root!, { title: t("vault.backups"), close: t("pim.ok"), empty: t("pim.empty"), extra: [], load: async () => (await listBackups(this.name)).map((b) => ({
          label: new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium", timeStyle: "short" }).format(b.at),
          actions: [{ label: t("vault.saveFile"), run: () => saveFile(b.bytes, this.name.replace(/(\.kdbx)?$/i, `-${new Date(b.at).toISOString().slice(0, 10)}.kdbx`), "application/x-keepass2").then(() => undefined) }],
        })) });
      case "merge": {
        const pick = el("input");
        pick.type = "file";
        pick.accept = ".kdbx";
        pick.addEventListener("change", () => void (async () => {
          const file = pick.files?.[0];
          if (!file || this.vault !== v) return;
          if (await this.mergeBytes(v, own(new Uint8Array(await file.arrayBuffer())))) this.say(t("vault.merged"));
        })());
        pick.click();
      }
    }
  }

  private async changeKey(v: Vault): Promise<void> {
    const r = await formDialog(this.root!, {
      title: t("vault.changePassword"), ok: t("pim.ok"), cancel: t("pim.cancel"), note: `${t("vault.changeNote")} ${t("vault.noRecovery")}`,
      fields: [{ key: "a", label: t("vault.password"), kind: "password" }, { key: "b", label: t("vault.passwordAgain"), kind: "password" }, { key: "key", label: t("vault.keyFile"), kind: "file" }],
      validate: (x) => (x.a !== x.b ? t("vault.notSame") : !x.a && !x.key ? t("vault.needPassword") : null),
    });
    if (!r || this.vault !== v) return;
    const keyFile = r.key instanceof File ? own(new Uint8Array(await r.key.arrayBuffer())) : null;
    await v.changeKey({ password: r.a === "" && keyFile ? null : String(r.a), keyFile });
    this.touched();
  }

  private async mergeBytes(v: Vault, bytes: Bytes): Promise<boolean> {
    try {
      v.merge(await v.openCopy(bytes));
    } catch (e) {
      await this.tell(e instanceof VaultError && e.code === "wrong-key" ? t("vault.otherPassword") : this.problem(e));
      return false;
    }
    if (this.vault !== v) return false;
    this.touched();
    // The form may show an entry that changed or went.
    const id = this.current && uuidOf(this.current);
    const gid = this.group && uuidOf(this.group);
    this.current = id ? ([...v.allEntries()].map((x) => x.entry).find((e) => uuidOf(e) === id) ?? null) : null;
    this.group = gid ? (this.groupById(gid) ?? null) : null;
    this.session = {};
    this.drawGroups();
    this.drawList();
    this.drawForm();
    return true;
  }

  // --- the host ---

  async takeDisk(disk: Uint8Array): Promise<boolean> {
    const now = own(disk);
    const same = now.length === this.disk.length && now.every((x, i) => x === this.disk[i]);
    if (!same) {
      if (!this.vault) {
        await this.tell(t("vault.unlockToMerge"));
        return false;
      }
      if (!(await this.mergeBytes(this.vault, now))) return false;
      this.disk = now;
      this.say(t("vault.merged"));
    }
    try {
      await addBackup(this.name, now);
    } catch {
      if (!(await this.tell(t("vault.noBackup"), true))) return false;
    }
    return true;
  }

  savedToDisk(bytes: Uint8Array): void {
    this.disk = own(bytes);
  }

  getText(): string {
    return "";
  }

  getBytes(): Uint8Array | Promise<Uint8Array> | undefined {
    const rev = this.rev;
    if (!this.vault) {
      this.writtenRev = rev;
      return this.bytes.length ? this.bytes : undefined;
    }
    return this.vault.save().then((bytes) => {
      this.writtenRev = rev;
      return bytes;
    });
  }

  back(): boolean {
    if (!this.split.classList.contains("open") || getComputedStyle(this.split.firstElementChild!).display !== "none") return false;
    this.drawList();
    this.select(this.current, false);
    return true;
  }

  selection(): unknown {
    return null;
  }
  focus(): void {}

  dispose(): void {
    clearInterval(this.tick);
    document.removeEventListener("visibilitychange", this.onVisible);
    this.sub?.dispose();
    void setSecure(false);
    this.vault = null;
    this.current = this.group = null;
    this.codeTick = null;
    this.root?.remove();
    this.root = null;
  }
}

const v_kids = (v: Vault, g: El): El[] => [...v.entries(g), ...v.groups(g)];

export const vaultEditor: EditorModule = {
  create: (host) => new VaultInstance(host),
};
