import type { FormatDescriptor } from "../core/types";

// Graphviz DOT (.gv, .dot): the text in CodeMirror, the drawing in the preview. .dot is also an
// old Word template's extension, so the content has the last word.

/** Whether text starts like a DOT graph, after comments: [strict] graph|digraph [name] { */
export function looksLikeDot(text: string): boolean {
  const body = text.replace(/^﻿/, "").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*(?:\/\/|#)[^\n]*$/gm, "");
  return /^\s*(?:strict\s+)?(?:di)?graph\b\s*(?:"(?:[^"\\]|\\.)*"|[\w.]+)?\s*\{/i.test(body);
}

export const graphvizFormat: FormatDescriptor = {
  manifest: {
    kind: "format",
    id: "graphviz",
    sharedExtension: true,
    extensions: [".gv", ".dot"],
    mimeTypes: ["text/vnd.graphviz"],
    nativeEditor: "codemirror",
    viewAdapters: ["preview"],
    defaultEditor: "preview",
  },
  detect({ sample }) {
    return looksLikeDot(sample) ? 0.97 : 0;
  },
  load: () => import("./graphviz.impl").then((m) => m.graphvizImpl),
};
