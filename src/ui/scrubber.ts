// A handle on the right edge of a long scrolling view: drag it to cross the whole document at
// once, with where you are shown beside it. It shows while the view scrolls and fades out after.

/** Where the handle's top sits on its track, for a scroll position. */
export function thumbTop(scrollTop: number, scrollRange: number, track: number, thumb: number): number {
  if (scrollRange <= 0 || track <= thumb) return 0;
  return Math.round((Math.min(scrollRange, Math.max(0, scrollTop)) / scrollRange) * (track - thumb));
}

/** The scroll position for the handle's top at `top` on its track. */
export function scrollForThumb(top: number, scrollRange: number, track: number, thumb: number): number {
  if (scrollRange <= 0 || track <= thumb) return 0;
  return (Math.min(track - thumb, Math.max(0, top)) / (track - thumb)) * scrollRange;
}

/** Worth a handle: the content is several screens tall. */
export const longEnough = (scrollHeight: number, clientHeight: number, screens = 4): boolean => clientHeight > 0 && scrollHeight > clientHeight * screens;

/** How far down the view is, as a percentage. */
export const percentLabel = (scroller: HTMLElement): string => {
  const range = scroller.scrollHeight - scroller.clientHeight;
  return `${range > 0 ? Math.round((Math.max(0, scroller.scrollTop) / range) * 100) : 0}%`;
};

const THUMB = 48;
const IDLE_MS = 1500;

export interface ScrubberOptions {
  /** Shown beside the handle during a drag (a page or line number); a percentage by default. */
  label?: () => string;
  /** Tooltip. */
  name?: string;
  /** Extra condition on top of the content being several screens tall (a PDF needs a few pages). */
  wanted?: () => boolean;
}

const styled = new WeakSet<Node>();

/** Puts the handle's styles in the document or shadow root holding `el`, once. */
function addStyles(el: HTMLElement): void {
  const root = el.getRootNode();
  if (styled.has(root)) return;
  styled.add(root);
  const style = document.createElement("style");
  style.textContent = SCRUBBER_CSS;
  (root instanceof ShadowRoot ? root : document.head).appendChild(style);
}

export class Scrubber {
  readonly el: HTMLElement;
  private bubble: HTMLElement;
  private drag: { id: number; dy: number } | null = null;
  private timer = 0;

  constructor(
    private scroller: HTMLElement,
    private opts: ScrubberOptions = {},
    host: HTMLElement = scroller.parentElement ?? scroller,
  ) {
    addStyles(host);
    if (host !== scroller && getComputedStyle(host).position === "static") host.style.position = "relative";
    this.el = document.createElement("div");
    this.el.className = "ot-scrub";
    this.el.hidden = true;
    if (opts.name) this.el.title = opts.name;
    this.el.setAttribute("aria-hidden", "true"); // the keyboard and screen readers already move through the document
    this.el.innerHTML = '<span class="ot-scrub-grip"></span>';
    this.bubble = document.createElement("span");
    this.bubble.className = "ot-scrub-label";
    this.bubble.hidden = true;
    this.el.appendChild(this.bubble);
    this.el.addEventListener("pointerdown", this.onDown);
    this.el.addEventListener("pointermove", this.onMove);
    this.el.addEventListener("pointerup", this.onUp);
    this.el.addEventListener("pointercancel", this.onUp);
    this.el.addEventListener("pointerenter", () => this.show());
    this.el.addEventListener("pointerleave", () => this.drag || this.later());
    host.appendChild(this.el);
  }

  private get range(): number {
    return this.scroller.scrollHeight - this.scroller.clientHeight;
  }

  /** A toolbar stuck to the top inside the scroller (Markdown's) keeps the track below it. */
  private inset = 0;

  private get track(): number {
    return this.scroller.clientHeight - this.inset;
  }

  private stickyTop(): number {
    for (const a of this.scroller.children) {
      for (const e of [a, ...a.children] as HTMLElement[]) {
        const cs = getComputedStyle(e);
        if (cs.position === "sticky" && parseFloat(cs.top) === 0) return e.offsetHeight;
      }
    }
    return 0;
  }

  private text(): string {
    return this.opts.label ? this.opts.label() : percentLabel(this.scroller);
  }

