// User settings, persisted in localStorage and shared with editor modules (e.g. the
// docx editor uses the name as the comment author).

const KEY = "omnitext:settings";

export type PageSize = "a4" | "letter";
export type Theme = "system" | "light" | "dark";
/** Whether AI features may download their model: ask on first use, or the stored answer. */
export type AiDownloads = "ask" | "allow" | "deny";

export interface Settings {
  name: string;
  /** Default page size for rich documents that declare none (richdoc), and for scores printed or exported to PDF. */
  pageSize: PageSize;
  /** Paginated (page cards) vs a single continuous page in the rich-document editor. */
  paginated: boolean;
  /** Spell check in the rich-document editor, as last turned on or off from its Review menu. */
  spellcheck: boolean;
  /** Spreadsheet formulas and numbers: the app language's way ("=SOMME(A1;0,5)" in French) or English. */
  sheetFormulas: "app" | "en";
  /** On a touch screen, a row of arrow, Tab, Enter and modifier keys above the keyboard in spreadsheets. */
  sheetKeys: boolean;
  /** Color theme: follow the OS, or force light/dark. */
  theme: Theme;
  /** In dark mode, show document pages, sheets and PDF pages dark too, instead of as authored. */
  darkDocuments: boolean;
  /**
   * A relay (TURN) server for collaboration, supplied by whoever is using the app.
   *
   * Most sessions never need one. It matters only for two peers whose networks cannot be
   * joined directly, which this app cannot fix for them: it runs no relay of its own, and
   * routing everyone's document through a server would undo the point of it.
   */
  turn?: { url: string; username: string; credential: string };
  /** OCR, translation, the writing assist and transcription fetch a model on first use. */
  aiDownloads: AiDownloads;
  /** The map editor's background tiles come from openstreetmap.org, the only thing a map
   *  file sends anywhere (the request carries z/x/y, never the file). */
  mapBasemap: AiDownloads;
  /** The score player's recorded instruments, downloaded per instrument when a score uses them. */
  instrumentSounds: AiDownloads;
  /** Pictures a Markdown, AsciiDoc or HTML document loads from the web. */
  webPictures: AiDownloads;
  /** The instrument family a multi-instrument score opens on ("" shows every part). */
  scoreInstrument: string;
  /** Delay of the MIDI keyboard and speakers for in-time practice, ms (scoredit's practice.latencyMs). */
  midiDelayMs: number;
  /** Delay of this device's sound the browser does not report, ms, for scores played in sync. */
  soundDelayMs: number;
}

const DEFAULTS: Settings = {
  name: "",
  pageSize: "a4",
  paginated: true,
  spellcheck: false,
  sheetFormulas: "app",
  sheetKeys: false,
  theme: "system",
  darkDocuments: false,
  turn: { url: "", username: "", credential: "" },
  aiDownloads: "ask",
  mapBasemap: "ask",
  instrumentSounds: "ask",
  webPictures: "ask",
  scoreInstrument: "",
  midiDelayMs: 0,
  soundDelayMs: 0,
};

export function getSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    /* ignore malformed settings */
  }
  return { ...DEFAULTS };
}

export function saveSettings(patch: Partial<Settings>): void {
  const next = { ...getSettings(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable; settings stay in-memory only */
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(SETTINGS_SAVED));
}

/** Fired on window after the settings were saved, for open editors to apply them. */
export const SETTINGS_SAVED = "omnitext-settings-saved";

/** The user's display name, or undefined if unset. */
export const userName = (): string | undefined => getSettings().name.trim() || undefined;
