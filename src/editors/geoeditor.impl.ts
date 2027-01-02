import { createGeoEditor, type GeoEditorHandle } from "geoedit";
import type { EditorInstance, EditorModule, EditorMountContext, HostAPI } from "../core/types";
import { requestBasemap } from "../remote-consent";
import { pictureSheet } from "./ui/paper";

export { setLocale } from "geoedit"; // the descriptor loads the app's language with it before anything is shown

// Thin adapter wrapping the standalone geoedit library (interactive map editor for
// GeoJSON / KML / KMZ / GPX / TopoJSON / WKT, byte-lossless in-place editing) as an
// Omnitext editor module. geoedit renders its own toolbar, panels and popups; this
// adapter just routes save/share and errors through the Omnitext host.
class GeoInstance implements EditorInstance {
  private handle: GeoEditorHandle | null = null;

  constructor(private host: HostAPI) {}

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    this.handle = createGeoEditor(
      container,
      { text: ctx.text, bytes: ctx.bytes ?? undefined, filename: ctx.filename },
      {
        onChange: ctx.onChange,
        // Tiles are the one thing a map file sends anywhere, so they are asked about.
        basemap: () => requestBasemap(),
        onExport: (name, bytes) => this.host.workspace.exportFile?.(name, bytes),
        onError: (message) => this.host.notifications.error(message),
      },
    );
  }

  getText(): string {
    return this.handle?.getText() ?? "";
  }

  getBytes(): Uint8Array | undefined {
    return this.handle?.getBytes();
  }

  /** The map as it shows, in one picture: its live layers print blank. */
  async printable(): Promise<HTMLElement | null> {
    const picture = await this.handle?.getPicture();
    return picture ? pictureSheet(picture) : null;
  }

  selection(): unknown {
    return null;
  }

  focus(): void {}

  dispose(): void {
    this.handle?.destroy();
    this.handle = null;
  }
}

export const geoEditor: EditorModule = {
  create: (host) => new GeoInstance(host),
};
