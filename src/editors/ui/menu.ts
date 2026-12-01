import { el } from "./dom";

export interface MenuItem {
  label: string;
  run(): void;
  /** Marks the current choice. */
  on?: boolean;
  /** Shortcut shown at the end of the row, already formatted. */
  keys?: string;
}

export type MenuEntry = MenuItem | "sep";

export interface MenuOptions {
  /** Class of the menu element (each editor styles its own). */
  className: string;
  /** Escape closes it; off where the editor's own key handler owns Escape. */
  escape?: boolean;
  /** Told when the menu closes, whatever closed it. */
  onClose?: () => void;
}

export interface MenuHandle {
  el: HTMLElement;
  close(): void;
}

const openMenus = new WeakMap<HTMLElement, MenuHandle>();

/** A popup menu under `anchor` (above it when only that side has room), closed by a press elsewhere. */
export function popupMenu(host: HTMLElement, anchor: HTMLElement, items: readonly MenuEntry[], o: MenuOptions): MenuHandle {
  openMenus.get(host)?.close();
  for (const old of host.querySelectorAll(`.${o.className.split(" ")[0]}`)) old.remove();
  const menu = el("div", o.className);
  menu.setAttribute("role", "menu");
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    menu.remove();
    document.removeEventListener("pointerdown", away, true);
    document.removeEventListener("keydown", esc, true);
    if (openMenus.get(host) === handle) openMenus.delete(host);
    o.onClose?.();
  };
  const away = (e: Event): void => {
    if (!menu.contains(e.target as Node) && !anchor.contains(e.target as Node)) close();
  };
  const esc = (e: KeyboardEvent): void => {
    if (e.key === "Escape") close();
  };
  for (const item of items) {
    if (item === "sep") {
      menu.appendChild(el("div", "sep"));
      continue;
    }
    const b = el("button", item.on ? "on" : undefined, item.label);
    b.type = "button";
    b.setAttribute("role", "menuitem");
    if (item.keys) b.appendChild(el("span", "keys", item.keys));
    b.addEventListener("click", () => {
      close();
      item.run();
    });
    menu.appendChild(b);
  }
  host.appendChild(menu);
  placeUnder(menu, host, anchor);
  document.addEventListener("pointerdown", away, true);
  if (o.escape) document.addEventListener("keydown", esc, true);
  const handle: MenuHandle = { el: menu, close };
  openMenus.set(host, handle);
  return handle;
}

/** Puts a popup under `anchor` inside `host`, or above when only that side has room, scrolling if neither has. */
export function placeUnder(menu: HTMLElement, host: HTMLElement, anchor: HTMLElement): void {
  const a = anchor.getBoundingClientRect();
  const h = host.getBoundingClientRect();
  menu.style.left = `${Math.max(4, Math.min(a.left - h.left, h.width - menu.offsetWidth - 4))}px`;
  const below = h.bottom - a.bottom - 12;
  const above = a.top - h.top - 12;
  const up = menu.offsetHeight > below && above > below;
  menu.style.maxHeight = `${Math.max(120, up ? above : below)}px`;
  menu.style.overflowY = "auto";
  menu.style.top = up ? `${Math.max(4, a.top - h.top - 4 - menu.offsetHeight)}px` : `${a.bottom - h.top + 4}px`;
}
