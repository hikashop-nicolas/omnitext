// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOADING_DELAY, loadingIndicator } from "./loading";

const label = (name: string | null) => (name ? `Opening ${name}` : "Opening");
const shown = (host: HTMLElement) => host.querySelector(".ot-loading");
const text = (host: HTMLElement) => host.querySelector(".ot-loading-label")?.textContent;

describe("opening spinner", () => {
  let host: HTMLElement;
  beforeEach(() => {
    vi.useFakeTimers();
    host = document.createElement("div");
  });
  afterEach(() => vi.useRealTimers());

  it("stays hidden for a quick open", () => {
    const l = loadingIndicator(host, label);
    l.begin("a.txt");
    vi.advanceTimersByTime(LOADING_DELAY - 1);
    l.end();
    vi.advanceTimersByTime(LOADING_DELAY);
    expect(shown(host)).toBeNull();
  });

  it("shows after the delay, with the file's name and a status role", () => {
    const l = loadingIndicator(host, label);
    l.begin("a.txt");
    vi.advanceTimersByTime(LOADING_DELAY);
    expect(shown(host)?.getAttribute("role")).toBe("status");
    expect(host.querySelector(".ot-loading-spinner")).not.toBeNull();
    expect(text(host)).toBe("Opening a.txt");
  });

  it("keeps the clock when a nested begin comes in before it shows", () => {
    const l = loadingIndicator(host, label);
    l.begin(null);
    vi.advanceTimersByTime(200);
    l.begin("big.mp4");
    vi.advanceTimersByTime(50);
    expect(text(host)).toBe("Opening big.mp4");
  });

  it("names the file on a begin while already shown, without a second spinner", () => {
    const l = loadingIndicator(host, label);
    l.begin(null);
    vi.advanceTimersByTime(LOADING_DELAY);
    expect(text(host)).toBe("Opening");
    l.begin("b.pdf");
    l.begin(null); // a later unnamed begin keeps the name
    expect(text(host)).toBe("Opening b.pdf");
    expect(host.querySelectorAll(".ot-loading")).toHaveLength(1);
  });

  it("end removes it and resets the clock for the next open", () => {
    const l = loadingIndicator(host, label);
    l.begin(null);
    vi.advanceTimersByTime(LOADING_DELAY);
    l.end();
    expect(shown(host)).toBeNull();
    vi.advanceTimersByTime(1000);
    l.begin("c.txt");
    vi.advanceTimersByTime(LOADING_DELAY - 1);
    expect(shown(host)).toBeNull();
    vi.advanceTimersByTime(1);
    expect(text(host)).toBe("Opening c.txt");
  });

  it("paint shows at once and waits for a frame", async () => {
    const l = loadingIndicator(host, label);
    let done = false;
    const p = l.paint("d.csv").then(() => (done = true));
    expect(text(host)).toBe("Opening d.csv");
    expect(done).toBe(false);
    await vi.runAllTimersAsync();
    await p;
    expect(done).toBe(true);
    // A pending begin timer does not add a second one.
    l.begin("d.csv");
    vi.advanceTimersByTime(LOADING_DELAY);
    expect(host.querySelectorAll(".ot-loading")).toHaveLength(1);
  });
});
