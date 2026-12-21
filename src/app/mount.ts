import { textLineEnding } from "../core/encoding";
import { scrubLongScrolls } from "../ui/scrubber";
import type { OmnitextEngine } from "../core/engine";
import { GENERIC_BINARY, GENERIC_LARGE_TEXT } from "../core/generic-formats";
import { traceArchiveFormat } from "../core/route-open";
import type { EditorInstance, EditorResolution, FormatDescriptor, FormatModule } from "../core/types";
import { welcomeWanted } from "../core/welcome";
import { marker as heavyMarker, memoryBudget, openRisk, override as heavyOverride, viewCost, type OpeningMarker } from "./heavy-open";
import { dirtyAfterSwitch, type MountOpts, type Session } from "./session";
import { state } from "./state";

/** One editor kept alive for the document on screen, hidden while another view shows it. */
export interface LiveEditor {
  instance: EditorInstance;
  el: HTMLElement;
  text: string; // the content this editor currently reflects
}

/** What mounting needs from the app, passed in so it can be tested on its own. */
export interface MountDeps {
  engine: Pick<OmnitextEngine, "formats" | "editors" | "events" | "detect" | "resolve" | "editorChoices" | "fallbackEditorId" | "binaryFallbackEditorId" | "notificationSink" | "host">;
  editorEl: HTMLElement;
  loading: { begin(name: string | null): void; paint(name: string | null): Promise<void>; end(): void };
  viewSwitcher: { release(): void; populate(choices: EditorResolution[], currentId: string): void; place(instance: EditorInstance): void };
  /** The view this format was last switched to, if any. */
  preferredEditor(formatId: string): string | undefined;
  /** An open the user asked for runs (see keepingCurrent): the outgoing document is kept. */
  keeping(): boolean;
  /** Keep the outgoing document in Previous documents; false when there is nothing to keep. */
  park(prev: Session): boolean;
  dropCleanCopies(nativeUri: string | null | undefined): unknown;
  /** Drop a recovery copy. */
  forget(id: string): Promise<unknown>;
  flushPosition(): void;
  officeHistoryBytes(s: Session, bytes?: Uint8Array | null): Uint8Array | undefined;
  isNative(): boolean;
  chooseBetween(title: string, body: string, first: string, second: string): Promise<"first" | "second" | null>;
  showWelcome(): void;
  hideWelcome(): void;
  setReason(text: string): void;
  setFormatLabel(formatId: string | null): void;
  setStatus(message: string): void;
  updateUI(): void;
  scheduleAutosave(): void;
  editorLabel(id: string): string;
  formatSize(mb: number | undefined): string;
  t(key: string, vars?: Record<string, string>): string;
}

