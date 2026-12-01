// The command palette (Cmd/Ctrl+K): one searchable list over the entries it is given.
import { filterEntries, type PaletteEntry } from "../core/palette";
import { t } from "../i18n";

const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
/** A shortcut as the platform writes it: Ctrl+O, or ⌘O on a Mac. */
export const shortcutLabel = (keys: string, mac = MAC): string => (mac ? keys.replace("Ctrl+", "⌘").replace("Alt+", "⌥") : keys);

export interface Palette {
  open(entries: PaletteEntry[]): void;
  close(): void;
  isOpen(): boolean;
}

/** Builds the palette's DOM on first use, in document.body. */
export function createPalette(): Palette {
  let built: { el: HTMLElement; card: HTMLElement; input: HTMLInputElement; list: HTMLUListElement } | null = null;
  let items: PaletteEntry[] = [];
  let active = 0;

  const close = (): void => {
    if (built) built.el.hidden = true;
  };
  const run = (entry: PaletteEntry): void => {
    close();
    entry.run();
  };

  function render(): void {
    const { input, list } = built!;
    const filtered = filterEntries(items, input.value);
    list.innerHTML = "";
    active = Math.min(active, Math.max(0, filtered.length - 1));
    if (!filtered.length) {
      const li = document.createElement("li");
      li.className = "palette-none";
      li.textContent = t("app.paletteNone");
      list.appendChild(li);
      input.removeAttribute("aria-activedescendant");
      return;
    }
    filtered.forEach((entry, i) => {
      const li = document.createElement("li");
      li.id = `palette-opt-${i}`;
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", String(i === active));
      const label = document.createElement("span");
      label.textContent = entry.label;
      li.appendChild(label);
      if (entry.hint) {
        const hint = document.createElement("span");
        hint.className = "palette-hint";
        hint.textContent = entry.hint;
        li.appendChild(hint);
      }
      li.addEventListener("click", () => run(entry));
      list.appendChild(li);
    });
    input.setAttribute("aria-activedescendant", `palette-opt-${active}`);
    list.querySelector(`#palette-opt-${active}`)?.scrollIntoView?.({ block: "nearest" });
  }

  function build(): NonNullable<typeof built> {
    const el = document.createElement("div");
    el.className = "modal";
    el.hidden = true;
    const card = document.createElement("div");
    card.className = "modal-card palette-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    const input = document.createElement("input");
    input.type = "text";
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-expanded", "true");
    input.setAttribute("aria-controls", "palette-list");
    input.className = "palette-input";
    const list = document.createElement("ul");
    list.id = "palette-list";
    list.className = "palette-list";
    list.setAttribute("role", "listbox");
    card.append(input, list);
    el.appendChild(card);
    document.body.appendChild(el);
    input.addEventListener("input", () => {
      active = 0;
      render();
    });
    input.addEventListener("keydown", (e) => {
      const filtered = filterEntries(items, input.value);
      if (e.key === "ArrowDown") {
        e.preventDefault();
        active = filtered.length ? (active + 1) % filtered.length : 0;
        render();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        active = filtered.length ? (active - 1 + filtered.length) % filtered.length : 0;
        render();
      } else if (e.key === "Enter") {
        e.preventDefault();
        const entry = filtered[active];
        if (entry) run(entry);
      } else if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
    });
    el.addEventListener("pointerdown", (e) => {
      if (e.target === el) close(); // click on the backdrop
    });
    return { el, card, input, list };
  }

  return {
    open(entries) {
      built ??= build();
      const { el, card, input } = built;
      input.placeholder = t("app.paletteSearch");
      input.setAttribute("aria-label", t("app.palette"));
      card.setAttribute("aria-label", t("app.palette"));
      items = entries;
      active = 0;
      input.value = "";
      el.hidden = false;
      render();
      input.focus();
    },
    close,
    isOpen: () => !!built && !built.el.hidden,
  };
}
