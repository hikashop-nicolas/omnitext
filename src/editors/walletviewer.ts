import type { EditorDescriptor } from "../core/types";
import { getLocale } from "../i18n";

// Read-only viewer for Apple Wallet passes (.pkpass, .pkpasses), via walletview.
export const walletViewer: EditorDescriptor = {
  manifest: { kind: "editor", id: "walletviewer", consumesViews: ["wallet"], readOnly: true },
  load: async () => {
    const m = await import("./walletviewer.impl");
    await m.setLocale(getLocale());
    return m.walletViewer;
  },
};
