import {
  createMediaPlayer,
  entryFromFile,
  isRemote,
  sidecarsOf,
  type MediaPlayerHandle,
  type MediaSource,
  type PlaylistHandle,
  type QueueEntry,
} from "mediaplay";
import type { EditorInstance, EditorModule, EditorMountContext, HostAPI } from "../core/types";
import { requestRemoteMedia } from "../remote-consent";
import { setActiveQueue, takeHandedOverFiles, type HandedFile } from "../core/media-handoff";
import { BackgroundAudio } from "../core/background-audio";
import { activeQueueOf, entriesFromFiles, pickFolderFiles, playlistKind, queueFromPlaylistFile, sortMedia } from "../core/media-queue";

export { setLocale } from "mediaplay"; // the descriptor loads the app's language with it before anything is shown


// Thin adapter wrapping the standalone mediaplay library (a read-only audio/video
// player: plays the bytes directly, remuxes in memory when the browser can't, and
// renders embedded and external subtitles including styled ASS) as an Omnitext editor
// module. mediaplay draws its own player chrome and overlays and serves its libass
// worker from octopus/ under baseURI (which Omnitext already populates); this adapter
// just hands it the document bytes, syncs the locale, and keeps a handle for teardown.
//
// A selection of files, a folder, or a playlist file becomes a queue: the app opens the first
// file as the document and hands the rest over (core/media-queue.ts); mediaplay does the rest.
class MediaInstance implements EditorInstance {
  constructor(private readonly host: HostAPI) {}
  private handle: MediaPlayerHandle | null = null;
  private bytes: Uint8Array | null = null;
  private container: HTMLElement | null = null;
  private ctx: EditorMountContext | null = null;
  private queue: PlaylistHandle | null = null;
  /** What the current track calls itself, read off its tags by the queue as it plays. */
  private readonly background = new BackgroundAudio({
    describe: () => {
      const i = this.queue?.getIndex() ?? 0;
      const entries = this.queue?.getQueue() ?? [];
      const entry = entries[i];
      const wraps = this.queue ? this.queue.getRepeat() === "all" || this.queue.getShuffle() : false;
      return {
        title: entry?.title ?? this.ctx?.filename ?? "",
        artist: entry?.artist,
        hasNext: entries.length > 1 && (wraps || i < entries.length - 1),
        hasPrevious: entries.length > 1,
      };
    },
    next: () => this.queue?.next(),
    previous: () => this.queue?.previous(),
  });

  mount(container: HTMLElement, ctx: EditorMountContext): void {
    this.bytes = ctx.bytes;
    this.container = container;
    this.ctx = ctx;
    const files = takeHandedOverFiles();
    const name = ctx.filename ?? "";
    if (playlistKind(name) && ctx.blob) {
      void this.mountPlaylist(ctx.blob as File, files ?? []);
    } else if (files && sortMedia(files).length > 1) {
      const entries = entriesFromFiles(files);
      // The file this document was opened on is already in hand; do not fetch it a second time.
      // Unless it is one piece of a DVD film, whose entry joins them all.
      const own = entries.findIndex((e) => e.title === ctx.filename);
      if (own >= 0 && ctx.blob && !entries[own]!.parts) {
        const { load } = entryFromFile({ name: ctx.filename ?? "", type: ctx.mime, load: async () => ctx.blob! }, sidecarsOf({ name: ctx.filename ?? "", webkitRelativePath: entries[own]!.source }, files));
        entries[own]!.load = load;
      }
      this.mountQueue(entries, Math.max(0, own));
    } else {
      this.mountSingle(files ?? []);
    }
  }

  private mountSingle(files: HandedFile[]): void {
    const ctx = this.ctx!;
    // Lyrics or subtitles chosen along with it; the media itself is already in hand.
    const own = files.find((f) => f.name === ctx.filename) ?? { name: ctx.filename ?? "" };
    const sidecars: MediaSource["sidecars"] = sidecarsOf(own, files).map((f) => ({ name: f.name, load: async () => (f.load ? f.load() : (f as unknown as Blob)) }));
    // Prefer the on-disk Blob so a multi-GB video streams from disk (mediaplay reads it for
    // playback, remux and synced audio) instead of being held in memory. Only fall back to
    // bytes for an in-memory source (e.g. media extracted from inside an archive).
    this.handle = createMediaPlayer(this.container!, ctx.blob
      ? { blob: ctx.blob, mime: ctx.mime, filename: ctx.filename, sidecars }
      : { bytes: ctx.bytes ?? new Uint8Array(0), mime: ctx.mime, filename: ctx.filename, sidecars }, { onMedia: this.onMedia });
  }

  private mountQueue(entries: QueueEntry[], startIndex: number, onChooseFolder?: () => void): void {
    const hosts = (): string[] => [...new Set(entries.filter((e) => e.unavailable === "remote").map((e) => hostOf(e.source ?? "")))];
    const player = createMediaPlayer(this.container!, entries, {
      startIndex,
      onMedia: this.onMedia,
      onQueueChange: () => this.background.refresh(),
      onTrackChange: (_i, entry) => this.host.workspace.setTitle?.(entry.title), // the title follows what is playing
      allowRemote: () => requestRemoteMedia(hosts()),
      onChooseFolder,
    });
    this.handle = this.queue = player;
    setActiveQueue(activeQueueOf(player));
  }

  /** A playlist file: its lines are looked up among the files handed over, and if none were (it
   *  was opened alone) the list says so and offers to look in a folder. */
  private async mountPlaylist(file: File, among: HandedFile[]): Promise<void> {
    let entries: QueueEntry[];
    try {
      entries = await queueFromPlaylistFile(file, among);
    } catch (e) {
      this.mountMessage(e instanceof Error ? e.message : String(e));
      return;
    }
    if (!this.container?.isConnected) return; // closed while it was being read
    const chooseFolder = async (): Promise<void> => {
      const picked = await pickFolderFiles();
      if (!picked) return;
      this.handle?.destroy();
      this.handle = null;
      this.container!.textContent = "";
      this.mountQueue(await queueFromPlaylistFile(file, picked), 0, chooseFolder);
    };
    this.mountQueue(entries, Math.max(0, entries.findIndex((e) => !e.unavailable)), chooseFolder);
  }

  private readonly onMedia = (media: HTMLMediaElement, isAudio: boolean): void => this.background.follow(media, isAudio);

  private mountMessage(text: string): void {
    const d = document.createElement("div");
    d.className = "ot-media-msg";
    d.textContent = text;
    this.container?.appendChild(d);
  }

  getText(): string {
    return "";
  }

  getBytes(): Uint8Array | undefined {
    return this.bytes ?? undefined;
  }

  selection(): unknown {
    return null;
  }

  focus(): void {
    this.handle?.focus();
  }

  dispose(): void {
    setActiveQueue(null);
    this.background.stop();
    this.queue = null;
    this.handle?.destroy();
    this.handle = null;
  }
}

function hostOf(url: string): string {
  try {
    return isRemote(url) ? new URL(url).host : url;
  } catch {
    return url;
  }
}

export const mediaEditor: EditorModule = {
  create: (host) => new MediaInstance(host),
};
