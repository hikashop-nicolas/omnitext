import type { FormatDescriptor } from "../core/types";

// Mermaid diagrams (.mmd, .mermaid): the text in CodeMirror, the drawing in the preview.

const DIAGRAM = /^(?:graph|flowchart|sequenceDiagram|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|journey|gantt|pie|quadrantChart|requirementDiagram|gitGraph|C4(?:Context|Container|Component|Dynamic|Deployment)|mindmap|timeline|zenuml|sankey(?:-beta)?|xychart(?:-beta)?|block(?:-beta)?|packet(?:-beta)?|kanban|architecture(?:-beta)?|radar(?:-beta)?|treemap(?:-beta)?)(?:\s+(?:TB|TD|BT|RL|LR|showData|horizontal|vertical|title\s.*))?\s*;?\s*$/;

/** Whether text starts like a Mermaid diagram, after its front matter, directives and comments. */
export function looksLikeMermaid(text: string): boolean {
  const body = text.replace(/^﻿?\s*---\n[\s\S]*?\n---\s*\n/, "");
  for (const line of body.split("\n")) {
    const l = line.trim();
    if (!l || l.startsWith("%%")) continue;
    return DIAGRAM.test(l);
  }
  return false;
}

export const mermaidFormat: FormatDescriptor = {
  manifest: {
    kind: "format",
    id: "mermaid",
    extensions: [".mmd", ".mermaid"],
    mimeTypes: ["text/vnd.mermaid"],
    nativeEditor: "codemirror",
    viewAdapters: ["preview"],
    defaultEditor: "preview",
  },
  detect({ sample }) {
    // the extension decides; text alone only when it starts like a diagram
    return looksLikeMermaid(sample) ? 0.6 : 0;
  },
  load: () => import("./mermaid.impl").then((m) => m.mermaidImpl),
};
