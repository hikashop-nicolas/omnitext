// A row of keys above the on-screen keyboard while a spreadsheet cell is focused on a touch screen:
// arrows, Tab, Enter, Escape and one-shot Shift, Ctrl and Alt, which phone keyboards lack (#112).
// The keys are sent as keydown events to the focused field, where the sheet's own handlers act.
import { t } from "../i18n";

export type SheetKey = "Escape" | "Tab" | "ArrowLeft" | "ArrowUp" | "ArrowDown" | "ArrowRight" | "Enter";
export type Modifier = "shift" | "ctrl" | "alt";
export interface Mods { shift: boolean; ctrl: boolean; alt: boolean }

const ours = new WeakSet<Event>();

/** Send a key to a field as the sheet would receive it from a keyboard; true when a handler took it. */
export function sendKey(target: HTMLElement, key: string, mods: Mods): boolean {
  const init = { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, shiftKey: mods.shift, ctrlKey: mods.ctrl, altKey: mods.alt, bubbles: true, cancelable: true, composed: true };
  const down = new KeyboardEvent("keydown", init);
  ours.add(down);
  target.dispatchEvent(down);
  const up = new KeyboardEvent("keyup", init);
  ours.add(up);
  target.dispatchEvent(up);
  return down.defaultPrevented;
}

const isField = (e: Element | null): e is HTMLInputElement | HTMLTextAreaElement =>
  e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement;

/**
 * A key no handler took does what a real key would have done in a text field: a synthetic event
 * moves no caret, so the caret moves here. Tab, which the sheet leaves to the browser, moves a
 * cell along by leaving the text at its edge first, where the arrow keys step out of the cell.
 */
export function pressKey(target: HTMLElement, key: SheetKey, mods: Mods): void {
  if (key === "Tab" && isField(target)) {
    if (sendKey(target, "Tab", mods)) return;
    const at = mods.shift ? 0 : target.value.length;
    target.setSelectionRange(at, at);
    sendKey(target, mods.shift ? "ArrowLeft" : "ArrowRight", { shift: false, ctrl: false, alt: false });
    return;
  }
  // Excel's Shift+Enter goes up a cell; the sheet only knows Enter, which goes down.
  if (key === "Enter" && mods.shift && isField(target) && target.closest("td")) {
    sendKey(target, "ArrowUp", { shift: false, ctrl: false, alt: false });
    return;
  }
  if (sendKey(target, key, mods) || !isField(target)) return;
  if (key !== "ArrowLeft" && key !== "ArrowRight") return;
  const len = target.value.length;
  const start = target.selectionStart ?? len, end = target.selectionEnd ?? len;
  const dir = target.selectionDirection === "backward" ? "backward" : "forward";
  const focus = dir === "backward" ? start : end, anchor = dir === "backward" ? end : start;
  const moved = Math.max(0, Math.min(len, (mods.shift ? focus : key === "ArrowLeft" ? start : end) + (key === "ArrowLeft" ? -1 : 1)));
  if (!mods.shift) {
    const at = start !== end ? (key === "ArrowLeft" ? start : end) : moved;
    target.setSelectionRange(at, at);
  } else target.setSelectionRange(Math.min(anchor, moved), Math.max(anchor, moved), moved < anchor ? "backward" : "forward");
}

const KEYS: { key: SheetKey | Modifier; cap: () => string; label: () => string }[] = [
  { key: "Escape", cap: () => "Esc", label: () => t("sheet.keyEsc") },
  { key: "Tab", cap: () => "⇥", label: () => t("sheet.keyTab") },
  { key: "shift", cap: () => "⇧", label: () => t("sheet.keyShift") },
  { key: "ctrl", cap: () => t("sheet.keyCtrl"), label: () => t("sheet.keyCtrl") },
  { key: "alt", cap: () => t("sheet.keyAlt"), label: () => t("sheet.keyAlt") },
  { key: "ArrowLeft", cap: () => "←", label: () => t("sheet.keyLeft") },
  { key: "ArrowUp", cap: () => "↑", label: () => t("sheet.keyUp") },
  { key: "ArrowDown", cap: () => "↓", label: () => t("sheet.keyDown") },
  { key: "ArrowRight", cap: () => "→", label: () => t("sheet.keyRight") },
  { key: "Enter", cap: () => "↵", label: () => t("sheet.keyEnter") },
];
const MODS: readonly string[] = ["shift", "ctrl", "alt"];

/**
 * Show the key row under `root` while one of its text fields has the focus. `enabled` is read at
 * each focus, so turning the setting off takes effect at once. Returns the cleanup.
 */
