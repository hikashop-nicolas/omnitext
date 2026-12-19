import { archiveOrder, readArchiveAsync, type ArchiveEntry } from "../core/archive";
import { openArchiveStream, type ArchiveHandle } from "../core/archive-stream";
import { archiveLocks } from "../core/archive-locks";
import { LEGACY_NAME_ENCODINGS } from "../core/encoding";
import { keepWith, spoolStream, SpoolSpaceError } from "../core/spool";
import { formatSize } from "../remote-consent";
import { extractWithLibarchive, isLibarchiveArchive } from "../core/libarchive";
import type { ArchiveLock } from "../core/sevenzip";
import type { EditorInstance, EditorModule, EditorMountContext, HostAPI } from "../core/types";
import { t } from "../i18n";
import { injectStyle } from "./ui/dom";
import { askPassword } from "./ui/password-dialog";

// Read-only archive viewer: lists the entries and lets you Open one inside Omnitext (it is
// routed back through the open flow to the right editor/viewer) or Extract it (save or
// share). Save of the archive itself is hidden (read-only). zip/tar/tar.gz go through
// fflate + the tar codec; 7z/RAR/xz/bzip2/zstd/lz4 go through libarchive-wasm on demand.
// Fully in-browser.

const STYLE_ID = "omnitext-archive-style";
/** Larger entries are unpacked to a temporary file on disk rather than into memory. */
export const SPOOL_ABOVE = 32 * 1024 * 1024;

/** An entry to open: on disk when it is large and the archive can stream it, else its bytes. */
export async function entryToOpen(handle: ArchiveHandle, name: string, size: number, base: string): Promise<Uint8Array | Blob> {
  if (size <= SPOOL_ABOVE) return handle.read(name);
  // Stored as is in an archive on disk: read it in place.
  const inPlace = await handle.entryBlob?.(name);
  if (inPlace) return keepWith(new File([inPlace], base), inPlace);
  const stream = handle.stream?.(name);
  if (stream) {
    const file = await spoolStream(stream, base, size);
    if (file) return file;
  }
  return handle.read(name);
}

function ensureStyles(): void {
  injectStyle(STYLE_ID, `
    .ot-arc { height:100%; overflow:auto; background:var(--canvas); color:var(--text);
      font:13px/1.5 system-ui, -apple-system, sans-serif; }
    .ot-arc-head { padding:10px 16px; color:var(--muted); border-bottom:1px solid var(--border); }
    .ot-arc-row { display:flex; align-items:center; gap:10px; padding:6px 16px; border-bottom:1px solid var(--border); }
    .ot-arc-name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-family:ui-monospace, SFMono-Regular, Menlo, monospace; }
    .ot-arc-size { color:var(--muted); font-variant-numeric:tabular-nums; white-space:nowrap; }
    .ot-arc-btn { font:inherit; font-size:12px; padding:3px 10px; border:1px solid var(--border);
      border-radius:6px; background:var(--surface); color:var(--text); cursor:pointer; }
    .ot-arc-btn:hover { border-color:var(--accent); }
    .ot-arc-msg { padding:24px; color:var(--muted); }
    .ot-arc-enc { display:flex; align-items:center; gap:8px; padding:6px 16px; color:var(--muted); border-bottom:1px solid var(--border); }
    .ot-arc-enc select { font:inherit; font-size:12px; background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:6px; }
  `);
}

const fmtSize = (n: number): string =>
  n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;