export function mounter(deps: MountDeps) {
  // Per-document editor cache: switching keeps the previous editor alive (hidden) instead
  // of disposing it, so its undo history survives a "switch away and come back" (when the
  // content has not changed since). Editing in another view recreates this one on return.
  // All entries are disposed when a different document is opened.
  const liveEditors = new Map<string, LiveEditor>();
  function disposeLiveEditors(): void {
    for (const { instance } of liveEditors.values()) {
      try {
        instance.dispose();
      } catch {
        /* ignore */
      }
    }
    liveEditors.clear();
  }

  // Bumped by every mountDoc: an open that is no longer the latest stops at its next await.
  let openSeq = 0;

  /** Mounts a document; false when a later open superseded this one (nothing was changed). */
  async function mountDoc(opts: MountOpts): Promise<boolean> {
    const seq = ++openSeq;
    const superseded = (): boolean => seq !== openSeq;
    const binary = !!opts.binary;
    const carry = opts.carry;
    const isSwitch = !!carry;
    if (!isSwitch) deps.loading.begin(opts.filename ?? null);
    const text = opts.text ?? "";
    const bytes = opts.bytes ?? null;

    // Resolve the format descriptor (explicit id, else detection on the text).
    let descriptor: FormatDescriptor | null = null;
    if (opts.formatId) {
      descriptor = deps.engine.formats.byId(opts.formatId) ?? null;
    } else if (!binary) {
      const filename = opts.filename ?? undefined;
      const sample = text.slice(0, 8192);
      const hit = deps.engine.detect(filename !== undefined ? { filename, sample } : { sample });
      descriptor = hit?.descriptor ?? null;
    }
    // An archive of traces opens on one timeline; the archive list stays one switch away.
    if (descriptor?.manifest.nativeEditor === "archive" && !isSwitch && !opts.editorId && (opts.blob || bytes)) {
      descriptor = (await traceArchiveFormat(deps.engine.formats, opts.blob ?? new Blob([bytes as BlobPart]), opts.filename ?? "")) ?? descriptor;
      if (superseded()) return false;
    }
    const formatId = descriptor?.manifest.id ?? null;

    // Choose the editor: explicit, else a saved per-format preference, else resolution.
    const choices = deps.engine.editorChoices(descriptor);
    const wantEditorId = opts.editorId ?? (formatId ? deps.preferredEditor(formatId) : undefined);
    let chosen =
      choices.find((c) => c.editor.manifest.id === wantEditorId) ?? deps.engine.resolve(descriptor);

    // A large text file in a view that needs many times its size in memory: the person chooses
    // first. After a crash during such an open, the view picked then applies once.
    let heavy: OpeningMarker | null = null;
    const textChoice = choices.find((c) => c.editor.manifest.id === deps.engine.fallbackEditorId);
    if (!binary && textChoice && opts.filename) {
      const size = opts.srcBytes?.byteLength ?? text.length;
      const forced = isSwitch ? null : heavyOverride.take(localStorage, opts.filename);
      const picked = forced ? choices.find((c) => c.editor.manifest.id === forced) : undefined;
      if (picked) chosen = picked;
      else {
        const editorId = chosen.editor.manifest.id;
        const budget = memoryBudget((navigator as { deviceMemory?: number }).deviceMemory, deps.isNative());
        const risk = openRisk(editorId, size, budget);
        if (risk === "ask") {
          const view = deps.editorLabel(editorId);
          const memory = deps.formatSize((viewCost(editorId, size) ?? 0) / 1e6);
          const body = deps.t("large.body", { name: opts.filename, size: deps.formatSize(size / 1e6), view, memory });
          const answer = await deps.chooseBetween(deps.t("large.title"), body, deps.t("large.openText"), deps.t("large.openIn", { view }));
          if (superseded()) return false;
          if (answer !== "second") {
            if (isSwitch) return false;
            chosen = textChoice;
          }
        }
        if (risk && chosen !== textChoice) heavy = { name: opts.filename, size, editorId };
      }
    }

    // Load the (lazy) implementations.
    let formatModule: FormatModule | null = null;
    try {
      if (descriptor) formatModule = await descriptor.load();
    } catch (e) {
      console.error("format load failed", e);
      deps.engine.notificationSink.error(deps.t("notify.formatLoadFailed", { format: formatId ?? "" }));
    }
    if (superseded()) return false;

    // Pre-parse content into the format's model (from text or bytes) for the editor. The text
    // view edits the text itself: a large CSV opened there must not build every row too.
    let model: unknown = text;
    let parseError: unknown = null;
    if (formatModule && (binary || chosen.view !== "text")) {
      try {
        model = binary
          ? (formatModule.parseBinary?.(bytes ?? new Uint8Array())?.model ?? null)
          : formatModule.textModel ? text : formatModule.parse(text).model;
      } catch (e) {
        console.error("parse failed", e);
        parseError = e;
        deps.engine.notificationSink.error(deps.t("notify.readFailed", { what: formatId ?? deps.t("notify.documentWord") }));
      }
    }

    // A chunk can fail to load (e.g. a stale page after a redeploy). Degrade to the text
    // editor instead of wedging, and tell the user.
    let editorModule;
    try {
      editorModule = await chosen.editor.load();
    } catch (e) {
      console.error("editor load failed", e);
      // A binary document has no text to show: its last resort is the hex viewer.
      const fallbackId = binary ? deps.engine.binaryFallbackEditorId : deps.engine.fallbackEditorId;
      const fallback = fallbackId ? deps.engine.editors.byId(fallbackId) : undefined;
      if (!fallback || chosen.editor.manifest.id === fallbackId) throw e;
      deps.engine.notificationSink.warn(
        deps.t("notify.editorLoadFailed", { editor: deps.editorLabel(chosen.editor.manifest.id) }),
      );
      chosen = { editor: fallback, view: binary ? "binary" : "text", reason: "fallback" };
      editorModule = await fallback.load();
    }
    // The editor parses its document synchronously inside mount(), so a timer cannot fire during
    // it: for anything sizeable, put the indicator on screen before starting.
    const size = bytes?.length ?? opts.blob?.size ?? text.length;
    if (!isSwitch && size > 100_000) await deps.loading.paint(opts.filename ?? null);
    // The last await: from here on this open owns the session and the screen.
    if (superseded()) return false;
    deps.flushPosition(); // the outgoing editor's last position, while it is still on screen
    const targetId = chosen.editor.manifest.id;
    // Before the outgoing editor is hidden or disposed: the button must not go with it.
    deps.viewSwitcher.release();
    const previous = state.session;
    // An open the user asked for keeps the outgoing document in Previous documents.
    const kept = !isSwitch && deps.keeping() && !opts.fallbackMount && !!previous && deps.park(previous);
    if (!isSwitch) {
      // New document (open / create / restore): drop every cached editor and start clean.
      if (!kept) disposeLiveEditors();
      deps.editorEl.innerHTML = "";
      deps.dropCleanCopies(opts.links?.nativeUri);
    } else if (state.session?.editorId) {
      // View switch: record what the outgoing editor now holds, then hide (keep alive).
      const cur = liveEditors.get(state.session.editorId);
      if (cur) {
        cur.text = text;
        cur.el.style.display = "none";
      }
    }

    // Reuse a cached editor only when its content still matches (so its undo survives);
    // otherwise build a fresh one.
    const cached = isSwitch && !binary && !opts.forceFresh ? liveEditors.get(targetId) : undefined;
    const reuse = !!cached && cached.text === text;
    let instance: EditorInstance;
    let mountEl: HTMLElement | null = null;
    if (cached && reuse) {
      instance = cached.instance;
      cached.el.style.display = "";
    } else {
      // Dispose any existing instance under this id before replacing it. For a forced
      // remount of a binary/read-only editor (e.g. a theme change) `cached` is undefined
      // yet a live instance still sits in the map; without disposing it the old editor
      // leaks and keeps running (a second media player, its AudioContext + decoder + subtitle
      // worker all alive), overlapping the new one.
      const stale = cached ?? liveEditors.get(targetId);
      if (stale) {
        try {
          stale.instance.dispose();
        } catch {
          /* ignore */
        }
        stale.el.remove();
        liveEditors.delete(targetId);
      }
      mountEl = document.createElement("div");
      mountEl.style.height = "100%";
      // Editors and their documents keep left to right; the shell around them follows the locale.
      mountEl.dir = "ltr";
      deps.editorEl.appendChild(mountEl);
      instance = editorModule.create(deps.engine.host("app"));
    }

    // A different document gets a session of its own. Reusing the id left the previous document's
    // recovery copy under it: open an xlsx, then a Markdown file you never edit, and every reload
    // brought the xlsx back. When the user was looking at a document and moved on (Open, New, a tile),
    // its copy is dropped with it: they either saved it or agreed to discard it. At launch there is
    // no such document, and unsaved work waiting to be recovered is left alone.
    const freshDoc = !isSwitch && !opts.recovered;
    if (freshDoc && !kept && previous?.editor && previous.id) void deps.forget(previous.id).catch(() => undefined);
    // Large text read from inside an archive cannot be written back into it: shown, not edited.
    const largeInArchive = formatId === GENERIC_LARGE_TEXT && !!(opts.links?.archive ?? carry?.archive);
    state.session = {
      id: opts.sessionId ?? carry?.id ?? (freshDoc ? crypto.randomUUID() : (previous?.id ?? crypto.randomUUID())),
      uri: opts.uri ?? null,
      filename: opts.filename,
      formatId,
      encoding: opts.encoding,
      editor: instance,
      editorId: targetId,
      fileHandle: opts.fileHandle ?? null,
      lastSavedText: binary ? "" : text,
      dirty: false,
      binary,
      mime: opts.mime ?? descriptor?.manifest.mimeTypes?.[0] ?? null,
      readOnly: !!chosen.editor.manifest.readOnly || !!descriptor?.manifest.readOnly || largeInArchive,
      unprintable: !!chosen.editor.manifest.unprintable,
      secret: !!chosen.editor.manifest.secret || !!(opts.links?.lock ?? carry?.lock) || !!(opts.links?.archive ?? carry?.archive)?.lock,
      gzipName: opts.gzipName ?? carry?.gzipName ?? null,
      srcBytes: opts.srcBytes ?? carry?.srcBytes ?? null,
      blob: opts.blob ?? carry?.blob ?? null,
      nativeUri: opts.links?.nativeUri ?? carry?.nativeUri ?? null,
      nativeWritable: opts.links?.nativeWritable ?? carry?.nativeWritable ?? false,
      archive: opts.links?.archive ?? carry?.archive,
      lock: opts.links?.lock ?? carry?.lock,
      siblings: opts.links?.siblings ?? carry?.siblings,
      lossAccepted: carry?.lossAccepted,
      srcBinary: isSwitch ? (previous?.srcBinary ?? null) : binary ? bytes : null,
      touched: isSwitch ? !!previous?.touched : false,
    };
    const mountedId = state.session.id;
    // The opened file's line ending, for the status-bar indicator and for saving (text documents
    // only). An editor that writes LF hands over text that has lost it: keep the one known.
    if (!binary) {
      state.session.lineEnding = opts.lineEnding ?? (isSwitch ? previous?.lineEnding : undefined) ?? textLineEnding(text);
    }

    if (mountEl) {
      liveEditors.set(targetId, { instance, el: mountEl, text });
      // Still there at the next start if the app dies opening it; released once the view has settled.
      if (heavy) heavyMarker.set(localStorage, heavy);
      try {
        instance.mount(mountEl, {
        text,
        bytes,
        blob: opts.blob ?? null,
        binary,
        mime: opts.mime ?? descriptor?.manifest.mimeTypes?.[0],
        filename: opts.filename ?? undefined,
        readFailure: opts.readFailure,
        model,
        format: formatModule,
        view: chosen.view,
        docOptions: opts.docOptions,
        ...(opts.restoreEdits ? { restoreEdits: opts.restoreEdits, restoreFailed: () => void deps.forget(mountedId).catch(() => undefined) } : {}),
        created: !!opts.created,
        readOnly: largeInArchive,
        onChange: () => {
          if (state.session?.editor !== instance) return;
          const s = state.session;
          s.touched = true;
          s.revision = (s.revision ?? 0) + 1;
          s.dirty = true;
          // View switching already snapshots the outgoing editor before hiding it.
          // An imported spreadsheet can change without changing its source text.
          if (!s.binary && !instance.deferTextComparison && !instance.saveConverts?.()) {
            s.dirty = !(instance.matchesText?.(s.lastSavedText) ?? (instance.getText() === s.lastSavedText));
          }
          deps.hideWelcome(); // typed straight into the blank start: the start screen has done its job
          deps.updateUI();
          deps.scheduleAutosave();
          deps.engine.events.emit("contentChanged", { sessionId: state.session.id });
        },
      });
        if (chosen.editor.manifest.scrubber) scrubLongScrolls(mountEl); // lives and goes with mountEl
      } catch (e) {
        // A throwing editor must not wedge the app: tell the user and fall back to a
        // safe surface (hex viewer for binary content, the text editor otherwise).
        if (heavy) heavyMarker.release(localStorage, heavy);
        deps.loading.end();
        console.error("editor mount failed", e);
        deps.engine.notificationSink.error(deps.t("notify.readFailed", { what: formatId ?? deps.t("notify.documentWord") }));
        try {
          instance.dispose();
        } catch {
          /* ignore */
        }
        mountEl.remove();
        liveEditors.delete(targetId);
        if (!opts.fallbackMount) {
          const err = parseError ?? e;
          const readFailure = formatId ? { format: formatId, message: String((err as Error)?.message ?? err).slice(0, 300) } : undefined;
          if (binary) return mountDoc({ ...opts, formatId: GENERIC_BINARY, editorId: null, fallbackMount: true, readFailure });
          return mountDoc({ ...opts, editorId: deps.engine.fallbackEditorId, fallbackMount: true });
        }
        return true;
      }
    }
    // A switch shows the same content but must not pretend it is saved.
    if (carry) {
      if (!binary) state.session.lastSavedText = carry.lastSavedText;
      state.session.dirty = dirtyAfterSwitch(carry, binary, binary ? "" : instance.getText());
    }
    if (opts.savedText !== undefined && !binary) state.session.lastSavedText = opts.savedText;
    if (opts.startDirty) state.session.dirty = true;
    if (heavy) {
      const settled = heavy;
      setTimeout(() => heavyMarker.release(localStorage, settled), 10_000);
    }
    deps.loading.end();
    const starting =
      !isSwitch &&
      welcomeWanted({ filename: opts.filename, text, binary, formatId, recovered: !!opts.recovered, created: !!opts.created });
    // A touch screen raises its keyboard for a focused editor, which would cover the start screen.
    if (!(starting && (deps.isNative() || matchMedia("(pointer: coarse)").matches))) instance.focus();
    if (starting) deps.showWelcome();
    else if (!isSwitch) deps.hideWelcome();

    const reasonKey = `app.reason.${chosen.reason}`;
    const reasonText = deps.t(reasonKey) === reasonKey ? chosen.reason : deps.t(reasonKey);
    deps.setReason(`${deps.editorLabel(chosen.editor.manifest.id)} · ${reasonText}`);
    deps.setFormatLabel(formatId);
    deps.viewSwitcher.populate(choices, chosen.editor.manifest.id);
    deps.viewSwitcher.place(instance);
    deps.updateUI();
    const opened = state.session;
    deps.engine.events.emit("documentOpened", {
      sessionId: opened.id, uri: opened.uri, formatId,
      historyBytes: freshDoc && !opened.dirty && !opened.touched ? deps.officeHistoryBytes(opened, opened.srcBinary) : undefined,
    });
    // No "ready" line for an ordinary open: it took a row of every screen to say nothing.
    deps.setStatus(
      opts.recovered ? deps.t("status.recovered")
      // A player or a viewer is plainly one: nobody opens a video expecting to edit it, and
      // the note only costs a row of the picture. Say it for the formats that do look
      // editable (slides, ebooks, RTF, raw photos), where the missing Save needs a reason.
      // A viewer with its own bars (a Power BI report) is plainly one too.
      : chosen.editor.manifest.readOnly && chosen.editor.manifest.quietStatus ? ""
      : state.session.readOnly ? (/^(audio|video|image)\//.test(state.session.mime ?? "") ? "" : deps.t("status.readOnly"))
      : "",
    );
    return true;
  }

  return {
    mountDoc,
    live: { get: (id: string) => liveEditors.get(id), delete: (id: string) => liveEditors.delete(id), disposeAll: disposeLiveEditors },
  };
}
