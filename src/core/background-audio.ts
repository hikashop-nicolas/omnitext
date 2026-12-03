// Music that goes on with the screen off, on Android: tells the native side what is playing, so it
// can keep the app alive and show it on the lock screen, and does what the buttons there ask.

import { mediaPlaybackNative, type MediaPlaybackPlugin, type PlaybackInfo } from "./platform";

export interface Track {
  title: string;
  artist?: string;
  hasNext: boolean;
  hasPrevious: boolean;
}

export interface TrackControls {
  describe(): Track;
  next(): void;
  previous(): void;
}

export class BackgroundAudio {
  private media: HTMLMediaElement | null = null;
  private off: (() => void) | null = null;
  private listening: Promise<{ remove(): Promise<void> }> | null = null;
  private active = false;

  constructor(private readonly controls: TrackControls, private readonly native: MediaPlaybackPlugin | null = mediaPlaybackNative()) {}

  /** Another element plays now. Sound goes on in the background; a video has nobody watching. */
  follow(media: HTMLMediaElement, isAudio: boolean): void {
    this.off?.();
    this.off = null;
    this.media = media;
    if (!this.native) return;
    if (!isAudio) return this.release();
    this.listening ??= this.native.addListener("action", (e) => this.act(e.action, e.position));
    const tell = (): void => this.tell();
    // The gap between two songs is not a pause: the next one speaks for itself.
    const paused = (): void => {
      if (!(media.ended && this.controls.describe().hasNext)) tell();
    };
    const events = ["playing", "seeked", "ratechange", "durationchange"];
    for (const ev of events) media.addEventListener(ev, tell);
    media.addEventListener("pause", paused);
    this.off = () => {
      for (const ev of events) media.removeEventListener(ev, tell);
      media.removeEventListener("pause", paused);
    };
  }

  /** The title or the queue changed. */
  refresh(): void {
    if (this.active) this.tell();
  }

  stop(): void {
    this.off?.();
    this.off = null;
    this.media = null;
    this.release();
    void this.listening?.then((l) => l.remove()).catch(() => undefined);
    this.listening = null;
  }

  private release(): void {
    if (!this.active) return;
    this.active = false;
    void this.native?.stop().catch(() => undefined);
  }

  private tell(): void {
    const m = this.media;
    if (!m || !this.native) return;
    const playing = !m.paused && !m.ended;
    if (!playing && !this.active) return; // never started: nothing to keep
    this.active = true;
    const t = this.controls.describe();
    const info: PlaybackInfo = {
      title: t.title,
      artist: t.artist ?? "",
      playing,
      hasNext: t.hasNext,
      hasPrevious: t.hasPrevious,
      position: m.currentTime || 0,
      duration: Number.isFinite(m.duration) ? m.duration : 0,
      rate: m.playbackRate,
    };
    void this.native.update(info).catch(() => undefined);
  }

  private act(action: string, position?: number): void {
    const m = this.media;
    if (!m) return;
    if (action === "play") void m.play().catch(() => undefined);
    else if (action === "pause") m.pause();
    else if (action === "next") this.controls.next();
    else if (action === "previous") this.controls.previous();
    else if (action === "seek" && position !== undefined) m.currentTime = position;
  }
}
