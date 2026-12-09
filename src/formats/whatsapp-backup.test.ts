import { describe, expect, it } from "vitest";
import { FormatRegistry } from "../core/registries";
import { whatsappBackup, whatsappBackupFormat } from "./whatsapp-backup";

describe("WhatsApp encrypted backups", () => {
  it("are known by their .cryptN extension, with the version it carries", () => {
    expect(whatsappBackup("msgstore.db.crypt14")).toEqual({ version: 14, kind: "messages" });
    expect(whatsappBackup("msgstore.db.crypt15")?.version).toBe(15);
    expect(whatsappBackup("msgstore.db.crypt12")?.version).toBe(12);
    expect(whatsappBackup("msgstore.db.crypt8")?.version).toBe(8);
    expect(whatsappBackup("msgstore.db.crypt5")?.version).toBe(5);
    expect(whatsappBackup("MSGSTORE.DB.CRYPT14")?.version).toBe(14);
    expect(whatsappBackup("anything.crypt14")).toEqual({ version: 14, kind: null });
  });

  it("names what the backup holds from its usual file names", () => {
    expect(whatsappBackup("msgstore-2024-03-01.1.db.crypt14")?.kind).toBe("messages");
    expect(whatsappBackup("Databases/msgstore-2024-03-01.db.crypt12")?.kind).toBe("messages");
    expect(whatsappBackup("msgstore-increment-1-2026-12-02.1.db.crypt14")?.kind).toBe("messages");
    expect(whatsappBackup("wa.db.crypt14")?.kind).toBe("contacts");
    expect(whatsappBackup("backup_settings.json.crypt15")?.kind).toBe("backupSettings");
    expect(whatsappBackup("stickers.db.crypt15")?.kind).toBe("stickers");
    expect(whatsappBackup("chatsettingsbackup.db.crypt15")?.kind).toBe("chatSettings");
  });

  it("leaves other names alone", () => {
    for (const name of ["notes.crypt", "file.crypt4", "file.crypt16", "msgstore.db", "x.crypt14.txt", "", null]) {
      expect(whatsappBackup(name), String(name)).toBeNull();
    }
  });

  it("routes those extensions to a read-only hex view with no text editor", () => {
    const reg = new FormatRegistry();
    reg.register(whatsappBackupFormat);
    for (const name of ["msgstore.db.crypt14", "wa.db.crypt15", "msgstore.db.crypt7"]) {
      expect(reg.detect({ sample: "", filename: name })?.descriptor.manifest.id).toBe("whatsapp-backup");
    }
    const m = whatsappBackupFormat.manifest;
    expect(m).toMatchObject({ binary: true, nativeEditor: "binary", soleEditor: true, readOnly: true });
    expect(m.extensions[0]).toBe(".crypt15");
  });
});
