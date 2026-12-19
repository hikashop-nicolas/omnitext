import type { ViewPosition } from "../../core/types";

// Reading-position helpers for editors: wait for the first render, and save or restore the
// scroll of a DOM document as a fraction (survives a different window size or text zoom).

const READY_TIMEOUT = 10_000;

/** Run `apply` once `ready` holds (polled), unless `cancelled` turns true first. */
export function whenReady(ready: () => boolean, apply: () => void, cancelled: () => boolean = () => false, timeout = READY_TIMEOUT): void {
  const start = Date.now();
  const tick = (): void => {
    if (cancelled() || Date.now() - start > timeout) return;
    if (ready()) apply();
    else setTimeout(tick, 100);
  };
  tick();
}

const scrollRange = (el: Element): number => el.scrollHeight - el.clientHeight;

/** The element that scrolls the document under `root`: the one with the most to scroll. */
export function findScroller(root: HTMLElement): HTMLElement | null {
  let best: HTMLElement | null = null;
  let bestRange = 0;
  for (const el of [root, ...root.querySelectorAll<HTMLElement>("*")]) {
    const range = scrollRange(el);
    if (range <= bestRange) continue;
    const oy = getComputedStyle(el).overflowY;
    if (oy !== "auto" && oy !== "scroll") continue;
    best = el;
    bestRange = range;
  }
  return best;
}

/** Remembers one DOM document's scroll as a fraction of its height. */
export class ScrollPosition {
  private scroller: HTMLElement | null = null;
  constructor(private root: () => HTMLElement | null) {}

  private find(): HTMLElement | null {
    if (this.scroller?.isConnected && scrollRange(this.scroller) > 0) return this.scroller;
    const root = this.root();
    this.scroller = root ? findScroller(root) : null;
    return this.scroller;
  }

  get(): ViewPosition | null {
    const el = this.find();
    if (!el) return null;
    return { y: Math.round((el.scrollTop / scrollRange(el)) * 1e5) / 1e5 };
  }

  /** Scroll back once the document has height; follow it a little while late content grows it. */
  set(pos: ViewPosition): void {
    const y = typeof pos.y === "number" ? Math.min(1, Math.max(0, pos.y)) : null;
    if (y === null) return;
    whenReady(() => !!this.find(), () => {
      const el = this.find()!;
      let range = scrollRange(el);
      el.scrollTop = y * range;
      let mine = el.scrollTop;
      // Pictures, pagination and a long body's later parts arrive after the first paint: follow
      // until the height holds for 3 s (20 s at most), and stop once the reader scrolls.
      let rounds = 0;
      let still = 0;
      const follow = (): void => {
        if (++rounds > 66 || ++still > 10 || !el.isConnected || Math.abs(el.scrollTop - mine) > 2) return;
        if (scrollRange(el) !== range) {
          range = scrollRange(el);
          el.scrollTop = y * range;
          mine = el.scrollTop;
          still = 0;
        }
        setTimeout(follow, 300);
      };
      setTimeout(follow, 300);
    }, () => {
      const r = this.root();
      return !!r && !r.isConnected; // disposed
    });
  }
}