export function attachSheetKeys(root: HTMLElement, enabled: () => boolean, w?: Window): () => void {
  const win = w ?? (typeof window === "undefined" ? undefined : window);
  if (!win?.document?.body) return () => {}; // no screen to put keys on (a test peer)
  const doc = win.document;
  const bar = doc.createElement("div");
  bar.className = "ot-sheet-keys";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", t("sheet.keys"));
  bar.hidden = true;
  const armed: Mods = { shift: false, ctrl: false, alt: false };
  const buttons = new Map<string, HTMLButtonElement>();
  const paint = (): void => {
    for (const m of MODS) buttons.get(m)?.setAttribute("aria-pressed", String(armed[m as Modifier]));
  };
  const disarm = (): void => {
    armed.shift = armed.ctrl = armed.alt = false;
    paint();
  };
  const field = (): HTMLElement | null => {
    const a = doc.activeElement;
    return isField(a) && root.contains(a) && !a.readOnly && !a.disabled ? a : null;
  };
  for (const k of KEYS) {
    const b = doc.createElement("button");
    b.type = "button";
    b.className = "ot-sheet-key";
    b.textContent = k.cap();
    b.setAttribute("aria-label", k.label());
    if (MODS.includes(k.key)) b.setAttribute("aria-pressed", "false");
    // The field keeps the focus, so the on-screen keyboard stays open.
    b.addEventListener("pointerdown", (e) => e.preventDefault());
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", () => {
      if (MODS.includes(k.key)) {
        armed[k.key as Modifier] = !armed[k.key as Modifier];
        paint();
        return;
      }
      const f = field();
      if (!f) return;
      pressKey(f, k.key as SheetKey, { ...armed });
      disarm();
    });
    buttons.set(k.key, b);
    bar.appendChild(b);
  }
  doc.body.appendChild(bar);

  // With Ctrl or Alt held on the row, the next letter typed on the phone keyboard is a shortcut.
  const typed = (e: Event, ch: string | null | undefined): void => {
    if (!(armed.ctrl || armed.alt) || !ch || [...ch].length !== 1 || ours.has(e)) return;
    const f = field();
    if (!f || !f.contains(e.target as Node)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const mods = { ...armed };
    disarm();
    const key = ch.toLowerCase();
    if (sendKey(f, key, mods) || !mods.ctrl || !isField(f)) return;
    // A synthetic Ctrl+A/C/X does nothing by itself: do what the browser does.
    if (key === "a") f.select();
    else if (key === "c" || key === "x") doc.execCommand(key === "c" ? "copy" : "cut");
  };
  const onBeforeInput = (e: InputEvent): void => {
    if (e.inputType === "insertText") typed(e, e.data);
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) typed(e, e.key);
  };
  root.addEventListener("beforeinput", onBeforeInput, true);
  root.addEventListener("keydown", onKeyDown, true);

  // Above the keyboard: the visual viewport's bottom, which the keyboard pushes up.
  const place = (): void => {
    const vv = win.visualViewport;
    const bottom = vv ? Math.max(0, win.innerHeight - (vv.offsetTop + vv.height)) : 0;
    bar.style.bottom = `${bottom}px`;
    // The focused cell stays clear of the row.
    const f = field();
    if (!f || bar.hidden) return;
    const over = f.getBoundingClientRect().bottom - bar.getBoundingClientRect().top + 8;
    if (over > 0) f.closest<HTMLElement>(".sheetedit-grid")?.scrollBy(0, over);
  };
  let hideTimer = 0;
  const update = (): void => {
    win.clearTimeout(hideTimer);
    const show = !!field() && enabled() && !!win.matchMedia?.("(pointer: coarse)").matches;
    if (show) {
      bar.hidden = false;
      place();
    } else {
      // Moving to the next cell blurs one field before focusing the next: wait before hiding.
      hideTimer = win.setTimeout(() => {
        if (field() && enabled()) return;
        bar.hidden = true;
        disarm();
      }, 150);
    }
  };
  root.addEventListener("focusin", update);
  root.addEventListener("focusout", update);
  win.visualViewport?.addEventListener("resize", place);
  win.visualViewport?.addEventListener("scroll", place);
  win.addEventListener("resize", place);
  return () => {
    win.clearTimeout(hideTimer);
    root.removeEventListener("beforeinput", onBeforeInput, true);
    root.removeEventListener("keydown", onKeyDown, true);
    root.removeEventListener("focusin", update);
    root.removeEventListener("focusout", update);
    win.visualViewport?.removeEventListener("resize", place);
    win.visualViewport?.removeEventListener("scroll", place);
    win.removeEventListener("resize", place);
    bar.remove();
  };
}