class ArchiveInstance implements EditorInstance {
  private wrap: HTMLElement | null = null;
  private bytes: Uint8Array | null = null;
  private hintShown = false;
  /** Set once a password-protected archive is open: its entries save back with it. */
  private lock: ArchiveLock | null = null;
  constructor(private host: HostAPI) {}

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    ensureStyles();
    this.bytes = ctx.bytes;
    // Prefer the on-disk Blob so a large archive is listed without loading it all; fall back
    // to wrapping in-memory bytes (a nested archive opened from inside another).
    const blob = ctx.blob ?? (ctx.bytes ? new Blob([ctx.bytes as BlobPart]) : null);
    const wrap = document.createElement("div");
    wrap.className = "ot-arc";
    wrap.append(msg(t("archive.reading")));
    container.appendChild(wrap);
    this.wrap = wrap;
    void this.load(wrap, blob, ctx.filename);
  }

  private async load(wrap: HTMLElement, blob: Blob | null, filename?: string, nameEncoding?: string): Promise<void> {
    let handle: ArchiveHandle | null = null;
    try {
      if (blob) handle = (await openArchiveStream(blob, filename, { nameEncoding })) ?? (await fullReadFallback(blob, filename));
    } catch {
      handle = null;
    }
    if (wrap !== this.wrap) return; // disposed while reading
    if (blob && (handle?.encrypted || (!handle?.entries.length && (await hidesNames(blob))))) {
      const opened = await this.unlock(wrap, blob, filename, handle);
      if (wrap !== this.wrap || opened === "cancelled") return;
      handle = opened;
    }
    if (!handle) {
      wrap.textContent = "";
      wrap.append(msg(t("archive.unreadable")));
      return;
    }
    wrap.textContent = "";

    const files = archiveOrder(handle.entries);
    // The opened entry steps through the same rows, read only when it gets there.
    const sizes = new Map(files.map((f) => [f.name, f.size]));
    const open = (n: string): Promise<Uint8Array | Blob> => entryToOpen(handle, n, sizes.get(n) ?? 0, n.split("/").pop() || n);
    const listed = { names: files.map((f) => f.name), read: (n: string) => handle.read(n), open };
    const head = document.createElement("div");
    head.className = "ot-arc-head";
    head.textContent = t("archive.count", { n: files.length, count: files.length });
    wrap.append(head);
    if (handle.nameEncoding && blob) wrap.append(this.encodingPicker(handle.nameEncoding, (enc) => void this.load(wrap, blob, filename, enc)));
    for (const { name, size } of files) {
      const row = document.createElement("div");
      row.className = "ot-arc-row";
      const nm = document.createElement("span");
      nm.className = "ot-arc-name";
      nm.textContent = name;
      nm.title = name;
      const sz = document.createElement("span");
      sz.className = "ot-arc-size";
      sz.textContent = fmtSize(size);
      const base = name.split("/").pop() || name;
      // The body is decompressed only now, for the one entry the user picked.
      const withData = (use: (data: Uint8Array) => void) => async () => {
        try {
          use(await handle.read(name));
        } catch {
          /* a single unreadable entry shouldn't break the listing */
        }
      };
      const openBtn = btn(t("archive.open"), async () => {
        let data: Uint8Array | Blob;
        // A large entry takes seconds to unpack: say so on the button meanwhile.
        const slow = size > SPOOL_ABOVE;
        if (slow) {
          openBtn.disabled = true;
          openBtn.textContent = t("archive.unpacking");
        }
        try {
          data = await open(name);
        } catch (e) {
          if (e instanceof SpoolSpaceError) this.host.notifications.error(t("archive.noSpace", { name: base, size: formatSize(e.needed / 1e6) }));
          return;
        } finally {
          if (slow) {
            openBtn.disabled = false;
            openBtn.textContent = t("archive.open");
          }
        }
        this.host.workspace.openFile?.(base, data, undefined, name, this.lock ?? undefined, listed);
      });
      // Extract hands the file to the system (Android then offers its "Open with" chooser,
      // which cannot open it here): say once that Open is the way to read it in the app.
      const extract = btn(
        t("archive.extract"),
        withData((data) => {
          this.host.workspace.exportFile?.(base, data);
          if (!this.hintShown) {
            this.hintShown = true;
            this.hintAfterDownload(base);
          }
        }),
      );
      row.append(nm, sz, openBtn, extract);
      wrap.append(row);
    }
    if (files.length === 0) wrap.append(msg(t("archive.empty")));
  }

  /** Zip names without a UTF-8 marker: lets the user correct the guessed code page. */
  private encodingPicker(current: string, reload: (enc: string) => void): HTMLElement {
    const label = document.createElement("label");
    label.className = "ot-arc-enc";
    label.append(t("archive.nameEncoding"));
    const sel = document.createElement("select");
    for (const enc of ["utf-8", ...LEGACY_NAME_ENCODINGS]) {
      const o = document.createElement("option");
      o.value = enc;
      o.textContent = enc === "ibm437" ? "ibm437 (DOS)" : enc;
      o.selected = enc === current;
      sel.append(o);
    }
    sel.addEventListener("change", () => reload(sel.value));
    label.append(sel);
    return label;
  }

  /** Asks for the password until it opens the archive; on cancel, offers to ask again. */
  private async unlock(wrap: HTMLElement, blob: Blob, filename: string | undefined, listed: ArchiveHandle | null): Promise<ArchiveHandle | null | "cancelled"> {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const sz = await import("../core/sevenzip");
    const kind: ArchiveLock["type"] = bytes[0] === 0x50 && bytes[1] === 0x4b ? "zip" : "7z";
    const known = archiveLocks.get(blob);
    const name = (filename ?? "").split("/").pop() || t("app.untitled");
    for (let wrong = false; ; wrong = true) {
      const password = known && !wrong ? known.password : await askPassword({ title: t("lock.title"), message: t("lock.message", { name }), wrong });
      if (wrap !== this.wrap) return "cancelled";
      if (password === null) {
        wrap.textContent = "";
        const again = btn(t("lock.open"), () => void this.load(wrap, blob, filename));
        wrap.append(msg(t("lock.message", { name })), again);
        return "cancelled";
      }
      try {
        const entries = await sz.extractWithPassword(bytes, password);
        this.lock = { type: kind, password, ...(kind === "zip" ? { aes: !!listed?.aes } : { hideNames: sz.hasHiddenNames(bytes) }) };
        archiveLocks.set(blob, this.lock);
        const byName = new Map(entries.map((e) => [e.name, e.data]));
        return {
          entries: entries.map((e) => ({ name: e.name, size: e.data.length, dir: false })),
          read: (n) => Promise.resolve(byName.get(n) ?? new Uint8Array(0)),
        };
      } catch (e) {
        if (e instanceof sz.ArchivePasswordError) continue;
        console.error("unlocking the archive failed", e);
        return null;
      }
    }
  }

  // The browser's own "Download file?" prompt (and the native share sheet) takes the focus
  // and covers a message shown right away, so wait until the page has it back.
  private hintAfterDownload(name: string): void {
    const show = () => {
      if (this.wrap) this.host.notifications.info(t("archive.extractedHint", { name }));
    };
    setTimeout(() => {
      if (document.hasFocus()) return show();
      const onFocus = () => {
        window.removeEventListener("focus", onFocus);
        setTimeout(show, 400);
      };
      window.addEventListener("focus", onFocus);
    }, 800);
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

/** A 7z that lists nothing may only be hiding its names behind a password. */
async function hidesNames(blob: Blob): Promise<boolean> {
  const head = new Uint8Array(await blob.slice(0, 6).arrayBuffer());
  if (head[0] !== 0x37 || head[1] !== 0x7a || head[2] !== 0xbc) return false;
  const { hasHiddenNames } = await import("../core/sevenzip");
  return hasHiddenNames(new Uint8Array(await blob.arrayBuffer()));
}

// Fallback for input the streaming reader doesn't recognize: read the whole archive and
// wrap it in an ArchiveHandle so the viewer stays on one code path. Rare (the streamer
// covers zip/tar/tgz/7z/rar/xz/bzip2); this catches oddball or mis-detected inputs.
async function fullReadFallback(blob: Blob, filename?: string): Promise<ArchiveHandle | null> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let entries: ArchiveEntry[];
  if (isLibarchiveArchive(bytes)) {
    const base = (filename?.split("/").pop() || "archive").replace(/\.[^.]+$/, "");
    entries = await extractWithLibarchive(bytes, base);
  } else {
    entries = await readArchiveAsync(bytes);
  }
  const byName = new Map(entries.map((e) => [e.name, e.data]));
  return {
    entries: entries.filter((e) => !e.name.endsWith("/")).map((e) => ({ name: e.name, size: e.data.length, dir: false })),
    read: (name) => Promise.resolve(byName.get(name) ?? new Uint8Array(0)),
  };
}

function btn(label: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "ot-arc-btn";
  b.textContent = label;
  b.addEventListener("click", onClick);
  return b;
}

function msg(text: string): HTMLElement {
  const d = document.createElement("div");
  d.className = "ot-arc-msg";
  d.textContent = text;
  return d;
}

export const archiveEditor: EditorModule = {
  create: (host) => new ArchiveInstance(host),
};
