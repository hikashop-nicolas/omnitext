// The start screen shown in place of an untouched blank document.

export interface BlankStart {
  filename: string | null;
  text: string;
  binary: boolean;
  formatId: string | null;
  recovered: boolean;
  /** The user asked for this blank document; it only looks like the boot state. */
  created: boolean;
}

/** Only a fresh, empty, unnamed plain document gets the welcome; anything the user asked for does not. */
export function welcomeWanted(s: BlankStart): boolean {
  return !s.filename && !s.text && !s.binary && !s.formatId && !s.recovered && !s.created;
}

export interface QuickNew {
  /** Format id for createNew, or null for plain text. */
  id: string | null;
  label: string;
  ext: string;
  /** Tile accent, a CSS colour. */
  tint: string;
}

/** A recently opened file, ready to show. */
export interface RecentView {
  id: string;
  name: string;
  /** Extension badge, e.g. "DOCX". */
  ext: string;
  tint: string;
  /** Already formatted, e.g. "2 hours ago". */
  when: string;
}

export interface WelcomeActions {
  open(): void;
  newDialog(): void;
  create(id: string | null): void;
  dismiss(): void;
  formats(): void;
  openRecent(id: string): void;
  forgetRecent(id: string): void;
}

/** Recent files shown before "Show all"; the list itself holds up to RECENT_CAP. */
export const RECENT_SHOWN = 3;

