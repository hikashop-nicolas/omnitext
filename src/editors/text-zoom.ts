import { isNative } from "../core/platform";
import { t } from "../i18n";

// Text size for the text editors (code, rich Markdown, preview): one remembered size, a bar with
// a slider and fullscreen, and pinch / Ctrl+wheel zoom.

export const MIN_ZOOM = 50;
export const MAX_ZOOM = 300;
const ZOOM_KEY = "omnitext:codeZoom";
export const clampZoom = (z: number): number => Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z)));

export function savedZoom(): number {
  try {
    const z = Number(localStorage.getItem(ZOOM_KEY));
    return z ? clampZoom(z) : 100;
  } catch {
    return 100;
  }
}

type Follower = (zoom: number) => void;
const followers = new Set<Follower>();

/** Every open text editor, the hidden ones a view switch keeps, takes the size chosen in another. */
export function followZoom(f: Follower): () => void {
  followers.add(f);
  return () => void followers.delete(f);
}

/** Remembers a chosen size and passes it to the other open editors. */
export function storeZoom(zoom: number, from?: Follower): void {
  for (const f of followers) if (f !== from) f(zoom);
  try {
    localStorage.setItem(ZOOM_KEY, String(zoom));
  } catch {
    // private mode or storage off: the size lasts until the editor closes
  }
}

