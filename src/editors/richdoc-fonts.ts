import { remoteFontsInBuild } from "./ui/remote-fonts";

// Font sources for the richdoc editors. "Get more fonts" (Google Fonts) is off in builds
// without remote fonts (F-Droid); "Show my fonts" stays on everywhere.
export function richdocFonts(): { remote: false | { provider: "google" } } {
  return { remote: remoteFontsInBuild() ? { provider: "google" } : false };
}
