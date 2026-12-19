import { describe, expect, it } from "vitest";
import type { RecentEntry } from "../core/recent-files";
import { recentView, relativeTime, usableHere } from "./recent-view";

const now = Date.UTC(2026, 11, 19, 12, 0);
const android = (name: string, ago = 0): RecentEntry => ({ id: name, name, openedAt: now - ago, kind: "android", uri: `content://x/${name}` });
const handle = (name: string): RecentEntry => ({ id: name, name, openedAt: now, kind: "handle", handle: {} as never });

describe("recent files on the start screen", () => {
  it("lists only what this platform can reopen", () => {
    const all = [android("a.txt"), handle("b.txt")];
    expect(usableHere(all, true).map((e) => e.name)).toEqual(["a.txt"]);
    expect(usableHere(all, false).map((e) => e.name)).toEqual(["b.txt"]);
  });

  it("badges the type, coloured by family", () => {
    expect(recentView(android("Report.docx"), "en", now)).toMatchObject({ ext: "DOCX", tint: "#2b579a" });
    expect(recentView(android("data.xlsx"), "en", now)).toMatchObject({ ext: "XLSX", tint: "#217346" });
    expect(recentView(android("archive.tar.gz"), "en", now)).toMatchObject({ ext: "GZ", tint: "#64748b" });
    expect(recentView(android("Makefile"), "en", now)).toMatchObject({ ext: "FILE" });
    expect(recentView(android("x.markdown"), "en", now).ext).toBe("MARK");
  });

  it("says how long ago, in the interface language", () => {
    const min = 60_000;
    expect(relativeTime(now, "en", now)).toBe("now");
    expect(relativeTime(now - 5 * min, "en", now)).toBe("5 minutes ago");
    expect(relativeTime(now - 3 * 60 * min, "en", now)).toBe("3 hours ago");
    expect(relativeTime(now - 24 * 60 * min, "en", now)).toBe("yesterday");
    expect(relativeTime(now - 24 * 60 * min, "fr", now)).toBe("hier");
    expect(relativeTime(now - 60 * 24 * 60 * min, "en", now)).toBe(new Date(now - 60 * 24 * 60 * min).toLocaleDateString("en"));
  });
});
