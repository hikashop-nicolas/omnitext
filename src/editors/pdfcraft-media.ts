import type { PdfCraftInstance } from "./pdfcraft.impl";
import { listPdfMedia, pdfMediaBytes, type PdfMediaInfo } from "craftbridge/pdf";
import { playerDialog } from "./ui/dialogs";
import { getLocale, t } from "../i18n";
import { el } from "./ui/dom";
import { message } from "./pdfcraft-shared";

// Embedded sounds and videos: the play buttons over a page and the player.
export const mediaMethods = {
  /** Reads the file's embedded sounds and videos (once: they come from the file as opened). */
  async loadMedia(this: PdfCraftInstance): Promise<void> {
    const pages = this.sizes.length;
    const media = await listPdfMedia(this.original).catch(() => [] as PdfMediaInfo[]);
    if (this.disposed) return;
    this.media = media;
    this.mediaPages = pages;
    this.placeMediaButtons();
  },

  /** A play button on each sound or video area. They sit in the page boxes, in % so zoom moves them. */
  placeMediaButtons(this: PdfCraftInstance): void {
    for (const slot of this.slots) for (const b of slot.box.querySelectorAll(".ot-pc-media")) b.remove();
    // Pages added, removed or moved since opening: the positions no longer match.
    if (this.sizes.length !== this.mediaPages) return;
    for (const m of this.media) {
      const slot = this.slots[m.page], size = this.sizes[m.page];
      if (!slot || !size) continue;
      const label = `${t("pdfcraft.mediaPlay")}: ${m.kind === "video" ? t("pdfcraft.mediaVideo") : t("pdfcraft.mediaSound")}`;
      const b = el("button", "ot-pc-media");
      b.type = "button";
      b.title = label;
      b.setAttribute("aria-label", label);
      b.innerHTML = '<svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="currentColor" opacity=".92"/><path d="M9.5 7.5v9l7-4.5z" fill="#fff"/></svg>';
      const [x0, y0, x1, y1] = m.view;
      // Centred on the area, which LibreOffice draws as an empty frame.
      b.style.left = `${(((x0 + x1) / 2) / size.w) * 100}%`;
      b.style.top = `${(((y0 + y1) / 2) / size.h) * 100}%`;
      b.addEventListener("pointerdown", (e) => e.stopPropagation());
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        void this.playMedia(m);
      });
      slot.box.appendChild(b);
    }
  },

  mediaAt(this: PdfCraftInstance, page: number, x: number, y: number): PdfMediaInfo | undefined {
    if (this.sizes.length !== this.mediaPages) return undefined;
    return this.media.find((m) => m.page === page && x >= m.view[0] && x <= m.view[2] && y >= m.view[1] && y <= m.view[3]);
  },

  async playMedia(this: PdfCraftInstance, m: PdfMediaInfo): Promise<void> {
    try {
      const media = await pdfMediaBytes(this.original, m.page, m.index);
      if (!media) throw new Error(m.name || m.mime);
      const { createMediaPlayer, setLocale } = await import("mediaplay");
      await setLocale(getLocale());
      playerDialog(this.root, {
        title: m.kind === "video" ? t("pdfcraft.mediaVideo") : t("pdfcraft.mediaSound"),
        close: t("pdfcraft.close"),
        mount: (into) => {
          const player = createMediaPlayer(into, { bytes: media.bytes, mime: media.mime, filename: media.name });
          return () => player.destroy();
        },
      });
    } catch (e) {
      this.host.notifications.error(t("pdfcraft.mediaFailed", { message: message(e) }));
    }
  },
};

type MediaMethods = typeof mediaMethods;
declare module "./pdfcraft.impl" {
  interface PdfCraftInstance extends MediaMethods {}
}
