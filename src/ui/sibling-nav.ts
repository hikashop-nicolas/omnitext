// The previous / next file controls: beside the file name when the toolbar has room, else in
// the bottom bar (phones, narrow windows). Never both at once.
import type { SiblingLink } from "../app/siblings";

/** One place the controls can show: a group with two buttons and a "3 / 12" label. */
export interface SiblingNavPlace {
  group: HTMLElement;
  prev: HTMLButtonElement;
  next: HTMLButtonElement;
  pos: HTMLElement;
}

export interface SiblingNavDeps {
  toolbar: SiblingNavPlace;
  bar: SiblingNavPlace;
  t(key: string, params?: Record<string, unknown>): string;
  shortcutLabel(keys: string): string;
  step(delta: -1 | 1): void;
  /** True when the toolbar controls fit without squeezing the name or overflowing the toolbar. */
  fitsToolbar(): boolean;
  /** Puts the bottom-bar group where it belongs (next to the view button) before it is shown. */
  placeBar?(): void;
}

export interface SiblingNav {
  update(link: SiblingLink | undefined): void;
  /** Re-checks the room in the toolbar (on resize). */
  refit(): void;
  /** Where the controls show now. */
  where(): "toolbar" | "bar" | null;
}

export function createSiblingNav(d: SiblingNavDeps): SiblingNav {
  let link: SiblingLink | undefined;
  for (const p of [d.toolbar, d.bar]) {
    p.prev.addEventListener("click", () => d.step(-1));
    p.next.addEventListener("click", () => d.step(1));
  }

  const fill = (p: SiblingNavPlace, l: SiblingLink): void => {
    const count = l.set.names.length;
    p.pos.textContent = `${l.at + 1} / ${count}`;
    p.group.setAttribute("aria-label", d.t("app.filePosition", { index: l.at + 1, count }));
    p.prev.setAttribute("aria-label", d.t("app.prevFile"));
    p.next.setAttribute("aria-label", d.t("app.nextFile"));
    p.prev.title = `${d.t("app.prevFile")} (${d.shortcutLabel("Ctrl+Alt+[")})`;
    p.next.title = `${d.t("app.nextFile")} (${d.shortcutLabel("Ctrl+Alt+]")})`;
    p.prev.disabled = l.at <= 0;
    p.next.disabled = l.at >= count - 1;
  };

  const refit = (): void => {
    d.bar.group.hidden = true;
    d.toolbar.group.hidden = !link;
    if (!link) return;
    if (d.fitsToolbar()) return;
    d.toolbar.group.hidden = true;
    d.placeBar?.();
    d.bar.group.hidden = false;
  };

  return {
    update(l) {
      link = l;
      if (l) {
        fill(d.toolbar, l);
        fill(d.bar, l);
      }
      refit();
    },
    refit,
    where: () => (!d.toolbar.group.hidden ? "toolbar" : !d.bar.group.hidden ? "bar" : null),
  };
}

/**
 * Measures whether the toolbar group fits: hidden by CSS (narrow screens), or showing it would
 * shrink the file name or overflow the toolbar, means it does not.
 */
export function toolbarFits(group: HTMLElement, name: HTMLElement, toolbar: HTMLElement): boolean {
  if (getComputedStyle(group).display === "none") return false;
  const measure = (): [number, number] => [name.getBoundingClientRect().width, toolbar.scrollWidth - toolbar.clientWidth];
  const [nameWith, overWith] = measure();
  group.hidden = true;
  const [nameWithout, overWithout] = measure();
  group.hidden = false;
  return !(nameWith < nameWithout - 0.5 || overWith > overWithout);
}
