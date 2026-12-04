import type { FormatDescriptor } from "../core/types";

// Power BI reports: zip files, opened read-only in the Power BI viewer.
export const pbixFormat: FormatDescriptor = {
  manifest: {
    kind: "format",
    id: "pbix",
    extensions: [".pbix", ".pbit", ".pbip"],
    mimeTypes: ["application/vnd.ms-powerbi.pbix"],
    binary: true,
    nativeEditor: "pbixviewer",
    defaultEditor: "pbixviewer",
    soleEditor: true,
  },
  detect: () => 0,
  load: () => import("./pbix.impl").then((m) => m.pbixImpl),
};
