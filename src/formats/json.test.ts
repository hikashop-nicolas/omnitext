import { describe, it, expect } from "vitest";
import { jsonFormat } from "./json";
import { stringifyLike } from "./json.impl";

const score = (sample: string) => jsonFormat.detect({ sample });

describe("json detect", () => {
  it("claims objects and arrays", () => {
    expect(score('{"a": 1}')).toBeGreaterThan(0);
    expect(score('  [1, 2, {"b": "]"}]\n')).toBeGreaterThan(0);
    // A sample cut off mid-value still looks like JSON.
    expect(score('{"items": [1, 2, 3, ')).toBeGreaterThan(0);
  });

  it("does not claim a kernel log that opens with a bracket (issue #43)", () => {
    expect(score("[    0.000000] Booting Linux on physical CPU 0x0\n[    0.000000] Linux version 6.1\n")).toBe(0);
    expect(score("[INFO] server started\n")).toBe(0);
  });
});

describe("tree edits keep the file's layout", () => {
  const again = (text: string) => stringifyLike(text)(JSON.parse(text));
  it("keeps the indent and the final newline", () => {
    expect(again('{\n    "a": 1,\n    "b": {\n        "c": true\n    }\n}\n')).toBe('{\n    "a": 1,\n    "b": {\n        "c": true\n    }\n}\n');
    expect(again('{\n\t"a": 1\n}')).toBe('{\n\t"a": 1\n}');
  });
  it("keeps a one-line file on one line", () => {
    expect(again('{"a":[1,2],"b":"x"}')).toBe('{"a":[1,2],"b":"x"}');
    expect(again('{"a":1}\n')).toBe('{"a":1}\n');
  });
});