// Lucide-style outline icons, as on the app's toolbar.
const FS_ICON = '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/>';
const FS_EXIT_ICON = '<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" x2="21" y1="10" y2="3"/><line x1="3" x2="10" y1="21" y2="14"/>';
export const svgIcon = (body: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export function iconButton(svg: string, label: string, run: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "cm-statusbar-btn";
  b.title = label;
  b.setAttribute("aria-label", label);
  b.innerHTML = svgIcon(svg);
  b.addEventListener("click", run);
  return b;
}

export const UNDO_ICON = '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>';
export const REDO_ICON = '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>';

/** Undo and Redo for a phone, whose keyboard has neither: they press Ctrl/Cmd+Z in the editor,
 *  so each editor's own history (a shared session's included) does the work. */
export function undoButtons(target: () => HTMLElement | null | undefined): HTMLButtonElement[] {
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const press = (redo: boolean): void => {
    const el = target();
    if (!el) return;
    if (document.activeElement !== el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    const at = document.activeElement && el.contains(document.activeElement) ? document.activeElement : el;
    at.dispatchEvent(new KeyboardEvent("keydown", { key: redo ? "Z" : "z", code: "KeyZ", keyCode: 90, ctrlKey: !mac, metaKey: mac, shiftKey: redo, bubbles: true, cancelable: true }));
  };
  return [iconButton(UNDO_ICON, t("code.undo"), () => press(false)), iconButton(REDO_ICON, t("code.redo"), () => press(true))].map((b) => {
    b.addEventListener("pointerdown", (e) => e.preventDefault()); // the keyboard stays open
    return b;
  });
}

const TAB_ICON = '<path d="M2 12h14"/><path d="m11 7 5 5-5 5"/><path d="M21 5v14"/>';

/** Inserts a tab character: phone keyboards have no Tab key, and on others it moves the focus. */
export function tabButton(insert: () => void): HTMLButtonElement {
  const b = iconButton(TAB_ICON, t("code.tab"), insert);
  b.addEventListener("pointerdown", (e) => e.preventDefault()); // the keyboard stays open
  return b;
}

export interface ZoomBarOptions {
  /** What goes fullscreen: the text and, while fullscreen lasts, the bar under it. */
  wrap: HTMLElement;
  /** The editor's own controls, on the left of the bar. */
  lead?: HTMLElement[];
  /** The font button, beside the text size. */
  font?: HTMLElement;
  zoom: number;
  /** The slider moved. */
  onInput(zoom: number): void;
  /** The slider was let go. */
  onCommit(): void;
  /** Fullscreen started or ended, once the bar has moved. */
  onFullscreen?(on: boolean): void;
}

/** The status bar's text size slider and fullscreen button. */
export class ZoomBar {
  readonly el: HTMLElement;
  private range: HTMLInputElement;
  private pct: HTMLElement;
  private fsButton: HTMLButtonElement | null = null;
  /** Where the bar sat in the status bar, to put it back when fullscreen ends. */
  private home: { parent: Node; next: Node | null } | null = null;

  constructor(private opts: ZoomBarOptions) {
    const bar = document.createElement("div");
    bar.className = "cm-statusbar";
    const range = document.createElement("input");
    range.type = "range";
    range.min = String(MIN_ZOOM);
    range.max = String(MAX_ZOOM);
    range.step = "10";
    range.title = t("code.zoom");
    range.setAttribute("aria-label", t("code.zoom"));
    range.addEventListener("input", () => opts.onInput(Number(range.value)));
    range.addEventListener("change", () => opts.onCommit());
    const pct = document.createElement("span");
    pct.className = "cm-statusbar-pct";
    pct.setAttribute("aria-label", t("code.zoomPercent"));
    const grow = document.createElement("span");
    grow.className = "cm-statusbar-grow";
    bar.append(...(opts.lead ?? []), grow, ...(opts.font ? [opts.font] : []), range, pct);
    // Fullscreen exists where it works, the app, as in the other editors.
    if (isNative() && document.fullscreenEnabled) {
      this.fsButton = iconButton(FS_ICON, t("code.fullscreen"), () => void this.toggle());
      bar.append(this.fsButton);
    }
    this.el = bar;
    this.range = range;
    this.pct = pct;
    this.show(opts.zoom);
    document.addEventListener("fullscreenchange", this.onChange);
  }

  show(zoom: number): void {
    this.range.value = String(zoom);
    this.pct.textContent = `${zoom}%`;
  }

  private toggle(): Promise<void> {
    const wrap = this.opts.wrap;
    if (document.fullscreenElement === wrap) return document.exitFullscreen().catch(() => undefined);
    return wrap.requestFullscreen?.().catch(() => undefined) ?? Promise.resolve();
  }

  /** In fullscreen the bar moves under the text, and goes back to the status bar after. */
  private onChange = (): void => {
    const bar = this.el;
    const wrap = this.opts.wrap;
    const on = document.fullscreenElement === wrap;
    if (on && bar.parentNode !== wrap) {
      if (bar.parentNode) this.home = { parent: bar.parentNode, next: bar.nextSibling };
      wrap.appendChild(bar);
    } else if (!on && bar.parentNode === wrap) {
      const home = this.home;
      if (home) home.parent.insertBefore(bar, home.next && home.next.parentNode === home.parent ? home.next : null);
      else bar.remove();
    } else if (!on && !bar.classList.contains("is-fs")) {
      return; // another element's fullscreen
    }
    bar.classList.toggle("is-fs", on);
    const b = this.fsButton;
    if (b) {
      const label = t(on ? "code.exitFullscreen" : "code.fullscreen");
      b.title = label;
      b.setAttribute("aria-label", label);
      b.innerHTML = svgIcon(on ? FS_EXIT_ICON : FS_ICON);
    }
    this.opts.onFullscreen?.(on);
  };

  dispose(): void {
    document.removeEventListener("fullscreenchange", this.onChange);
    if (document.fullscreenElement === this.opts.wrap) void document.exitFullscreen().catch(() => undefined);
    this.el.remove();
  }
}

/** What a pinch needs from an editor. A is the editor's idea of the spot under the fingers. */
export interface ZoomTarget<A> {
  zoom(): number;
  /** The spot under a screen point, or null when there is none. */
  anchor(x: number, y: number): A | null;
  /** Sets the size, keeping the spot `a` (taken at size `from`) at screen height `y`. */
  apply(zoom: number, a: A | null, from: number, y: number): void;
  /** A gesture ended: remember the size. */
  commit(): void;
}

/** Two-finger pinch on touch screens, and Ctrl+wheel (a trackpad pinch) elsewhere. */
export function listenZoomGestures<A>(el: HTMLElement, target: ZoomTarget<A>): void {
  // Pointer events, captured by the scroller: a resize redraws the text, and touch events
  // keep going to the element a finger first landed on, which by then may be out of the page.
  const fingers = new Map<number, { x: number; y: number }>();
  let pinch: { dist: number; zoom: number; a: A } | null = null;
  const two = (): [{ x: number; y: number }, { x: number; y: number }] => {
    const [a, b] = [...fingers.values()];
    return [a!, b!];
  };
  el.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch") return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size !== 2) return;
    for (const id of fingers.keys()) {
      try {
        el.setPointerCapture(id);
      } catch {
        // a finger already lifted
      }
    }
    const [a, b] = two();
    const at = target.anchor((a.x + b.x) / 2, (a.y + b.y) / 2);
    pinch = at ? { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: target.zoom(), a: at } : null;
  });
  el.addEventListener("pointermove", (e) => {
    if (!fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = pinch;
    if (!p || fingers.size !== 2) return;
    const [a, b] = two();
    const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    target.apply(p.zoom * (dist / p.dist), p.a, p.zoom, (a.y + b.y) / 2);
  });
  const lift = (e: PointerEvent): void => {
    if (!fingers.delete(e.pointerId) || !pinch || fingers.size >= 2) return;
    pinch = null;
    target.commit();
  };
  el.addEventListener("pointerup", lift);
  el.addEventListener("pointercancel", lift);
  // The browser must not scroll or zoom the page under a pinch: claimed from the second finger on.
  el.addEventListener("touchstart", (e) => {
    if (e.touches.length >= 2) e.preventDefault();
  }, { passive: false });
  el.addEventListener("touchmove", (e) => {
    if (pinch || e.touches.length >= 2) e.preventDefault();
  }, { passive: false });
  el.addEventListener("wheel", (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const from = target.zoom();
    target.apply(from * Math.exp(-e.deltaY / 100), target.anchor(e.clientX, e.clientY), from, e.clientY);
    target.commit();
  }, { passive: false });
}

/** For an editor whose text is plain DOM: the element under a point and how far down it the point is. */
export interface DomAnchor {
  el: Element;
  frac: number;
}

export function domAnchor(scroller: HTMLElement, x: number, y: number): DomAnchor | null {
  const el = document.elementFromPoint(x, y);
  if (!el || !scroller.contains(el)) return null;
  const r = el.getBoundingClientRect();
  return { el, frac: r.height ? (y - r.top) / r.height : 0 };
}

/** Scrolls so the anchored spot, laid out at the new size, is back at screen height y. */
export function keepDomAnchor(scroller: HTMLElement, a: DomAnchor, y: number): void {
  if (!a.el.isConnected) return;
  const r = a.el.getBoundingClientRect();
  scroller.scrollTop += r.top + a.frac * r.height - y;
}

/**
 * Zoom for an editor whose text is plain DOM sized by a CSS variable: the bar, the gestures,
 * and the remembered size, in one piece.
 */
export class DomTextZoom {
  private zoom = savedZoom();
  readonly bar: ZoomBar;
  private follow: Follower = (z) => this.set(z);
  private unfollow = followZoom(this.follow);

  constructor(private wrap: HTMLElement, private scroller: HTMLElement, lead?: HTMLElement[], font?: HTMLElement) {
    this.applyVar();
    this.bar = new ZoomBar({
      wrap,
      lead,
      font,
      zoom: this.zoom,
      onInput: (z) => this.set(z),
      onCommit: () => storeZoom(this.zoom, this.follow),
    });
    listenZoomGestures<DomAnchor>(scroller, {
      zoom: () => this.zoom,
      anchor: (x, y) => domAnchor(scroller, x, y),
      apply: (z, a, _from, y) => this.set(z, a, y),
      commit: () => storeZoom(this.zoom, this.follow),
    });
  }

  private applyVar(): void {
    this.wrap.style.setProperty("--ot-zoom", String(this.zoom / 100));
  }

  private set(zoom: number, a?: DomAnchor | null, y?: number): void {
    const z = clampZoom(zoom);
    if (z !== this.zoom) {
      this.zoom = z;
      this.applyVar();
      this.bar.show(z);
    }
    if (a && y !== undefined) keepDomAnchor(this.scroller, a, y);
  }

  dispose(): void {
    this.unfollow();
    this.bar.dispose();
  }
}
