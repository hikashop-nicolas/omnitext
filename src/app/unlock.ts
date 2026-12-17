// Opening a file locked with a password: ask for it, unlock the file in memory, and hand back
// what saving needs to lock it again. Nothing of the password is stored.
import { askPassword } from "../editors/ui/password-dialog";
import { LockError, lockedFile } from "../formats/locked";
import { t } from "../i18n";
import type { FileLock } from "./session";

export type UnlockOutcome =
  /** Not locked: open the bytes as they are. */
  | { kind: "open" }
  | { kind: "unlocked"; bytes: Uint8Array; lock: FileLock }
  /** Cancelled, or locked in a way this app cannot open: nothing opens. */
  | { kind: "stop" };

export async function unlockOnOpen(bytes: Uint8Array, filename: string, ui: { error(msg: string): void; status(msg: string): void }): Promise<UnlockOutcome> {
  const locked = lockedFile(bytes);
  if (!locked) return { kind: "open" };
  const name = filename.split("/").pop() || filename;
  if (!locked.supported) {
    ui.error(t("lock.unsupported", { name }));
    return { kind: "stop" };
  }
  for (let wrong = false; ; wrong = true) {
    const password = await askPassword({ title: t("lock.title"), message: t("lock.message", { name }), wrong });
    if (password === null) return { kind: "stop" };
    ui.status(t("lock.unlocking"));
    try {
      const open = await locked.unlock(password);
      return { kind: "unlocked", bytes: open.bytes, lock: { relock: open.relock } };
    } catch (e) {
      if (e instanceof LockError && e.code === "wrong") continue;
      console.error("unlocking failed", e);
      ui.error(t("lock.unsupported", { name }));
      return { kind: "stop" };
    }
  }
}
