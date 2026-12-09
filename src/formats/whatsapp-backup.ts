import type { FormatDescriptor } from "../core/types";

// WhatsApp encrypted chat backups (msgstore.db.crypt14 and kin). They have no fixed magic
// number, so they are known by name only, and shown read-only in the hex view with a card.

/** Backup versions WhatsApp has used: .crypt5 to .crypt15. */
const VERSIONS = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

export type WhatsAppBackupKind = "messages" | "contacts" | "backupSettings" | "stickers" | "chatSettings";

export interface WhatsAppBackupInfo {
  version: number;
  kind: WhatsAppBackupKind | null;
}

const KINDS: [RegExp, WhatsAppBackupKind][] = [
  // Daily incremental backups (msgstore-increment-1-2026-12-02.1.db) hold messages too.
  [/^msgstore(-increment-\d+)?(-\d{4}-\d{2}-\d{2}(\.\d+)?)?\.db\./, "messages"],
  [/^wa\.db\./, "contacts"],
  [/^backup_settings\b/, "backupSettings"],
  [/^stickers?\b/, "stickers"],
  [/^chatsettings/, "chatSettings"],
];

/** What a file name says about a WhatsApp backup, or null when it is not one. */
export function whatsappBackup(filename: string | null | undefined): WhatsAppBackupInfo | null {
  const base = (filename ?? "").split(/[\\/]/).pop()!.toLowerCase();
  const m = /\.crypt(\d{1,2})$/.exec(base);
  const version = m ? Number(m[1]) : NaN;
  if (!VERSIONS.includes(version)) return null;
  const kind = KINDS.find(([re]) => re.test(base))?.[1] ?? null;
  return { version, kind };
}

export const whatsappBackupFormat: FormatDescriptor = {
  manifest: {
    kind: "format",
    id: "whatsapp-backup",
    extensions: VERSIONS.map((v) => `.crypt${v}`).reverse(),
    binary: true,
    nativeEditor: "binary",
    soleEditor: true,
    readOnly: true,
  },
  detect: () => 0,
  load: () => import("./bytes.impl").then((m) => m.bytesImpl),
};
