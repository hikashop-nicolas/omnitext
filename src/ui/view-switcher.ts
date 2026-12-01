// The View switcher: an eye button (bottom-right). One view hides it; with two a click
// toggles to the other; with three or more a click opens a small popover.
import { state } from "../app/state";
import type { EditorInstance, EditorRegistryReadonly, EditorResolution } from "../core/types";
import { adoptViewButton } from "../editors/own-bar";
import { t } from "../i18n";

/** An editor's friendly name from i18n, else its raw id. */
export function editorLabel(id: string): string {
  const key = `app.editors.${id}`;
  const label = t(key);
  return label === key ? id : label;
}

export interface ViewSwitcher {
  /** Give the button back to the status bar before the editor that holds it goes. */
  release(): void;
  /** Put the switcher in the shown editor's own bar when it has one, with its status items. */
  place(instance: EditorInstance): void;
  /** The views on offer for the document now shown in currentId. */
  populate(choices: EditorResolution[], currentId: string): void;
  isPopoverOpen(): boolean;
  closePopover(returnFocus?: boolean): void;
}

export function initViewSwitcher(deps: {
  editors: EditorRegistryReadonly;
  changeEditor(id: string): void;
  refreshStatusBar(): void;
}): ViewSwitcher {
  const $ = (id: string): HTMLElement => {
    const el = document.getElementById(id);
    if (!el) throw new Error(`missing #${id}`);
    return el;
  };
  const viewBtn = $("view-btn") as HTMLButtonElement;
  const viewLabelEl = $("view-label");
  const statusEl = $("status");
  const encBtnEl = $("enc-btn");
  let releaseButton: (() => void) | null = null;
  let pop: HTMLElement | null = null;

  function closePopover(returnFocus = false): void {
    pop?.remove();
    pop = null;
    viewBtn.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", onOutside, true);
    if (returnFocus) viewBtn.focus();
  }
  function onOutside(e: Event): void {
    const target = e.target as Node;
    if (pop && !pop.contains(target) && !viewBtn.contains(target)) closePopover();
  }
  function openPopover(): void {
    if (pop) {
      closePopover(true);
      return;
    }
    const el = document.createElement("div");
    el.className = "view-pop";
    el.setAttribute("role", "menu");
    for (const c of state.viewChoices) {
      const id = c.editor.manifest.id;
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "menuitem");
      b.textContent = editorLabel(id);
      if (id === state.session?.editorId) {
        b.className = "is-current";
        b.setAttribute("aria-current", "true");
      }
      b.addEventListener("click", () => {
        closePopover(true);
        deps.changeEditor(id);
      });
      el.appendChild(b);
    }
    // Keyboard: arrows move between items, Home/End jump, Escape closes and returns focus.
    el.addEventListener("keydown", (e) => {
      const items = [...el.querySelectorAll<HTMLElement>("button")];
      const i = items.indexOf(document.activeElement as HTMLElement);
      if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
      else if (e.key === "Home") { e.preventDefault(); items[0]?.focus(); }
      else if (e.key === "End") { e.preventDefault(); items[items.length - 1]?.focus(); }
      else if (e.key === "Escape") { e.preventDefault(); closePopover(true); }
    });
    document.body.appendChild(el);
    pop = el;
    viewBtn.setAttribute("aria-expanded", "true");
    const r = viewBtn.getBoundingClientRect();
    el.style.left = `${Math.round(Math.min(r.left, window.innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${Math.round(r.top - el.offsetHeight - 6)}px`; // above the button
    (el.querySelector<HTMLElement>("button.is-current") ?? el.querySelector<HTMLElement>("button"))?.focus();
    setTimeout(() => document.addEventListener("pointerdown", onOutside, true), 0);
  }
  viewBtn.addEventListener("click", () => {
    const choices = state.viewChoices;
    if (choices.length <= 1) return;
    if (choices.length === 2) {
      const other = choices.find((c) => c.editor.manifest.id !== state.session?.editorId);
      if (other) deps.changeEditor(other.editor.manifest.id);
    } else {
      openPopover();
    }
  });

  const release = (): void => {
    releaseButton?.();
    releaseButton = null;
  };
  return {
    release,
    place(instance) {
      release();
      const slot = instance.viewSwitcherSlot?.();
      if (slot) releaseButton = adoptViewButton(slot);
      // the shown editor's own status bar controls, before the encoding and view buttons
      statusEl.querySelector(".status-items")?.remove();
      const items = instance.statusItems?.();
      if (items) {
        items.classList.add("status-items");
        statusEl.insertBefore(items, encBtnEl);
      }
      deps.refreshStatusBar();
    },
    populate(choices, currentId) {
      state.viewChoices = choices;
      viewBtn.hidden = choices.length <= 1 || !!deps.editors.byId(currentId)?.manifest.soleView; // nothing to switch to
      viewLabelEl.textContent = editorLabel(currentId);
      deps.refreshStatusBar();
    },
    isPopoverOpen: () => !!pop,
    closePopover,
  };
}
