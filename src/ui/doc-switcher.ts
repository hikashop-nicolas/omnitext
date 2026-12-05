// The Previous documents button: a dropdown of the documents kept this session.
// Picking one brings it back; each row has its own close button.
import type { DocList } from "../app/doc-list";
import { t } from "../i18n";

export interface DocSwitcher {
  isOpen(): boolean;
  close(returnFocus?: boolean): void;
  /** Show the button only when something is kept; refresh an open list. */
  refresh(): void;
}

export function initDocSwitcher(deps: {
  button: HTMLButtonElement;
  docs: DocList;
  pick(id: string): void;
  close(id: string): void;
  /** The open document, named at the top: a narrow toolbar has no room for its name. */
  current?(): { name: string; dirty: boolean } | null;
}): DocSwitcher {
  const { button, docs } = deps;
  const badge = button.querySelector<HTMLElement>(".doc-count");
  let pop: HTMLElement | null = null;

  function close(returnFocus = false): void {
    pop?.remove();
    pop = null;
    button.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", onOutside, true);
    if (returnFocus && !button.hidden) button.focus();
  }
  function onOutside(e: Event): void {
    const target = e.target as Node;
    if (pop && !pop.contains(target) && !button.contains(target)) close();
  }

  // Same dots as the toolbar's save state: green saved, amber unsaved; the words go to the label.
  function dot(dirty: boolean): HTMLElement {
    const el = document.createElement("span");
    el.className = dirty ? "doc-dot is-modified" : "doc-dot";
    el.setAttribute("aria-hidden", "true");
    return el;
  }
  const stateLabel = (name: string, dirty: boolean): string => `${name}, ${dirty ? t("app.unsavedShort") : t("app.allSaved")}`;

  function render(el: HTMLElement): void {
    el.textContent = "";
    const cur = deps.current?.();
    if (cur) {
      const head = document.createElement("div");
      head.className = "doc-current";
      const label = document.createElement("span");
      label.className = "doc-name";
      label.textContent = cur.name;
      head.append(dot(cur.dirty), label);
      head.setAttribute("aria-label", stateLabel(`${cur.name}, ${t("app.currentDoc")}`, cur.dirty));
      head.title = head.getAttribute("aria-label")!;
      el.appendChild(head);
    }
    const list = document.createElement("ul");
    for (const d of docs.list()) {
      const name = d.filename ?? t("app.untitled");
      const li = document.createElement("li");
      const open = document.createElement("button");
      open.type = "button";
      open.className = "doc-pick";
      const label = document.createElement("span");
      label.className = "doc-name";
      label.textContent = name;
      open.append(dot(d.dirty), label);
      open.setAttribute("aria-label", stateLabel(name, d.dirty));
      open.title = open.getAttribute("aria-label")!;
      open.addEventListener("click", () => {
        close();
        deps.pick(d.id);
      });
      const x = document.createElement("button");
      x.type = "button";
      x.className = "btn icon doc-close";
      x.title = t("app.closeNamed", { name });
      x.setAttribute("aria-label", x.title);
      x.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
      x.addEventListener("click", () => deps.close(d.id));
      li.append(open, x);
      list.appendChild(li);
    }
    el.appendChild(list);
  }

  function place(el: HTMLElement): void {
    const r = button.getBoundingClientRect();
    el.style.left = `${Math.round(Math.max(8, Math.min(r.left, window.innerWidth - el.offsetWidth - 8)))}px`;
    el.style.top = `${Math.round(r.bottom + 6)}px`;
  }

  function open(): void {
    const el = document.createElement("div");
    el.className = "view-pop doc-pop";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", t("app.previousDocs"));
    render(el);
    // Arrows move between documents, Escape closes and returns focus; Tab reaches the close buttons.
    el.addEventListener("keydown", (e) => {
      const items = [...el.querySelectorAll<HTMLElement>("button.doc-pick")];
      const i = items.indexOf(document.activeElement as HTMLElement);
      if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
      else if (e.key === "Home") { e.preventDefault(); items[0]?.focus(); }
      else if (e.key === "End") { e.preventDefault(); items[items.length - 1]?.focus(); }
      else if (e.key === "Escape") { e.preventDefault(); close(true); }
    });
    document.body.appendChild(el);
    pop = el;
    button.setAttribute("aria-expanded", "true");
    place(el);
    el.querySelector<HTMLElement>("button.doc-pick")?.focus();
    setTimeout(() => document.addEventListener("pointerdown", onOutside, true), 0);
  }

  button.addEventListener("click", () => (pop ? close(true) : open()));

  function refresh(): void {
    const n = docs.size;
    button.hidden = n === 0;
    if (badge) badge.textContent = n ? String(n) : "";
    button.title = `${t("app.previousDocs")} (${n})`;
    button.setAttribute("aria-label", button.title);
    if (!pop) return;
    if (!n) {
      close(true);
      return;
    }
    const focusedIndex = [...pop.querySelectorAll("button")].indexOf(document.activeElement as HTMLButtonElement);
    render(pop);
    place(pop);
    const buttons = [...pop.querySelectorAll<HTMLElement>("button")];
    (buttons[Math.min(Math.max(focusedIndex, 0), buttons.length - 1)] ?? buttons[0])?.focus();
  }
  docs.onChange(refresh);

  return { isOpen: () => !!pop, close, refresh };
}
