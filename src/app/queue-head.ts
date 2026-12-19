// Which file a selection of several opens first when it is a media queue (files picked on the
// desktop, documents from Android's picker): the same rule for both.

export interface QueueTests<T> {
  name(item: T): string;
  /** The order media play in: the relative path on the desktop, the name on Android. */
  sortKey(item: T): string;
  isPlaylist(item: T): boolean;
  isMedia(item: T): boolean;
  isSidecar(name: string): boolean;
  compare(a: string, b: string): number;
}

/** A playlist file, else the first song or film when there are several or one came with its
 *  lyrics or subtitles; undefined when the selection is not a queue. */
export function queueHead<T>(items: readonly T[], at: QueueTests<T>): T | undefined {
  if (items.length < 2) return undefined;
  const playlist = items.find((x) => at.isPlaylist(x) && !at.isSidecar(at.name(x)));
  if (playlist) return playlist;
  const media = items.filter((x) => !at.isPlaylist(x) && at.isMedia(x)).sort((a, b) => at.compare(at.sortKey(a), at.sortKey(b)));
  const sides = items.some((x) => at.isSidecar(at.name(x)));
  return media.length > 1 || sides ? media[0] : undefined;
}
