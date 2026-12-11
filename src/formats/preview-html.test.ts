// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { cleanPreviewHtml, mediaKind } from "./preview-html";
import { markdownImpl } from "./markdown.impl";
import type { PreviewView } from "../core/types";

describe("cleanPreviewHtml", () => {
  it("tells audio and video addresses from pictures, ignoring the query", () => {
    expect(mediaKind("https://x.test/clip.MP4?t=3")).toBe("video");
    expect(mediaKind("song.ogg#t=1")).toBe("audio");
    expect(mediaKind("https://x.test/pic.png")).toBeNull();
    expect(mediaKind(null)).toBeNull();
  });

  it("turns a media image into a player that waits for play", () => {
    const html = cleanPreviewHtml('<p><img src="https://x.test/a.mp4" alt="Clip"><img src="https://x.test/b.mp3"><img src="c.png"></p>');
    const box = document.createElement("div");
    box.innerHTML = html;
    const video = box.querySelector("video")!;
    expect(video.getAttribute("src")).toBe("https://x.test/a.mp4");
    expect(video.getAttribute("title")).toBe("Clip");
    expect(video.hasAttribute("controls")).toBe(true);
    expect(video.getAttribute("preload")).toBe("none");
    expect(box.querySelector("audio")!.getAttribute("src")).toBe("https://x.test/b.mp3");
    expect(box.querySelector("img")!.getAttribute("src")).toBe("c.png");
  });

  it("keeps written players but drops autoplay and scripts", () => {
    const html = cleanPreviewHtml('<video src="v.webm" autoplay onplay="alert(1)"></video><script>alert(1)</script>');
    expect(html).toContain("<video");
    expect(html).toContain("controls");
    expect(html).not.toMatch(/autoplay|onplay|script/);
  });

  it("is what the Markdown preview uses", () => {
    const view = markdownImpl.toView!("![clip](https://x.test/a.webm)", "preview") as PreviewView;
    // preload comes before src, so the player never starts fetching
    expect(view.html).toMatch(/<video preload="none"[^>]*src="https:\/\/x\.test\/a\.webm"/);
  });
});
