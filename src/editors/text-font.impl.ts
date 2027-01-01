import { BASE_FONTS, createFontSelect, type FontSelect } from "fontshelf";
import { t } from "../i18n";
import { richdocFonts } from "./richdoc-fonts";
import { type FontUse, savedFont, storeFont } from "./text-font";

export { setFontLocale } from "fontshelf";

// Fixed-width fonts that come with systems and editors; the picker keeps those this device has.
const MONO_FONTS = [
  "Andale Mono", "Cascadia Code", "Cascadia Mono", "Consolas", "DejaVu Sans Mono", "Droid Sans Mono", "Fira Code", "Hack",
  "JetBrains Mono", "Lucida Console", "Menlo", "Monaco", "Noto Sans Mono", "Roboto Mono", "SF Mono", "Source Code Pro", "Ubuntu Mono",
];

/** The font list of the other editors (device fonts, font files, web fonts after consent), for a text editor. */
export function fontSelect(use: FontUse, wrap: HTMLElement): FontSelect {
  const family = savedFont(use);
  const p = createFontSelect({
    none: t("code.defaultFont"),
    docFonts: family ? [family] : [],
    base: use === "code" ? [...MONO_FONTS, ...BASE_FONTS] : BASE_FONTS,
    ...richdocFonts(),
    container: wrap, // so the dialogs show in fullscreen too
    apply: (f) => storeFont(use, f),
  });
  p.set(family);
  return p;
}
