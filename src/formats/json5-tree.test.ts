import { describe, expect, it } from "vitest";
import JSON5 from "json5";
import { json5TreeWriter } from "./json5-tree";

const SRC = `// App settings
{
  name: 'My app', // shown in the title
  port: 8080,
  /* the features */
  features: [
    'search',
    'export', // beta
  ],
  owner: { first: "Ann", mail: "ann@example.com" },
}
`;

function edit(text: string, change: (v: any) => void): string {
  const value = JSON5.parse(text);
  change(value);
  const out = json5TreeWriter(text)(value);
  expect(JSON5.parse(out)).toEqual(value);
  return out;
}

describe("JSON5 tree edits keep the file", () => {
  it("returns the text unchanged when nothing changed", () => {
    expect(edit(SRC, () => {})).toBe(SRC);
  });

  it("replaces a changed value in its quote style, comments kept", () => {
    expect(edit(SRC, (v) => { v.name = "Our app's"; })).toBe(SRC.replace("'My app'", "'Our app\\'s'"));
    expect(edit(SRC, (v) => { v.port = 9090; v.owner.first = "Bo"; })).toBe(SRC.replace("8080", "9090").replace('"Ann"', '"Bo"'));
  });

  it("renames a key in place", () => {
    const out = edit(SRC, (v) => {
      const next: any = {};
      for (const [k, x] of Object.entries(v)) next[k === "port" ? "listen" : k] = x;
      for (const k of Object.keys(v)) delete v[k];
      Object.assign(v, next);
    });
    expect(out).toBe(SRC.replace("port: 8080", "listen: 8080"));
  });

  it("adds and removes entries line by line", () => {
    const out = edit(SRC, (v) => {
      v.features.push("print");
      delete v.port;
      v.debug = true;
    });
    expect(out).toContain("// shown in the title");
    expect(out).toContain("/* the features */");
    expect(out).toContain("'export', // beta\n    'print',\n  ],");
    expect(out).not.toContain("port:");
    expect(out).toContain('  owner: { first: "Ann", mail: "ann@example.com" },\n  debug: true,\n}');
  });

  it("edits a one-line object and an empty one", () => {
    expect(edit(SRC, (v) => { v.owner.phone = "1"; })).toContain('owner: { first: "Ann", mail: "ann@example.com", phone: "1" },');
    expect(edit(SRC, (v) => { delete v.owner.mail; })).toContain('owner: { first: "Ann" },');
    expect(edit("{\n  list: [],\n}\n", (v) => { v.list.push(1); })).toBe("{\n  list: [\n    1\n  ],\n}\n");
  });

  it("falls back to rewriting a reordered object", () => {
    const out = edit("{ a: 1, b: 2 } // note\n", (v) => {
      const { a, b } = v;
      delete v.a; delete v.b;
      Object.assign(v, { b, a });
    });
    expect(out).toBe(JSON5.stringify({ b: 2, a: 1 }, null, 2));
  });

  it("keeps CRLF line endings", () => {
    const crlf = SRC.replace(/\n/g, "\r\n");
    const out = edit(crlf, (v) => { v.debug = true; v.features.push("x"); });
    expect(/[^\r]\n/.test(out)).toBe(false);
  });
});
