import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import en from "./en";
import type { Dict } from "./index";

// Every literal t("...") key in src/ and every data-i18n* key in index.html must exist in en,
// or the UI shows the raw key. Dynamic keys (t(`x.${id}`)) are out of reach of this check.
function sources(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...sources(p));
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.ts$|\.d\.ts$/.test(e.name)) out.push(p);
  }
  return out;
}

const lookup = (key: string): unknown =>
  key.split(".").reduce<unknown>((n, part) => (n && typeof n === "object" ? (n as Dict)[part] : undefined), en);

/** A key resolves to a string, or to a plural entry (an object of strings). */
const exists = (key: string): boolean => {
  const v = lookup(key);
  return typeof v === "string" || (!!v && typeof v === "object" && Object.values(v).every((s) => typeof s === "string"));
};

describe("i18n keys used by the code", () => {
  it("every literal t() key in src/ exists in en", () => {
    const missing: string[] = [];
    let seen = 0;
    for (const file of sources("src")) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/(?<![\w.$])t\(\s*(["'])([A-Za-z][\w-]*(?:\.[\w-]+)+)\1/g)) {
        seen++;
        if (!exists(m[2]!)) missing.push(`${file}: ${m[2]}`);
      }
    }
    expect(seen).toBeGreaterThan(500);
    expect(missing).toEqual([]);
  });

  it("every data-i18n* key in index.html and src/ exists in en", () => {
    const missing: string[] = [];
    let seen = 0;
    for (const file of ["index.html", ...sources("src")]) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/data-i18n(?:-[a-z]+)?="([^"$]+)"/g)) {
        seen++;
        if (!exists(m[1]!)) missing.push(`${file}: ${m[1]}`);
      }
    }
    expect(seen).toBeGreaterThan(50);
    expect(missing).toEqual([]);
  });
});
