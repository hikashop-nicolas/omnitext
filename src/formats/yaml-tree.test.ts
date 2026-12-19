import { describe, expect, it } from "vitest";
import { load } from "js-yaml";
import { stringifyKeepingComments } from "./yaml-tree";

const SRC = `# Site settings
title: My site   # shown in the tab
port: 8080
tags:
  - news    # first
  - blog
owner:
  name: Ann
  # contact
  mail: "ann@example.com"
`;

/** The tree's edit: take what js-yaml read, change it, write it back. */
function edit(text: string, change: (v: Record<string, any>) => void): string {
  const value = load(text) as Record<string, any>;
  change(value);
  return stringifyKeepingComments(text)(value);
}

describe("YAML tree edits keep the file", () => {
  it("returns the text unchanged when nothing changed", () => {
    expect(edit(SRC, () => {})).toBe(SRC);
  });

  it("keeps every comment and the quoting of untouched values", () => {
    const out = edit(SRC, (v) => { v.title = "Our site"; });
    expect(out).toBe(SRC.replace("My site", "Our site"));
  });

  it("edits nested values, lists, added and removed keys", () => {
    const out = edit(SRC, (v) => {
      v.owner.name = "Bo";
      v.tags.push("misc");
      v.extra = true;
      delete v.port;
    });
    expect(out).toContain("# Site settings");
    expect(out).toContain("# shown in the tab");
    expect(out).toMatch(/- news +# first/);
    expect(out).toContain("# contact");
    expect(out).toContain('mail: "ann@example.com"');
    expect(load(out)).toEqual({ title: "My site", tags: ["news", "blog", "misc"], owner: { name: "Bo", mail: "ann@example.com" }, extra: true });
  });

  it("keeps a renamed key's comment and place", () => {
    const out = edit(SRC, (v) => {
      const next: Record<string, any> = {};
      for (const [k, x] of Object.entries(v)) next[k === "title" ? "name" : k] = x;
      for (const k of Object.keys(v)) delete v[k];
      Object.assign(v, next);
    });
    expect(out.split("\n")[1]).toBe("name: My site   # shown in the tab");
  });

  it("quotes a string that would read as another type", () => {
    const out = edit(SRC, (v) => { v.port = "8081"; });
    expect(load(out)).toMatchObject({ port: "8081" });
    const out2 = edit(SRC, (v) => { v.title = "true"; });
    expect(load(out2)).toMatchObject({ title: "true" });
  });

  it("keeps anchors and aliases that were not edited", () => {
    const src = "base: &b\n  x: 1\ncopy: *b\nother: 2\n";
    const out = edit(src, (v) => { v.other = 3; });
    expect(out).toBe("base: &b\n  x: 1\ncopy: *b\nother: 3\n");
  });
});
