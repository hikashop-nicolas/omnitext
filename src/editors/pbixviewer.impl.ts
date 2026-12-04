import { createPbixView, type PbixViewHandle } from "pbixview";
import PbixWorker from "pbixview/worker?worker";
import type { EditorInstance, EditorModule, EditorMountContext } from "../core/types";
import { saveFile } from "../core/save-file";
import { requestReportAccess } from "../remote-consent";
import { ReadingFullscreen } from "./reading-fullscreen";

class PbixInstance implements EditorInstance {
  private handle: PbixViewHandle | null = null;
  private root: HTMLElement | null = null;
  private fullscreen: ReadingFullscreen | null = null;

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    const root = document.createElement("div");
    root.className = "pbix-wrap";
    // The page itself goes full screen, so its tap bubbles show there too.
    root.style.cssText = "height:100%";
    container.appendChild(root);
    this.root = root;
    this.handle = createPbixView(
      root,
      { bytes: ctx.bytes ?? new TextEncoder().encode(ctx.text), filename: ctx.filename },
      {
        language: document.documentElement.lang || undefined,
        allowOnline: (what, hosts) => requestReportAccess(what, hosts),
        worker: () => new PbixWorker(),
        ...(this.fullscreen = new ReadingFullscreen(container, ".pbix-wrap")).options(),
        onExport: (name, data) => {
          void data.arrayBuffer().then((b) => saveFile(new Uint8Array(b), name, "text/csv")).catch(() => {});
        },
      },
    );
    this.fullscreen.attach(this.handle);
  }

  getText(): string {
    return "";
  }
  selection(): unknown {
    return null;
  }
  focus(): void {}
  /** Android back closes the viewer's own menu or focused visual first. */
  back(): boolean {
    return this.handle?.back() ?? false;
  }
  dispose(): void {
    this.fullscreen?.dispose();
    this.fullscreen = null;
    this.handle?.destroy();
    this.root?.remove();
    this.handle = null;
    this.root = null;
  }
}

export const pbixViewer: EditorModule = {
  create: () => new PbixInstance(),
};
