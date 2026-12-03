import type { FormatDescriptor } from "../core/types";

// KeePass password vaults (KDBX), opened with their password in the vault editor.
export const kdbxFormat: FormatDescriptor = {
  manifest: {
    kind: "format",
    id: "kdbx",
    extensions: [".kdbx"],
    mimeTypes: ["application/x-keepass2"],
    binary: true,
    nativeEditor: "vault",
    defaultEditor: "vault",
    soleEditor: true,
  },
  detect: () => 0,
  load: () => import("./kdbx.impl").then((m) => m.kdbxImpl),
};
