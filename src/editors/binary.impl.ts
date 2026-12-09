import type { EditorInstance, EditorModule, EditorMountContext, HostAPI } from "../core/types";
import { extensionOf, formatRequestUrl, readFailureUrl } from "../core/links";
import { t } from "../i18n";
import { injectStyle } from "./ui/dom";
import { whatsappBackup, type WhatsAppBackupInfo } from "../formats/whatsapp-backup";
import { Crypt15Error, decryptCrypt15, needsServerKey, parseCrypt15Headers, parseRootKey, type Crypt15Stage } from "../formats/whatsapp-crypt15";

// Read-only fallback for files Omnitext can't open as text or a known binary type: shows
// size + MIME, a hex dump of the first chunk, and a Download/Share button (so nothing ever
// fails to open). Hidden Save (read-only).
//
// Landing here is the one moment the app knows it fell short, so it is also where it asks
// what the file was. The ask is a link to a prefilled issue, carrying the extension and the
// MIME guess and nothing else; see core/links.

const STYLE_ID = "omnitext-binary-style";
const HEX_LIMIT = 4096; // bytes shown in the dump
const DISMISS_KEY = "omnitext:formatAskDismissed";

// Dismissal is remembered per extension: saying "not this one" about .foo should not also
// silence the question for the next unknown type, which is a different thing to learn.
function dismissed(): string[] {
  try {
    const raw = localStorage.getItem(DISMISS_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

function dismiss(ext: string): void {
  try {
    const all = dismissed();
    if (!all.includes(ext)) localStorage.setItem(DISMISS_KEY, JSON.stringify([...all, ext]));
  } catch {
    /* storage unavailable; the box simply comes back next time */
  }
}

function ensureStyles(): void {
  injectStyle(STYLE_ID, `
    .ot-bin { height:100%; overflow:auto; background:var(--canvas); color:var(--text);
      font:13px/1.5 system-ui, -apple-system, sans-serif; }
    .ot-bin-head { display:flex; align-items:center; gap:12px; flex-wrap:wrap;
      padding:12px 16px; border-bottom:1px solid var(--border); color:var(--muted); }
    .ot-bin-btn { font:inherit; font-size:12px; padding:4px 12px; border:1px solid var(--border);
      border-radius:6px; background:var(--surface); color:var(--text); cursor:pointer; }
    .ot-bin-btn:hover { border-color:var(--accent); }
    .ot-bin-primary { background:var(--accent); border-color:var(--accent); color:#fff; }
    .ot-bin-hint { margin:12px 16px 0; padding:8px 12px; border-left:3px solid var(--accent);
      background:var(--surface); color:var(--text); font-size:12px; }
    .ot-bin-card { margin:12px 16px 0; padding:12px 14px; border:1px solid var(--border);
      border-left:3px solid var(--accent); border-radius:8px; background:var(--surface); color:var(--text); }
    .ot-bin-card h2 { margin:0 0 6px; font-size:15px; }
    .ot-bin-card p { margin:0 0 6px; }
    .ot-bin-card dl { display:grid; grid-template-columns:max-content 1fr; gap:2px 12px; margin:8px 0; }
    .ot-bin-card dt { color:var(--muted); }
    .ot-bin-card dd { margin:0; overflow-wrap:anywhere; }
    .ot-bin-card code { font:12px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .ot-bin-card .ot-bin-card-note { margin:0; color:var(--muted); font-size:12px; }
    .ot-bin-unlock { margin:10px 0; display:flex; flex-direction:column; gap:6px; }
    .ot-bin-unlock label { font-weight:600; }
    .ot-bin-unlock-row { display:flex; gap:8px; flex-wrap:wrap; }
    .ot-bin-unlock input { flex:1 1 22em; min-width:0; font:12px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      padding:5px 8px; border:1px solid var(--border); border-radius:6px; background:var(--canvas); color:var(--text); }
    .ot-bin-unlock input[aria-invalid="true"] { border-color:#e5534b; }
    .ot-bin-card .ot-bin-unlock-hint { margin:0; color:var(--muted); font-size:12px; }
    .ot-bin-card .ot-bin-unlock-status { margin:0; min-height:1.5em; font-size:12px; }
    .ot-bin-unlock-status.is-error { color:#e5534b; }
    .ot-bin-hex { margin:0; padding:12px 16px; white-space:pre; overflow:auto;
      font:12px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color:var(--text); }
    .ot-bin-note { padding:0 16px 16px; color:var(--muted); font-size:12px; }
    /* Sticky, because the dump above it can run to thousands of lines and a box only
       reachable by scrolling past all of them would never be read. */
    .ot-bin-ask { position:sticky; bottom:0; margin:0 16px 16px; padding:12px 14px;
      border:1px solid var(--border); border-radius:8px; background:var(--surface);
      box-shadow:0 2px 12px rgba(0,0,0,.18); display:flex; align-items:flex-start; gap:12px; }
    a.ot-bin-btn { display:inline-block; text-decoration:none; }
    .ot-bin-ask-body { flex:1 1 auto; min-width:0; }
    .ot-bin-ask p { margin:0 0 4px; }
    .ot-bin-ask .ot-bin-ask-hint { color:var(--muted); font-size:12px; margin:0 0 10px; }
    .ot-bin-ask-close { flex:0 0 auto; width:26px; height:26px; line-height:1; padding:0;
      border:0; border-radius:6px; background:transparent; color:var(--muted); font-size:16px;
      cursor:pointer; }
    .ot-bin-ask-close:hover { background:var(--chrome); color:var(--text); }
  `);
}

/** At least 90% of the first 8 KB, NULs aside, decodes as readable UTF-8 text. */
export function mostlyText(bytes: Uint8Array): boolean {
  const sample = new TextDecoder("utf-8").decode(bytes.subarray(0, 8192));
  let content = 0;
  let text = 0;
  for (const ch of sample) {
    if (ch === "\0") continue;
    content++;
    const c = ch.codePointAt(0)!;
    // U+FFFD is what invalid bytes decode to: compressed data is full of it.
    if (c === 9 || c === 10 || c === 13 || (c >= 32 && c !== 127 && c !== 0xfffd)) text++;
  }
  return content >= 16 && text / content >= 0.9;
}

const fmtSize = (n: number): string =>
  n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;

function hexDump(bytes: Uint8Array, limit: number): string {
  const n = Math.min(bytes.length, limit);
  const lines: string[] = [];
  for (let off = 0; off < n; off += 16) {
    const row = bytes.subarray(off, Math.min(off + 16, n));
    let hex = "";
    let ascii = "";
    for (let i = 0; i < 16; i++) {
      hex += i < row.length ? row[i]!.toString(16).padStart(2, "0") + " " : "   ";
      if (i === 7) hex += " ";
      const c = row[i];
      ascii += c === undefined ? "" : c >= 0x20 && c < 0x7f ? String.fromCharCode(c) : ".";
    }
    lines.push(`${off.toString(16).padStart(8, "0")}  ${hex} |${ascii}|`);
  }
  return lines.join("\n");
}

const PEEK = 16; // bytes in the card's hex peek

const KIND_TEXT: Record<NonNullable<WhatsAppBackupInfo["kind"]>, () => string> = {
  messages: () => t("binary.wa.messages"),
  contacts: () => t("binary.wa.contacts"),
  backupSettings: () => t("binary.wa.backupSettings"),
  stickers: () => t("binary.wa.stickers"),
  chatSettings: () => t("binary.wa.chatSettings"),
};

const LARGE = 100 * 1048576; // past this, warn about memory before unlocking

const ERROR_TEXT: Record<Crypt15Error["code"], () => string> = {
  badKey: () => t("binary.wa.badKey"),
  header: () => t("binary.wa.badHeader"),
  serverKey: () => t("binary.wa.serverKey"),
  wrongKey: () => t("binary.wa.wrongKey"),
  payload: () => t("binary.wa.badPayload"),
  memory: () => t("binary.wa.memory"),
};

const STAGE_TEXT: Record<Crypt15Stage, () => string> = {
  derive: () => t("binary.wa.deriving"),
  decrypt: () => t("binary.wa.decrypting"),
  inflate: () => t("binary.wa.inflating"),
};

let unlockIds = 0;

/** What the card does with a decrypted payload: open it as a new read-only document. */
export type OpenDecrypted = (name: string, bytes: Uint8Array, mime: string) => void;

/**
 * The .crypt15 key form. The key is never stored: the input is cleared and the parsed bytes
 * zeroed after each attempt, and only the derived non-extractable CryptoKey reaches WebCrypto.
 */
function buildUnlock(name: string, bytes: Uint8Array, open: OpenDecrypted): HTMLElement {
  const form = document.createElement("form");
  form.className = "ot-bin-unlock";
  form.noValidate = true;
  const id = `ot-wa-key-${++unlockIds}`;
  const label = document.createElement("label");
  label.htmlFor = id;
  label.textContent = t("binary.wa.keyLabel");
  const row = document.createElement("div");
  row.className = "ot-bin-unlock-row";
  const input = document.createElement("input");
  input.id = id;
  input.type = "text";
  input.name = "wa-backup-key";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.setAttribute("autocapitalize", "off");
  input.setAttribute("autocorrect", "off");
  input.setAttribute("data-lpignore", "true");
  input.setAttribute("data-1p-ignore", "");
  const hint = document.createElement("p");
  hint.className = "ot-bin-unlock-hint";
  hint.id = `${id}-hint`;
  hint.textContent = t("binary.wa.keyHint");
  const status = document.createElement("p");
  status.className = "ot-bin-unlock-status";
  status.id = `${id}-status`;
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  input.setAttribute("aria-describedby", `${hint.id} ${status.id}`);
  const btn = document.createElement("button");
  btn.type = "submit";
  btn.className = "ot-bin-btn ot-bin-primary";
  btn.textContent = t("binary.wa.unlock");
  row.append(input, btn);
  form.append(label, row, hint);
  if (bytes.length > LARGE) {
    const big = document.createElement("p");
    big.className = "ot-bin-unlock-hint";
    big.textContent = t("binary.wa.large", { size: fmtSize(bytes.length) });
    form.append(big);
  }
  form.append(status);

  const say = (text: string, error = false) => {
    status.textContent = text;
    status.classList.toggle("is-error", error);
    if (error) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  };
  let busy = false;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (busy) return;
    const root = parseRootKey(input.value);
    if (!root) {
      say(t("binary.wa.badKey"), true);
      input.focus();
      return;
    }
    input.value = "";
    busy = true;
    input.disabled = btn.disabled = true;
    form.setAttribute("aria-busy", "true");
    void (async () => {
      try {
        const out = await decryptCrypt15(bytes, root, (s) => say(STAGE_TEXT[s]()));
        say("");
        const base = name.replace(/\.crypt\d+$/i, "");
        if (out.kind === "zip") open(`${t("binary.wa.decryptedName", { name: base.replace(/\.db$/i, "") })}.zip`, out.bytes, "application/zip");
        else open(t("binary.wa.decryptedName", { name: base }), out.bytes, "application/vnd.sqlite3");
      } catch (err) {
        console.error("crypt15 unlock failed", err instanceof Crypt15Error ? err.code : err);
        say(err instanceof Crypt15Error ? ERROR_TEXT[err.code]()
          : err instanceof RangeError ? t("binary.wa.memory")
          : t("binary.wa.failed", { message: String((err as Error)?.message ?? err) }), true);
      } finally {
        root.fill(0);
        busy = false;
        input.disabled = btn.disabled = false;
        form.removeAttribute("aria-busy");
      }
    })();
  });
  return form;
}

/** The card above the hex view of a WhatsApp encrypted backup: what it is, why it stays shut. */
export function buildWhatsAppCard(info: WhatsAppBackupInfo, name: string, bytes: Uint8Array, open?: OpenDecrypted): HTMLElement {
  const card = document.createElement("section");
  card.className = "ot-bin-card";
  const title = document.createElement("h2");
  title.textContent = t("binary.wa.title", { version: info.version });
  card.append(title);
  const para = (text: string, cls?: string) => {
    const p = document.createElement("p");
    if (cls) p.className = cls;
    p.textContent = text;
    card.append(p);
  };
  if (info.kind) para(KIND_TEXT[info.kind]());
  // Only .crypt15 (end-to-end) backups can be opened with a key the user holds.
  let serverKey = false;
  if (info.version === 15) {
    try {
      serverKey = parseCrypt15Headers(bytes).some(needsServerKey);
    } catch {
      /* malformed: the form says so on unlock */
    }
  }
  if (info.version !== 15 || !open) para(t("binary.wa.why"));
  else if (serverKey) para(t("binary.wa.serverKey"));
  else {
    para(t("binary.wa.why15"));
    card.append(buildUnlock(name, bytes, open));
  }
  const dl = document.createElement("dl");
  const row = (label: string, value: string, code = false) => {
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    if (code) {
      const c = document.createElement("code");
      c.textContent = value;
      dd.append(c);
    } else dd.textContent = value;
    dl.append(dt, dd);
  };
  row(t("binary.wa.name"), name);
  row(t("binary.wa.size"), fmtSize(bytes.length));
  if (bytes.length) {
    const peek = [...bytes.subarray(0, PEEK)].map((b) => b.toString(16).padStart(2, "0")).join(" ");
    row(t("binary.wa.firstBytes"), bytes.length > PEEK ? `${peek} …` : peek, true);
  }
  card.append(dl);
  para(t("binary.wa.unchanged"), "ot-bin-card-note");
  return card;
}

class BinaryInstance implements EditorInstance {
  private wrap: HTMLElement | null = null;
  private bytes: Uint8Array | null = null;
  constructor(private host: HostAPI) {}

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    ensureStyles();
    this.bytes = ctx.bytes;
    const bytes = ctx.bytes ?? new Uint8Array();
    const wrap = document.createElement("div");
    wrap.className = "ot-bin";

    const head = document.createElement("div");
    head.className = "ot-bin-head";
    const info = document.createElement("span");
    info.textContent = `${fmtSize(bytes.length)}${ctx.mime ? ` · ${ctx.mime}` : ""}`;
    const dl = document.createElement("button");
    dl.type = "button";
    dl.className = "ot-bin-btn";
    dl.textContent = t("binary.download");
    const name = ctx.filename ?? this.host.workspace.getActiveDocument()?.filename ?? "file";
    // Known by name, encrypted: a card says what it is, and nothing offers to read it as text.
    const wa = ctx.readFailure ? null : whatsappBackup(name);
    dl.addEventListener("click", () => this.host.workspace.exportFile?.(name, bytes));
    head.append(info, dl);
    // The sniff can be wrong in one direction only: a file that is really text (a kernel
    // log in a zero-padded buffer, a record file) shown as hex. This reopens it as text.
    const textLike = !wa && mostlyText(bytes);
    if (!wa && this.host.workspace.openActiveAsText) {
      const asText = document.createElement("button");
      asText.type = "button";
      asText.className = textLike ? "ot-bin-btn ot-bin-primary" : "ot-bin-btn";
      asText.textContent = t("binary.openAsText");
      asText.addEventListener("click", () => this.host.workspace.openActiveAsText?.());
      head.append(asText);
    }
    wrap.append(head);
    if (wa) {
      const derived = this.host.workspace.openDerived;
      wrap.append(buildWhatsAppCard(wa, name, bytes, derived ? (n, b, m) => derived(n, b, m) : undefined));
    }
    // Say so when the dump is visibly text, or a reader takes the hex for a broken file.
    if (textLike && this.host.workspace.openActiveAsText) {
      const hint = document.createElement("div");
      hint.className = "ot-bin-hint";
      hint.textContent = t("binary.looksText");
      wrap.append(hint);
    }

    const pre = document.createElement("pre");
    pre.className = "ot-bin-hex";
    pre.textContent = hexDump(bytes, HEX_LIMIT);
    wrap.append(pre);
    if (bytes.length > HEX_LIMIT) {
      const note = document.createElement("div");
      note.className = "ot-bin-note";
      note.textContent = t("binary.truncated", {
        shown: fmtSize(HEX_LIMIT),
        total: fmtSize(bytes.length),
      });
      wrap.append(note);
    }

    const ask = ctx.readFailure
      ? this.buildFailure(extensionOf(name), ctx.readFailure, ctx.mime)
      : wa ? null : this.buildAsk(extensionOf(name), ctx.mime);
    if (ask) wrap.append(ask);

    container.appendChild(wrap);
    this.wrap = wrap;
  }

  /** A supported format failed on this file: say so, with its error, instead of asking for the format. */
  private buildFailure(ext: string, f: { format: string; message: string }, mime?: string): HTMLElement {
    const box = document.createElement("div");
    box.className = "ot-bin-ask";
    const body = document.createElement("div");
    body.className = "ot-bin-ask-body";
    const lead = document.createElement("p");
    lead.textContent = t("binary.failedLead", { ext: ext || f.format, error: f.message });
    const hint = document.createElement("p");
    hint.className = "ot-bin-ask-hint";
    hint.textContent = t("binary.failedHint");
    const link = document.createElement("a");
    link.className = "ot-bin-btn";
    link.href = readFailureUrl(ext, f.format, f.message, mime);
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = t("binary.failedAction");
    body.append(lead, hint, link);
    const close = document.createElement("button");
    close.type = "button";
    close.className = "ot-bin-ask-close";
    close.textContent = "×";
    close.title = t("binary.askDismiss");
    close.setAttribute("aria-label", t("binary.askDismiss"));
    close.addEventListener("click", () => box.remove());
    box.append(body, close);
    return box;
  }

  /** The "what was this file?" box, or null once the reader has waved it away. */
  private buildAsk(ext: string, mime?: string): HTMLElement | null {
    if (dismissed().includes(ext)) return null;

    const box = document.createElement("div");
    box.className = "ot-bin-ask";

    const body = document.createElement("div");
    body.className = "ot-bin-ask-body";
    const lead = document.createElement("p");
    lead.textContent = ext
      ? t("binary.askKnown", { ext })
      : t("binary.askUnknown");
    const hint = document.createElement("p");
    hint.className = "ot-bin-ask-hint";
    hint.textContent = t("binary.askHint");
    const link = document.createElement("a");
    link.className = "ot-bin-btn";
    link.href = formatRequestUrl(ext, mime);
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = t("binary.askAction");
    body.append(lead, hint, link);

    const close = document.createElement("button");
    close.type = "button";
    close.className = "ot-bin-ask-close";
    close.textContent = "×";
    close.title = t("binary.askDismiss");
    close.setAttribute("aria-label", t("binary.askDismiss"));
    close.addEventListener("click", () => {
      dismiss(ext);
      box.remove();
    });

    box.append(body, close);
    return box;
  }

  getText(): string {
    return "";
  }

  getBytes(): Uint8Array | undefined {
    return this.bytes ?? undefined;
  }

  selection(): unknown {
    return null;
  }

  focus(): void {
    this.wrap?.focus?.();
  }

  dispose(): void {
    this.wrap?.remove();
    this.wrap = null;
  }
}

export const binaryEditor: EditorModule = {
  create: (host) => new BinaryInstance(host),
};
