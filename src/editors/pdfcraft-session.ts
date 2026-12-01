import type { PdfCraftInstance } from "./pdfcraft.impl";
import { openPdf } from "craftbridge/pdf";
import PdfWorker from "craftbridge/pdf/worker?worker";
import type { CollabContext } from "../core/types";
import { PdfLog, type Change } from "./pdfcraft-collab";
import { pdfFonts, EDIT_BUTTONS } from "./pdfcraft-shared";

// The collaboration glue: joining and leaving a shared session.
export const sessionMethods = {
  async joinSession(this: PdfCraftInstance, ctx: CollabContext): Promise<void> {
    const base = ctx.seed ? (this.pendingBase ?? (await this.getBytes())) : this.original;
    this.pendingBase = null;
    this.sessionBase = base;
    this.viewOnly = ctx.readOnly;
    // every peer starts from the same file, so the same edits give the same document
    this.doc?.close();
    this.doc = await openPdf(base, { password: this.password, worker: new PdfWorker(), fonts: await pdfFonts() });
    const doc = this.doc;
    this.shared = new PdfLog({ doc: ctx.doc as never, readOnly: ctx.readOnly, blobs: ctx.blobs }, { run: (call) => doc.execute(call), undo: () => doc.execute({ op: "undo" }) }, (change) => this.onSharedChange(change));
    await this.shared.start();
    for (const k of EDIT_BUTTONS) if (this.buttons[k]) this.buttons[k]!.disabled = this.viewOnly;
    if (this.viewOnly) this.setReading(true);
    this.applyMode();
    await this.reloadPages(this.currentIndex());
    await this.refreshHistory();
  },

  leaveSession(this: PdfCraftInstance): void {
    this.shared?.stop();
    this.shared = null;
    this.sessionBase = null;
    this.viewOnly = false;
    for (const k of EDIT_BUTTONS) if (this.buttons[k]) this.buttons[k]!.disabled = false;
    this.applyMode();
    void this.refreshHistory();
  },

  /** The log changed the document: a lone edit of ours is already on screen, anything else needs a redraw. */
  onSharedChange(this: PdfCraftInstance, change: Change): void {
    if (this.disposed) return;
    if (this.localEdits > 0 && change.undone === 0 && change.applied === 1) return;
    this.edited = true;
    void this.reloadPages(this.currentIndex()).then(() => this.refreshHistory());
  },
};

type SessionMethods = typeof sessionMethods;
declare module "./pdfcraft.impl" {
  interface PdfCraftInstance extends SessionMethods {}
}
