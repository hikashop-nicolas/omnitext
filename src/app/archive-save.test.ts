import { describe, expect, it } from "vitest";
import { gunzipSync, strFromU8, strToU8, zipSync } from "fflate";
import { readArchive, writeArchive } from "../core/archive";
import { archiveDestination, entryBytes, usableExport, withEntry } from "./archive-save";

const names = (bytes: Uint8Array) => Object.fromEntries(readArchive(bytes).map((e) => [e.name, strFromU8(e.data)]));

describe("saving an entry back into its archive", () => {
  it("replaces the entry in a zip and keeps the others", async () => {
    const zip = zipSync({ "a.txt": strToU8("old"), "dir/b.txt": strToU8("other") });
    const out = await withEntry(zip, "a.txt", strToU8("new"));
    expect(names(out!)).toEqual({ "a.txt": "new", "dir/b.txt": "other" });
  });

  it("writes a tar back as a tar, and a tgz as a tgz", async () => {
    const entries = [{ name: "a.txt", data: strToU8("old") }, { name: "b.txt", data: strToU8("kept") }];
    for (const kind of ["tar", "tgz"] as const) {
      const out = (await withEntry(writeArchive(kind, entries), "a.txt", strToU8("new")))!;
      expect(out[0] === 0x1f && out[1] === 0x8b).toBe(kind === "tgz");
      expect(names(out)).toEqual({ "a.txt": "new", "b.txt": "kept" });
    }
  });

  it("adds an entry that is not there yet", async () => {
    const out = await withEntry(zipSync({ "a.txt": strToU8("a") }), "new/c.txt", strToU8("c"));
    expect(names(out!)).toEqual({ "a.txt": "a", "new/c.txt": "c" });
  });

  it("refuses an archive it cannot write instead of replacing it with one file", async () => {
    const rar = new Uint8Array([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00, ...new Array(600).fill(0)]);
    expect(await withEntry(rar, "a.txt", strToU8("x"))).toBeNull();
  });

  it("compresses a .gz entry again, and leaves other entries as they are", async () => {
    expect(strFromU8(gunzipSync(await entryBytes("logs/app.log.gz", strToU8("line"))))).toBe("line");
    expect(strFromU8(await entryBytes("notes.txt", strToU8("line")))).toBe("line");
    expect(strFromU8(gunzipSync(await entryBytes("cache/a.body", strToU8("line"), true)))).toBe("line");
    expect(strFromU8(await entryBytes("bundle.tar.gz", strToU8("raw")))).toBe("raw");
  });
});

describe("archiveDestination", () => {
  it("writes the archive's own Android document only with a write grant, and asks otherwise", () => {
    expect(archiveDestination({ parentNativeUri: "content://a.zip", parentNativeWritable: true }, true)).toBe("original");
    expect(archiveDestination({ parentNativeUri: "content://a.zip", parentNativeWritable: false }, true)).toBe("ask");
    expect(archiveDestination({}, true)).toBe("ask");
  });

  it("uses the file handle in a browser, else a download", () => {
    expect(archiveDestination({ parentHandle: { createWritable: () => null } }, false)).toBe("handle");
    expect(archiveDestination({ parentHandle: null, parentNativeUri: "content://a.zip", parentNativeWritable: true }, false)).toBe("download");
  });
});

describe("usableExport", () => {
  it("refuses a missing export, and an empty one from a binary editor", () => {
    expect(usableExport(undefined, true)).toBe(false);
    expect(usableExport(new Uint8Array(), true)).toBe(false);
    expect(usableExport(new Uint8Array([1]), true)).toBe(true);
    // An emptied text file is a real edit.
    expect(usableExport(new Uint8Array(), false)).toBe(true);
  });
});
