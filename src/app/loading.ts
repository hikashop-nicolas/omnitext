// A large document is read in one synchronous pass, during which the page cannot paint. Opening
// anything used to leave the previous screen frozen with no sign that work was happening.

/** Shown only once an open has taken this long, so quick opens do not flash a spinner. */
export const LOADING_DELAY = 250;

/** The opening spinner over `host`; `label` names the file, or says "opening" for null. */
export function loadingIndicator(host: HTMLElement, label: (name: string | null) => string) {
  let el: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let since = 0;

  function begin(name: string | null): void {
    // Already under way (Android reads the file before it is mounted): name it, keep the clock.
    if (el) {
      if (name) el.querySelector(".ot-loading-label")!.textContent = label(name);
      return;
    }
    clearTimeout(timer);
    since = since || Date.now();
    timer = setTimeout(() => show(name), Math.max(0, LOADING_DELAY - (Date.now() - since)));
  }

  function show(name: string | null): void {
    clearTimeout(timer);
    if (el) return;
    const box = document.createElement("div");
    box.className = "ot-loading";
    box.setAttribute("role", "status");
    const text = document.createElement("span");
    text.className = "ot-loading-label";
    text.textContent = label(name);
    const spinner = document.createElement("span");
    spinner.className = "ot-loading-spinner";
    box.append(spinner, text);
    host.appendChild(box);
    el = box;
  }

  /** Show now and let it paint, before work that blocks the main thread. */
  async function paint(name: string | null): Promise<void> {
    show(name);
    await new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  }

  function end(): void {
    clearTimeout(timer);
    since = 0;
    el?.remove();
    el = null;
  }

  return { begin, show, paint, end };
}

export type LoadingIndicator = ReturnType<typeof loadingIndicator>;