  /** The view moved: put the handle where it is, and show it for a moment. */
  update(): void {
    if (!this.scroller.isConnected || !longEnough(this.scroller.scrollHeight, this.scroller.clientHeight) || this.opts.wanted?.() === false) {
      this.el.hidden = true;
      return;
    }
    if (!this.drag) this.inset = this.stickyTop();
    // on the scroller's own right edge, which is not always the host's (a side panel)
    this.el.style.top = `${this.scroller.offsetTop + this.inset + thumbTop(this.scroller.scrollTop, this.range, this.track, THUMB)}px`;
    this.el.style.left = `${this.scroller.offsetLeft + this.scroller.clientWidth - 28}px`;
    if (this.drag) this.bubble.textContent = this.text();
    this.show();
    if (!this.drag) this.later();
  }

  private show(): void {
    clearTimeout(this.timer);
    this.el.hidden = false;
  }

  private later(): void {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => (this.el.hidden = true), IDLE_MS);
  }

  private onDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    this.el.setPointerCapture?.(e.pointerId);
    this.drag = { id: e.pointerId, dy: e.clientY - this.el.getBoundingClientRect().top };
    this.el.classList.add("on");
    this.bubble.hidden = false;
    this.bubble.textContent = this.text();
    this.show();
  };

  private onMove = (e: PointerEvent): void => {
    if (!this.drag || e.pointerId !== this.drag.id) return;
    e.preventDefault();
    const top = e.clientY - this.drag.dy - this.scroller.getBoundingClientRect().top - this.inset;
    this.scroller.scrollTop = scrollForThumb(top, this.range, this.track, THUMB);
  };

  private onUp = (e: PointerEvent): void => {
    if (!this.drag || e.pointerId !== this.drag.id) return;
    this.drag = null;
    this.el.classList.remove("on");
    this.bubble.hidden = true;
    this.later();
  };

  dispose(): void {
    clearTimeout(this.timer);
    this.el.remove();
  }
}

/** Gives every long view that scrolls inside `root` a handle, whatever built it (an editor
    library's own scroller included): the first scroll of a tall enough element attaches one. */
export function scrubLongScrolls(root: HTMLElement, opts: ScrubberOptions = {}): { dispose(): void } {
  const handles = new Map<HTMLElement, Scrubber>();
  const onScroll = (e: Event): void => {
    const target = e.target;
    if (!(target instanceof HTMLElement) || target.classList.contains("ot-scrub")) return;
    let s = handles.get(target);
    if (!s) {
      // the document's main view, not a dropdown or a code block that scrolls on its own
      if (target.clientHeight < root.clientHeight * 0.5 || !longEnough(target.scrollHeight, target.clientHeight)) return;
      s = new Scrubber(target, opts);
      handles.set(target, s);
    }
    s.update();
  };
  root.addEventListener("scroll", onScroll, { capture: true, passive: true });
  return {
    dispose() {
      root.removeEventListener("scroll", onScroll, { capture: true });
      for (const s of handles.values()) s.dispose();
      handles.clear();
    },
  };
}

export const SCRUBBER_CSS = `
    .ot-scrub { position:absolute; z-index:9; width:28px; height:${THUMB}px; display:flex; align-items:center; justify-content:flex-end;
      padding-right:3px; box-sizing:border-box; touch-action:none; cursor:grab; -webkit-user-select:none; user-select:none; }
    .ot-scrub[hidden] { display:none; }
    .ot-scrub-grip { width:8px; height:100%; border-radius:4px; background:var(--accent,#2f6fdd); opacity:.75; box-shadow:0 1px 3px rgba(0,0,0,.35); }
    .ot-scrub.on { cursor:grabbing; }
    .ot-scrub.on .ot-scrub-grip, .ot-scrub:hover .ot-scrub-grip { width:12px; opacity:1; }
    .ot-scrub-label { position:absolute; right:30px; top:50%; transform:translateY(-50%); padding:6px 10px; border-radius:8px; white-space:nowrap;
      font:600 15px system-ui, sans-serif; color:var(--accent-fg,#fff); background:var(--accent,#2f6fdd); box-shadow:0 2px 8px rgba(0,0,0,.35); }
    .ot-scrub-label[hidden] { display:none; }`;
