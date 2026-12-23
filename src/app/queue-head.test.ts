import { describe, expect, it } from "vitest";
import { queueHead, type QueueTests } from "./queue-head";
import { renamed } from "./rename";

const tests: QueueTests<string> = {
  name: (x) => x.split("/").pop()!,
  sortKey: (x) => x,
  isPlaylist: (x) => /\.(m3u8?|pls)$/i.test(x),
  isMedia: (x) => /\.(mp3|mp4|ogg)$/i.test(x),
  isSidecar: (n) => /\.(srt|vtt|lrc)$/i.test(n),
  compare: (a, b) => a.localeCompare(b, undefined, { numeric: true }),
};

describe("queueHead", () => {
  it("is nothing for one file", () => expect(queueHead(["a.mp3"], tests)).toBeUndefined());
  it("prefers a playlist file", () => expect(queueHead(["b.mp3", "list.m3u", "a.mp3"], tests)).toBe("list.m3u"));
  it("starts several songs at the first in natural order", () => expect(queueHead(["t10.mp3", "t2.mp3", "notes.txt"], tests)).toBe("t2.mp3"));
  it("opens one film with its subtitles as the film", () => expect(queueHead(["subs.srt", "film.mp4"], tests)).toBe("film.mp4"));
  it("leaves one song among documents to the ordinary rule", () => expect(queueHead(["letter.docx", "song.mp3"], tests)).toBeUndefined());
  it("is nothing without media", () => expect(queueHead(["a.txt", "b.txt"], tests)).toBeUndefined());
});

describe("renamed", () => {
  it("renames a plain file", () => expect(renamed("new.txt", null)).toEqual({ filename: "new.txt", gzipName: null }));
  it("keeps compressing under a .gz name", () => expect(renamed("log.TXT.GZ", "old.txt.gz")).toEqual({ filename: "log.TXT", gzipName: "log.TXT.GZ" }));
  it("stops compressing when .gz is dropped", () => expect(renamed("log.txt", "old.txt.gz")).toEqual({ filename: "log.txt", gzipName: null }));
  it("keeps compressing what never said .gz", () => expect(renamed("b.body", "a.body")).toEqual({ filename: "b.body", gzipName: "b.body" }));
});
