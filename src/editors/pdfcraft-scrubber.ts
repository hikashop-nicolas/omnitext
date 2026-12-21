// A handle on the right edge of a long PDF: drag it to cross hundreds of pages at once, with the
// page number shown beside it. It shows while the pages scroll and fades out a moment after.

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

/** Worth a handle: the pages are several screens tall. */
export const longEnough = (scrollHeight: number, clientHeight: number, pages: number): boolean => pages >= 4 && scrollHeight > clientHeight * 4;

const THUMB = 48;
const IDLE_MS = 1500;

export class PageScrubber {
  readonly el: HTMLElement;
  private bubble: HTMLElement;
  private drag: { id: number; dy: number } | null = null;
  private timer = 0;

  constructor(
    host: HTMLElement,
    private scroller: HTMLElement,
    private pages: () => number,
    private label: () => string,
    name: string,
  ) {
    this.el = document.createElement("div");
    this.el.className = "ot-pc-scrub";
    this.el.hidden = true;
    this.el.title = name;
    this.el.setAttribute("aria-hidden", "true"); // Go to page and the keys do the same for keyboards and readers
    this.el.innerHTML = '<span class="ot-pc-scrub-grip"></span>';
    this.bubble = document.createElement("span");
    this.bubble.className = "ot-pc-scrub-page";
    this.bubble.hidden = true;
    this.el.appendChild(this.bubble);
    this.el.addEventListener("pointerdown", this.onDown);
    this.el.addEventListener("pointermove", this.onMove);
    this.el.addEventListener("pointerup", this.onUp);
    this.el.addEventListener("pointercancel", this.onUp);
    this.el.addEventListener("pointerenter", () => this.show(true));
    this.el.addEventListener("pointerleave", () => this.drag || this.later());
    host.appendChild(this.el);
  }

  private get range(): number {
    return this.scroller.scrollHeight - this.scroller.clientHeight;
  }

  private get track(): number {
    return this.scroller.clientHeight;
  }

  /** The pages moved: put the handle where they are, and show it for a moment. */
  update(): void {
    if (!longEnough(this.scroller.scrollHeight, this.scroller.clientHeight, this.pages())) {
      this.el.hidden = true;
      return;
    }
    this.el.style.top = `${this.scroller.offsetTop + thumbTop(this.scroller.scrollTop, this.range, this.track, THUMB)}px`;
    if (this.drag) this.bubble.textContent = this.label();
    this.show(true);
    if (!this.drag) this.later();
  }

  private show(on: boolean): void {
    clearTimeout(this.timer);
    this.el.hidden = !on;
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
    this.bubble.textContent = this.label();
    this.show(true);
  };

  private onMove = (e: PointerEvent): void => {
    if (!this.drag || e.pointerId !== this.drag.id) return;
    e.preventDefault();
    const top = e.clientY - this.drag.dy - this.scroller.getBoundingClientRect().top;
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

export const SCRUBBER_CSS = `
    .ot-pc-scrub { position:absolute; right:0; z-index:9; width:28px; height:${THUMB}px; display:flex; align-items:center; justify-content:flex-end;
      padding-right:3px; box-sizing:border-box; touch-action:none; cursor:grab; -webkit-user-select:none; user-select:none; }
    .ot-pc-scrub[hidden] { display:none; }
    .ot-pc-scrub-grip { width:8px; height:100%; border-radius:4px; background:var(--accent,#2f6fdd); opacity:.75; box-shadow:0 1px 3px rgba(0,0,0,.35); }
    .ot-pc-scrub.on { cursor:grabbing; }
    .ot-pc-scrub.on .ot-pc-scrub-grip, .ot-pc-scrub:hover .ot-pc-scrub-grip { width:12px; opacity:1; }
    .ot-pc-scrub-page { position:absolute; right:30px; top:50%; transform:translateY(-50%); padding:6px 10px; border-radius:8px; white-space:nowrap;
      font:600 15px system-ui, sans-serif; color:var(--accent-fg,#fff); background:var(--accent,#2f6fdd); box-shadow:0 2px 8px rgba(0,0,0,.35); }
    .ot-pc-scrub-page[hidden] { display:none; }`;
