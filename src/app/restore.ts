import type { OmnitextEngine } from "../core/engine";
import { GENERIC_LARGE_TEXT } from "../core/generic-formats";
import type { PieceEdits } from "../core/piece-doc";
import type { PickedDocument } from "../core/platform";
import type { DocSnapshot } from "../core/session-store";
import type { FsHandle, MountOpts, SessionLinks } from "./session";

type PermissionHandle = FileSystemFileHandle & {
  queryPermission?(o: { mode: string }): Promise<PermissionState>;
  requestPermission?(o: { mode: string }): Promise<PermissionState>;
};

/** What putting a crash-recovery copy back on screen needs from the app. */
export interface RestoreDeps {
  engine: Pick<OmnitextEngine, "formats" | "resolve">;
  mountDoc(opts: MountOpts): Promise<boolean>;
  /** Drop a recovery copy. */
  forget(id: string): Promise<unknown>;
  reopenDocumentNative(uri: string): Promise<PickedDocument | null>;
  isNative(): boolean;
  chooseBetween(title: string, body: string, first: string, second: string): Promise<"first" | "second" | null>;
  error(message: string): void;
  t(key: string, vars?: Record<string, string>): string;
}

export function restorer(deps: RestoreDeps) {
  /** A file too large to store came back with only its edits: reopen the file and put them back over it. */
  async function mountRecoveredEdits(last: DocSnapshot): Promise<boolean> {
    const name = last.filename ?? "";
    let edits = last.edits as PieceEdits;
    let file: File | null = null;
    let links: SessionLinks | undefined;
    const handle = last.fileHandle as PermissionHandle | null | undefined;
    if (last.nativeUri && deps.isNative()) {
      file = (await deps.reopenDocumentNative(last.nativeUri).catch(() => null))?.file ?? null;
      links = { nativeUri: last.nativeUri, nativeWritable: !!last.nativeWritable };
      // The app reads a fresh copy of the document, dated now: only its size and lines can be checked.
      const { modified: _copyTime, ...rest } = edits;
      edits = rest;
    } else if (handle) {
      if ((await handle.queryPermission?.({ mode: "readwrite" }).catch(() => "denied")) !== "granted") {
        // Reading the file again needs the person's say-so, and a click to ask the browser with.
        const answer = await deps.chooseBetween(deps.t("large.recoverTitle"), deps.t("large.recoverBody", { name }), deps.t("large.recoverOpen"), deps.t("large.recoverDiscard"));
        if (answer === "second") {
          await deps.forget(last.id).catch(() => undefined);
          return false;
        }
        if (answer !== "first" || (await handle.requestPermission?.({ mode: "readwrite" }).catch(() => "denied")) !== "granted") return false;
      }
      file = await handle.getFile().catch(() => null);
    }
    if (!file) {
      // A file manager's grant ends with the app: keep the edits for when the file is opened again.
      if (last.nativeUri && deps.isNative()) {
        deps.error(deps.t("large.recoverReopen", { name }));
        return false;
      }
      deps.error(deps.t("large.recoverChanged", { name }));
      await deps.forget(last.id).catch(() => undefined);
      return false;
    }
    return deps.mountDoc({
      blob: file,
      binary: true,
      formatId: GENERIC_LARGE_TEXT,
      filename: last.filename,
      encoding: last.encoding,
      uri: last.uri,
      fileHandle: (handle as unknown as FsHandle) ?? null,
      mime: last.mime,
      recovered: true,
      sessionId: last.id,
      restoreEdits: edits,
      ...(links ? { links } : {}),
    });
  }

  /** Put the crash-recovery snapshot back on screen; false if there was nothing to restore. */
  async function mountRecovered(last: DocSnapshot): Promise<boolean> {
    if (last.edits) return mountRecoveredEdits(last);
    // A recovered read-only viewer (media/image/archive) has nothing to restore; skip it
    // so it does not auto-reopen a large file that collides with the users own open.
    const recDesc = last.formatId ? deps.engine.formats.byId(last.formatId) : null;
    const recReadOnly = !!(recDesc && deps.engine.resolve(recDesc)?.editor?.manifest?.readOnly);
    // Recovered work is unsaved by definition, or it would not have been kept; shown as saved, it
    // could be dropped like a saved file. From a picked Android document it still saves back there.
    const native = { startDirty: true, ...(last.nativeUri ? { links: { nativeUri: last.nativeUri, nativeWritable: !!last.nativeWritable } } : {}) };
    if (last.binary && last.bytes?.length && !recReadOnly) {
      await deps.mountDoc({
        bytes: last.bytes,
        binary: true,
        filename: last.filename,
        encoding: last.encoding,
        uri: last.uri,
        formatId: last.formatId,
        mime: last.mime,
        recovered: true,
        sessionId: last.id,
        ...native,
      });
      return true;
    }
    if (last.text) {
      await deps.mountDoc({
        text: last.text,
        lineEnding: last.lineEnding,
        filename: last.filename,
        encoding: last.encoding,
        uri: last.uri,
        formatId: last.formatId,
        recovered: true,
        sessionId: last.id,
        ...native,
      });
      return true;
    }
    return false;
  }

  return { mountRecovered };
}
