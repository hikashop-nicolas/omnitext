// The shell's mutable state, in one module so the UI pieces and their tests can share it.
import type { EditorResolution } from "../core/types";
import type { Session } from "./session";

export interface AppState {
  /** The open document, or null before the first mount. */
  session: Session | null;
  /** The views the open document can be shown in (the View switcher's choices). */
  viewChoices: EditorResolution[];
}

export const state: AppState = { session: null, viewChoices: [] };
