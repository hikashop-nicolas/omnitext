import { describe, expect, it, vi } from "vitest";
import { BackgroundAudio } from "./background-audio";
import type { MediaPlaybackPlugin, PlaybackInfo } from "./platform";

vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => false }, registerPlugin: () => ({}) }));

class FakeMedia extends EventTarget {
  paused = true;
  ended = false;
  currentTime = 3;
  duration = 100;
  playbackRate = 1;
  play = vi.fn(async () => undefined);
  pause = vi.fn();
  state(type: string, s: Partial<FakeMedia>): void {
    Object.assign(this, s);
    this.dispatchEvent(new Event(type));
  }
}

function setup(hasNext = true) {
  const told: PlaybackInfo[] = [];
  let press: (e: { action: string; position?: number }) => void = () => undefined;
  const remove = vi.fn(async () => undefined);
  const native = {
    update: vi.fn(async (i: PlaybackInfo) => void told.push(i)),
    stop: vi.fn(async () => undefined),
    addListener: vi.fn(async (_e: "action", fn: typeof press) => ((press = fn), { remove })),
  } satisfies MediaPlaybackPlugin;
  const controls = { describe: () => ({ title: "Song", hasNext, hasPrevious: false }), next: vi.fn(), previous: vi.fn() };
  const bg = new BackgroundAudio(controls, native);
  const media = new FakeMedia();
  bg.follow(media as unknown as HTMLMediaElement, true);
  return { told, native, controls, bg, media, remove, press: (e: { action: string; position?: number }) => press(e) };
}

describe("BackgroundAudio", () => {
  it("says nothing until something plays, then says what and where", () => {
    const { told, media } = setup();
    media.state("durationchange", {});
    expect(told).toEqual([]);
    media.state("playing", { paused: false });
    expect(told.at(-1)).toMatchObject({ title: "Song", playing: true, position: 3, duration: 100, hasNext: true });
    media.state("pause", { paused: true });
    expect(told.at(-1)!.playing).toBe(false);
  });

  it("does not call the gap between two songs a pause, but does the end of the last", () => {
    const a = setup(true);
    a.media.state("playing", { paused: false });
    a.media.state("pause", { paused: true, ended: true });
    expect(a.told.at(-1)!.playing).toBe(true);
    const b = setup(false);
    b.media.state("playing", { paused: false });
    b.media.state("pause", { paused: true, ended: true });
    expect(b.told.at(-1)!.playing).toBe(false);
  });

  it("does what the lock screen asks", () => {
    const { press, media, controls } = setup();
    press({ action: "play" });
    press({ action: "pause" });
    press({ action: "next" });
    press({ action: "previous" });
    press({ action: "seek", position: 42 });
    expect(media.play).toHaveBeenCalledOnce();
    expect(media.pause).toHaveBeenCalledOnce();
    expect(controls.next).toHaveBeenCalledOnce();
    expect(controls.previous).toHaveBeenCalledOnce();
    expect(media.currentTime).toBe(42);
  });

  it("follows the next element only, and lets go for a video and at the end", async () => {
    const { bg, media, native, told, remove } = setup();
    media.state("playing", { paused: false });
    const next = new FakeMedia();
    bg.follow(next as unknown as HTMLMediaElement, true);
    const n = told.length;
    media.state("pause", { paused: true });
    expect(told.length).toBe(n);
    bg.follow(new FakeMedia() as unknown as HTMLMediaElement, false);
    expect(native.stop).toHaveBeenCalledOnce();
    bg.stop();
    await Promise.resolve();
    await Promise.resolve();
    expect(remove).toHaveBeenCalledOnce();
  });
});
