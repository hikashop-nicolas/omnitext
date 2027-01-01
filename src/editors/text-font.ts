import { getLocale } from "../i18n";
import { svgIcon } from "./text-zoom";

// The font the text editors show their text in: one choice for plain text and code, one for rich
// Markdown. It is a setting of this device. Files never store it, and other documents keep their own.

export type FontUse = "code" | "markdown";
const FONT_KEY = "omnitext:editorFont:";
// On the page's root, where every open editor reads them (baseTheme, largetext, milkdown).
const VARS: Record<FontUse, string> = { code: "--ot-code-font", markdown: "--ot-markdown-font" };
const FALLBACK: Record<FontUse, string> = {
  code: "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace",
  markdown: "system-ui, sans-serif",
};
/** For a stylesheet: the chosen font, or the one the code editors always had. */
export const CODE_FONT = `var(${VARS.code}, ${FALLBACK.code})`;

const chosen: Partial<Record<FontUse, string>> = {};
type Follower = (family: string) => void;
const followers: Record<FontUse, Set<Follower>> = { code: new Set(), markdown: new Set() };

function show(use: FontUse, family: string): void {
  chosen[use] = family;
  const root = document.documentElement;
  if (family) root.style.setProperty(VARS[use], `"${family.replace(/["\\]/g, "\\$&")}", ${FALLBACK[use]}`);
  else root.style.removeProperty(VARS[use]);
  root.toggleAttribute(`data-${use}-font`, !!family);
}

/** The font chosen for this use; empty for the default one. */
export function savedFont(use: FontUse): string {
  const known = chosen[use];
  if (known !== undefined) return known;
  let family = "";
  try {
    family = localStorage.getItem(FONT_KEY + use) ?? "";
  } catch {
    // storage off: the default font
  }
  show(use, family);
  return family;
}

export function storeFont(use: FontUse, family: string): void {
  show(use, family);
  for (const f of followers[use]) f(family);
  try {
    if (family) localStorage.setItem(FONT_KEY + use, family);
    else localStorage.removeItem(FONT_KEY + use);
  } catch {
    // private mode or storage off: the font lasts until the page closes
  }
}

/** Told when the font changes, and when one that had to load is there: text then measures differently. */
export function followFont(use: FontUse, f: Follower): () => void {
  followers[use].add(f);
  const loaded = (): void => {
    if (savedFont(use)) f(savedFont(use));
  };
  document.fonts?.addEventListener?.("loadingdone", loaded);
  return () => {
    followers[use].delete(f);
    document.fonts?.removeEventListener?.("loadingdone", loaded);
  };
}

// Lucide's "a-large-small"
const FONT_ICON = '<path d="M21 14h-5"/><path d="M16 16v-3.5a2.5 2.5 0 0 1 5 0V16"/><path d="M4.5 13h6"/><path d="m3 16 4.5-9 4.5 9"/>';

/** The status bar's font button: an icon with the system's own list under it, as on the other editors' toolbars. */
export class FontButton {
  readonly el = document.createElement("span");
  private disposed = false;
  private undo: (() => void) | null = null;

  constructor(use: FontUse, wrap: HTMLElement) {
    savedFont(use);
    this.el.className = "cm-statusbar-btn ot-font-btn";
    this.el.innerHTML = svgIcon(FONT_ICON);
    // The font service comes after the text is up; it also brings back a font loaded from a file.
    void import("./text-font.impl").then(async (m) => {
      await m.setFontLocale(getLocale());
      if (this.disposed) return;
      const p = m.fontSelect(use, wrap);
      this.el.append(p.select);
      const off = followFont(use, (family) => p.set(family));
      this.undo = () => {
        off();
        p.teardown();
      };
    }, () => undefined); // offline before it was ever fetched: the saved font still applies if installed
  }

  dispose(): void {
    this.disposed = true;
    this.undo?.();
    this.undo = null;
  }
}
