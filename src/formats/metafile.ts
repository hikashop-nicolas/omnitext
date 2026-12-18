import type { FormatDescriptor } from "../core/types";

// Windows metafiles (.wmf, .emf, gzip-wrapped .wmz/.emz): recorded GDI drawing calls no browser
// decodes. The format layer replays them into an SVG (richdoc's player) for the image viewer.

const metafileFormat = (id: "wmf" | "emf", extensions: string[], mimeTypes: string[]): FormatDescriptor => ({
  manifest: {
    kind: "format",
    id,
    extensions,
    mimeTypes,
    binary: true,
    nativeEditor: "image",
    readOnly: true,
  },
  detect: () => 0, // claimed by extension, MIME type or the content sniff
  load: () => import("./metafile.impl").then((m) => m.metafileImpl),
});

export const wmfFormat = metafileFormat("wmf", [".wmf", ".wmz"], ["image/wmf", "image/x-wmf", "application/x-msmetafile"]);
export const emfFormat = metafileFormat("emf", [".emf", ".emz"], ["image/emf", "image/x-emf"]);
