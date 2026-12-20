import type { EventBus } from "../core/types";
import { carryOver, type MountOpts } from "./session";
import { state } from "./state";

const PREF_KEY = "omnitext:prefEditor";

/** Per-format editor preference, persisted so a choice (e.g. "edit CSV as a table") sticks. */
export function editorPrefs(storage: Pick<Storage, "getItem" | "setItem">) {
  const prefs = load();
  function load(): Record<string, string> {
    try {
      return JSON.parse(storage.getItem(PREF_KEY) ?? "{}") as Record<string, string>;
    } catch {
      return {};
    }
  }
  return {
    get: (formatId: string): string | undefined => prefs[formatId],
    remember(formatId: string, editorId: string): void {
      prefs[formatId] = editorId;
      try {
        storage.setItem(PREF_KEY, JSON.stringify(prefs));
      } catch {
        /* ignore */
      }
    },
  };
}

/** What switching views needs from the app, passed in so it can be tested on its own. */
export interface ViewDeps {
  mountDoc(opts: MountOpts): Promise<boolean>;
  events: Pick<EventBus, "runHook">;
  prefs: { remember(formatId: string, editorId: string): void };
  updateUI(): void;
}

export function viewSwitch(deps: ViewDeps) {
  async function changeEditor(
    editorId: string,
    opts: { force?: boolean; remember?: boolean } = {},
  ): Promise<void> {
    if (!state.session?.editor || (editorId === state.session.editorId && !opts.force)) return;
    // Switch protocol: serialize current model to canonical text, then remount. The
    // hook lets future tools veto or warn on a lossy hand-off. Binary formats have no text,
    // so carry the current bytes across the switch (e.g. image viewer -> image editor);
    // otherwise the new editor receives no image and fails to load.
    const from = state.session;
    const text = state.session.editor.getText();
    const switchBytes = state.session.binary ? ((await state.session.editor.getBytes?.()) ?? null) : null;
    if (state.session !== from) return; // another document opened meanwhile
    const carry = carryOver(from);
    const ctx = await deps.events.runHook("willChangeEditor", {
      sessionId: state.session.id,
      toEditor: editorId,
      cancel: false,
    });
    if (ctx.cancel || state.session !== from) return;
    // Remembered as the choice for this format, unless the switch was not the person's:
    // following a collaboration session into its editor must not rewrite their default.
    if (state.session.formatId && opts.remember !== false) {
      deps.prefs.remember(state.session.formatId, editorId);
    }
    const switched = await deps.mountDoc({
      text,
      bytes: switchBytes,
      binary: state.session.binary,
      mime: state.session.mime,
      filename: state.session.filename,
      encoding: state.session.encoding,
      uri: state.session.uri,
      fileHandle: state.session.fileHandle,
      formatId: state.session.formatId,
      editorId,
      carry,
      forceFresh: opts.force,
    });
    if (switched) deps.updateUI();
  }

  /** Rebuild the view for a new palette: surfaces that sample colors at mount pick it up no other way. */
  function remountForTheme(): void {
    if (state.session?.editorId && !state.session.binary) void changeEditor(state.session.editorId, { force: true });
  }

  return { changeEditor, remountForTheme };
}
