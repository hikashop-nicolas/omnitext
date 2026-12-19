// The app's own keyboard shortcuts: which action a key press asks for, if any.
import { stepKey } from "./siblings";

export type HostAction = "prevFile" | "nextFile" | "newDocument" | "close" | "openFolder" | "settings" | "save" | "open" | "palette" | "print";

type Keys = Pick<KeyboardEvent, "key" | "code" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey"> & { getModifierState?(k: string): boolean };

// Plain Cmd/Ctrl+N belongs to the browser (new window), so New document adds Alt.
// Editors ignore every Alt combination, so Cmd/Ctrl+Alt is the host's own namespace.
const ALT_KEYS: Record<string, HostAction> = { KeyN: "newDocument", KeyW: "close", KeyF: "openFolder", Comma: "settings" };
const KEYS: Record<string, HostAction> = { s: "save", o: "open", k: "palette", p: "print" };

export function hostShortcut(e: Keys, hasSiblings: boolean): HostAction | null {
  const step = hasSiblings ? stepKey(e) : 0;
  if (step) return step < 0 ? "prevFile" : "nextFile";
  if (!(e.metaKey || e.ctrlKey) || e.shiftKey) return null;
  // AltGr reads as Ctrl+Alt on Windows and types letters such as the Polish ń (AltGr+N).
  if (e.altKey) return e.getModifierState?.("AltGraph") ? null : (ALT_KEYS[e.code] ?? null);
  return KEYS[e.key.toLowerCase()] ?? null;
}
