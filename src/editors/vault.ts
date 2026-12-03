import type { EditorDescriptor } from "../core/types";

// KeePass vaults, read and written by the vaultkit library. What leaves this editor (saves, recovery)
// is always the encrypted file.
export const vaultEditor: EditorDescriptor = {
  manifest: { kind: "editor", id: "vault", consumesViews: ["vault"], unprintable: true, soleView: true, hidesEncoding: true, secret: true },
  load: () => import("./vault.impl").then((m) => m.vaultEditor),
};
