// What the command palette lists: the app's actions, then those that depend on the open document.
import type { PaletteEntry } from "../core/palette";
import { t } from "../i18n";
import { shortcutLabel } from "../ui/palette";

export interface PaletteSources {
  run: {
    newDocument(): void;
    open(): void;
    save(): void;
    print(): void;
    close(): void;
    settings(): void;
    formats(): void;
    transfer(): void;
    openFolder(): void;
    savePlaylist(): void;
    step(by: -1 | 1): void;
    switchTo(id: string): void;
    changeEditor(id: string): void;
  };
  hasPlaylist: boolean;
  /** Phone-to-computer copy: the computer receives, the phone sends the open file. */
  transfer?: "receive" | "send";
  /** Position among the files next to this one, when there are any. */
  siblings?: { at: number; count: number };
  docs: readonly { id: string; filename?: string | null }[];
  exports: readonly PaletteEntry[];
  commands: readonly { title: string; keybinding?: string; run(): unknown }[];
  views: readonly { id: string; label: string }[];
  currentEditorId?: string | null;
}

export function paletteEntries(s: PaletteSources): PaletteEntry[] {
  const r = s.run;
  const out: PaletteEntry[] = [
    { label: t("app.newDocument"), hint: shortcutLabel("Ctrl+Alt+N"), run: () => r.newDocument() },
    { label: t("app.open"), hint: shortcutLabel("Ctrl+O"), run: () => r.open() },
    { label: t("app.save"), hint: shortcutLabel("Ctrl+S"), run: () => r.save() },
    { label: t("app.print"), hint: shortcutLabel("Ctrl+P"), run: () => r.print() },
    { label: t("app.close"), hint: shortcutLabel("Ctrl+Alt+W"), run: () => r.close() },
    { label: t("app.settings"), hint: shortcutLabel("Ctrl+Alt+,"), run: () => r.settings() },
    { label: t("welcome.formats"), run: () => r.formats() },
    { label: t("app.openFolder"), hint: shortcutLabel("Ctrl+Alt+F"), run: () => r.openFolder() },
  ];
  if (s.transfer) out.push({ label: t(s.transfer === "send" ? "transfer.send" : "transfer.receive"), run: () => r.transfer() });
  if (s.hasPlaylist) out.push({ label: t("app.savePlaylist"), run: () => r.savePlaylist() });
  const sib = s.siblings;
  if (sib) {
    const pos = `(${sib.at + 1} / ${sib.count})`;
    if (sib.at > 0) out.push({ label: `${t("app.prevFile")} ${pos}`, hint: shortcutLabel("Ctrl+Alt+["), run: () => r.step(-1) });
    if (sib.at < sib.count - 1) out.push({ label: `${t("app.nextFile")} ${pos}`, hint: shortcutLabel("Ctrl+Alt+]"), run: () => r.step(1) });
  }
  for (const d of s.docs) out.push({ label: `${t("app.previousDocs")} : ${d.filename ?? t("app.untitled")}`, run: () => r.switchTo(d.id) });
  out.push(...s.exports);
  for (const cmd of s.commands) out.push({ label: cmd.title, hint: cmd.keybinding ? shortcutLabel(cmd.keybinding) : undefined, run: () => void cmd.run() });
  for (const v of s.views) {
    if (v.id === s.currentEditorId) continue;
    out.push({ label: `${t("app.view")} : ${v.label}`, run: () => r.changeEditor(v.id) });
  }
  return out;
}
