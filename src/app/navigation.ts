import type { MountOpts, NavSnapshot } from "./session";

/** How Back reopens the document an archive entry was opened from. */
export function mountFromSnapshot(snap: NavSnapshot): MountOpts {
  const uri = snap.filename ? `back://${snap.filename}` : null;
  if (!snap.binary) {
    return { text: snap.text ?? "", filename: snap.filename, formatId: snap.formatId, encoding: snap.encoding, fileHandle: snap.fileHandle, uri };
  }
  return {
    // An archive opened by streaming carries its Blob (no bytes); everything else has bytes.
    blob: snap.blob ?? null,
    bytes: snap.blob ? null : (snap.bytes ?? new Uint8Array()),
    binary: true,
    formatId: snap.formatId,
    filename: snap.filename,
    encoding: snap.encoding,
    mime: snap.mime,
    fileHandle: snap.fileHandle,
    uri,
  };
}

/** What is on screen when Android's back button is pressed. */
export interface BackScreen {
  fullscreen: boolean;
  viewMenu: boolean;
  docSwitcher: boolean;
  palette: boolean;
  /** An app dialog or tool panel. */
  layer: boolean;
  /** A dialog drawn by the editor itself. */
  editorDialog: boolean;
  /** The editor's own back step (leaving a sub-view); true when it took the press. */
  editorBack: () => boolean;
  /** Documents an archive entry was opened from. */
  navDepth: number;
  onWelcome: boolean;
}

export type BackStep = "exitFullscreen" | "closeViewMenu" | "closeDocSwitcher" | "closePalette" | "escapeLayer" | "escapeEditorDialog" | "editor" | "previousDocument" | "closeDocument" | "leave";

/** One back press undoes the innermost thing first; "leave" hands it to the system on the start screen. */
export function backStep(s: BackScreen): BackStep {
  if (s.fullscreen) return "exitFullscreen";
  if (s.viewMenu) return "closeViewMenu";
  if (s.docSwitcher) return "closeDocSwitcher";
  if (s.palette) return "closePalette";
  if (s.layer) return "escapeLayer";
  if (s.editorDialog) return "escapeEditorDialog";
  if (s.editorBack()) return "editor";
  if (s.navDepth > 0) return "previousDocument";
  if (!s.onWelcome) return "closeDocument";
  return "leave";
}