const svg = (d: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

const ICON = {
  open: svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  lock: svg('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M5 12h.4M12 12h.4M19 12h.4"/></svg>',
};

// Decorative only: a folder with a picture, a page and a sheet. Beside the title on wide screens,
// in the free space above the footer on narrow ones. Each copy has its own gradient ids: a
// gradient defined in a hidden copy would not draw in the other.
const art = (cls: string, id: string): string => `<svg class="${cls}" viewBox="0 0 260 182" aria-hidden="true" focusable="false"><defs><linearGradient id="${id}-folder" x2=".35" y2="1"><stop stop-color="#857aff"/><stop offset="1" stop-color="#493dd3"/></linearGradient><linearGradient id="${id}-sky" x2=".2" y2="1"><stop stop-color="#58dfec"/><stop offset="1" stop-color="#4f88fc"/></linearGradient></defs><ellipse cx="136" cy="164" rx="83" ry="7" fill="#6860ba" opacity=".12"/><g transform="translate(39 13) rotate(-5 90 75)"><path d="M17 53Q17 44 26 44H77L91 56H170Q179 56 179 65V140H17Z" fill="#3c31b6"/><g transform="translate(33 27) rotate(-13 35 40)"><rect width="68" height="90" rx="7" fill="url(#${id}-sky)"/><circle cx="19" cy="17" r="6" fill="#fff"/><path d="M4 51L23 31L33 41L48 24L64 47V60H4Z" fill="#dbfaff"/></g><g transform="translate(73 6) rotate(5)"><rect width="72" height="104" rx="8" fill="#fff" stroke="#d3d9fa" stroke-width="2"/><path d="M13 18H42M13 30H58M13 40H58M13 50H48" stroke="#8179ea" stroke-width="5" stroke-linecap="round"/></g><g transform="translate(137 27) rotate(20)"><rect width="61" height="77" rx="7" fill="#23b797"/><path d="M10 15H51V44H10ZM10 25H51M10 35H51M24 15V44M38 15V44" fill="none" stroke="#d7fff1" stroke-width="2"/></g><path d="M18 146L7 72Q6 63 16 63H73Q79 63 84 70L91 79H177Q186 79 183 89L169 146Q167 153 157 153H30Q19 153 18 146" fill="url(#${id}-folder)"/><path d="M82 112H109M82 121H100" stroke="#fff" opacity=".85" stroke-width="5" stroke-linecap="round"/></g><path d="M27 29V45M19 37H35M229 118V130M223 124H235" stroke="#827bf5" stroke-width="3" stroke-linecap="round"/><circle cx="39" cy="136" r="4" fill="#25c8d3"/></svg>`;

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** A page with its type on a coloured label, for recent files and the create tiles. */
function paper(ext: string, tint: string): string {
  const label = esc(ext.slice(0, 4));
  return `<svg class="ot-welcome-paper" viewBox="0 0 38 44" style="color:${esc(tint)}" aria-hidden="true"><path d="M5 4Q5 1 9 1H24L35 12V39Q35 43 31 43H9Q5 43 5 39Z" fill="currentColor" fill-opacity=".12" stroke="currentColor" stroke-opacity=".5"/><path d="M24 1V9Q24 12 27 12H35" fill="currentColor" opacity=".55"/><rect x="1" y="19" width="32" height="16" rx="4" fill="currentColor"/><text x="17" y="30.2" text-anchor="middle" fill="#fff" font-size="${label.length > 3 ? 8 : 9}" font-weight="700" font-family="system-ui,sans-serif">${label}</text></svg>`;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

const button = (cls: string, html: string, run: () => void): HTMLButtonElement => {
  const b = el("button", cls);
  b.type = "button";
  b.innerHTML = html;
  b.addEventListener("click", run);
  return b;
};

type Tr = (k: string, vars?: Record<string, string | number>) => string;

interface WelcomeState {
  tr: Tr;
  actions: WelcomeActions;
  expanded: boolean;
  /** Set when a row was removed: the row to move focus to once the list comes back. */
  refocus: number | null;
  recent: RecentView[];
}
const states = new WeakMap<HTMLElement, WelcomeState>();

/** Build the start screen. Recent files arrive later through setWelcomeRecent. */
export function renderWelcome(tr: Tr, quick: QuickNew[], actions: WelcomeActions, opts: { native: boolean; recent?: RecentView[] }): HTMLElement {
  const root = el("section", "ot-welcome");
  root.setAttribute("aria-labelledby", "ot-welcome-title");
  if (opts.native) root.classList.add("native");
  const inner = el("div", "ot-welcome-inner");
  root.appendChild(inner);

  const hero = el("div", "ot-welcome-hero");
  const heroText = el("div", "ot-welcome-hero-text");
  const title = el("h1", "ot-welcome-title", tr("welcome.title"));
  title.id = "ot-welcome-title";
  heroText.appendChild(title);
  if (!opts.native) heroText.appendChild(el("p", "ot-welcome-lead", tr("welcome.lead")));
  const actionsRow = el("div", "ot-welcome-actions");
  const openBtn = button("ot-welcome-btn primary", `${ICON.open}<span></span>`, actions.open);
  openBtn.lastElementChild!.textContent = tr("welcome.openFile");
  const newBtn = button("ot-welcome-btn", `${ICON.plus}<span></span>`, actions.newDialog);
  newBtn.lastElementChild!.textContent = tr("welcome.newDoc");
  actionsRow.append(openBtn, newBtn);
  heroText.appendChild(actionsRow);
  hero.appendChild(heroText);
  hero.insertAdjacentHTML("beforeend", art("ot-welcome-art", "ot-wa"));
  inner.appendChild(hero);

  const recentSlot = el("div", "ot-welcome-recent-slot");
  inner.appendChild(recentSlot);

  const quickSec = el("section", "ot-welcome-section");
  quickSec.setAttribute("aria-labelledby", "ot-welcome-quick-title");
  const quickHead = el("div", "ot-welcome-section-head");
  const qh = el("h2", "ot-welcome-subhead", tr("welcome.quickCreate"));
  qh.id = "ot-welcome-quick-title";
  const formatsLink = button("ot-welcome-link", "", actions.formats);
  formatsLink.textContent = `${tr("welcome.formats")} ↗`;
  formatsLink.setAttribute("aria-haspopup", "dialog");
  quickHead.append(qh, formatsLink);
  const grid = el("div", "ot-welcome-quick");
  for (const q of quick) {
    const b = button("ot-welcome-tile", paper(q.ext, q.tint), () => actions.create(q.id));
    b.appendChild(el("span", "ot-welcome-tile-label", q.label));
    grid.appendChild(b);
  }
  // On a phone the sixth place opens the full New dialog.
  const more = button("ot-welcome-tile ot-welcome-more", ICON.plus, actions.newDialog);
  more.appendChild(el("span", "ot-welcome-tile-label", tr("welcome.more")));
  grid.appendChild(more);
  quickSec.append(quickHead, grid);
  inner.appendChild(quickSec);

  const artSlot = el("div", "ot-welcome-art-slot");
  artSlot.innerHTML = art("ot-welcome-art-low", "ot-wb");
  inner.appendChild(artSlot);

  const foot = el("div", "ot-welcome-foot");
  const privacy = el("span", "ot-welcome-note");
  privacy.innerHTML = ICON.lock;
  privacy.appendChild(el("span", undefined, tr("welcome.private")));
  const type = button("ot-welcome-link", "", actions.dismiss);
  type.textContent = `${tr("welcome.justType")} →`;
  foot.append(privacy, type);
  inner.appendChild(foot);

  states.set(root, { tr, actions, expanded: false, refocus: null, recent: [] });
  if (opts.recent) setWelcomeRecent(root, opts.recent);
  return root;
}

/**
 * Fill or refresh the recent files in place. Focus is left where it is, so a list that arrives
 * late never interrupts someone already moving through the screen; only a removal moves it on.
 */
export function setWelcomeRecent(root: HTMLElement, recent: RecentView[]): void {
  const st = states.get(root);
  const slot = root.querySelector<HTMLElement>(".ot-welcome-recent-slot");
  if (!st || !slot) return;
  st.recent = recent;
  const { tr, actions } = st;
  slot.textContent = "";
  if (!recent.length) {
    if (st.refocus !== null) root.querySelector<HTMLElement>(".ot-welcome-btn.primary")?.focus();
    st.refocus = null;
    return;
  }
  if (recent.length <= RECENT_SHOWN) st.expanded = false;
  const sec = el("section", "ot-welcome-section");
  sec.setAttribute("aria-labelledby", "ot-welcome-recent-title");
  const head = el("div", "ot-welcome-section-head");
  const h = el("h2", "ot-welcome-subhead", tr("welcome.recent"));
  h.id = "ot-welcome-recent-title";
  head.appendChild(h);
  const list = el("ul", "ot-welcome-recent");
  list.id = "ot-welcome-recent-list";
  if (recent.length > RECENT_SHOWN) {
    const toggle = button("ot-welcome-link", "", () => {
      st.expanded = !st.expanded;
      setWelcomeRecent(root, st.recent);
      root.querySelector<HTMLElement>(".ot-welcome-recent-toggle")?.focus();
    });
    toggle.classList.add("ot-welcome-recent-toggle");
    toggle.textContent = st.expanded ? tr("welcome.showLess") : tr("welcome.showAll", { n: recent.length });
    toggle.setAttribute("aria-expanded", String(st.expanded));
    toggle.setAttribute("aria-controls", list.id);
    head.appendChild(toggle);
  }
  const shown = st.expanded ? recent : recent.slice(0, RECENT_SHOWN);
  shown.forEach((r, i) => {
    const li = el("li", "ot-welcome-recent-item");
    const open = button("ot-welcome-recent-open", paper(r.ext, r.tint), () => actions.openRecent(r.id));
    const text = el("span", "ot-welcome-recent-text");
    text.append(el("span", "ot-welcome-recent-name", r.name), el("span", "ot-welcome-recent-when", r.when));
    open.appendChild(text);
    const moreBtn = button("ot-welcome-recent-more", ICON.more, () => openRowMenu(moreBtn, tr("welcome.forget"), () => {
      st.refocus = i;
      actions.forgetRecent(r.id);
    }));
    const label = tr("welcome.fileOptions", { name: r.name });
    moreBtn.title = label;
    moreBtn.setAttribute("aria-label", label);
    moreBtn.setAttribute("aria-haspopup", "menu");
    moreBtn.setAttribute("aria-expanded", "false");
    li.append(open, moreBtn);
    list.appendChild(li);
  });
  sec.append(head, list);
  slot.appendChild(sec);
  if (st.refocus !== null) {
    const opens = slot.querySelectorAll<HTMLElement>(".ot-welcome-recent-open");
    opens[Math.min(st.refocus, opens.length - 1)]?.focus();
    st.refocus = null;
  }
}

/** A one-item menu under a row's ⋯ button. It only removes the entry, never the file. */
function openRowMenu(anchor: HTMLButtonElement, label: string, run: () => void): void {
  document.querySelector(".ot-welcome-menu")?.remove();
  const menu = el("div", "ot-welcome-menu");
  menu.setAttribute("role", "menu");
  const item = el("button", "ot-welcome-menu-item", label);
  item.type = "button";
  item.setAttribute("role", "menuitem");
  menu.appendChild(item);
  const r = anchor.getBoundingClientRect();
  menu.style.top = `${r.bottom + 4}px`;
  menu.style.insetInlineEnd = `${Math.max(8, document.documentElement.clientWidth - r.right)}px`;
  if (getComputedStyle(anchor).direction === "rtl") {
    menu.style.insetInlineEnd = "";
    menu.style.left = `${Math.max(8, r.left)}px`;
  }
  anchor.setAttribute("aria-expanded", "true");
  const close = (focusBack: boolean): void => {
    menu.remove();
    anchor.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", onDown, true);
    document.removeEventListener("keydown", onKey, true);
    if (focusBack) anchor.focus();
  };
  const onDown = (e: PointerEvent): void => {
    if (!menu.contains(e.target as Node)) close(false);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape" || e.key === "Tab") {
      if (e.key === "Escape") e.preventDefault();
      close(e.key === "Escape");
    }
  };
  item.addEventListener("click", () => {
    close(false);
    run();
  });
  document.addEventListener("pointerdown", onDown, true);
  document.addEventListener("keydown", onKey, true);
  document.body.appendChild(menu);
  item.focus();
}
