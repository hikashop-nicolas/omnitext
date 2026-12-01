#!/usr/bin/env node
// Typecheck src/ against the real craftbridge API instead of src/stubs (CRAFTBRIDGE_DIR, else
// vendor/craftbridge). The default tsconfig keeps the stubs, so a checkout with no engine still checks.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const dir = resolve(process.env.CRAFTBRIDGE_DIR ?? "vendor/craftbridge");
if (!existsSync(`${dir}/src/pdf/index.ts`)) {
  console.error(`No craftbridge sources at ${dir}: set CRAFTBRIDGE_DIR or run scripts/build-craftbridge.sh.`);
  process.exit(1);
}
const out = resolve("node_modules/.cache/omnitext");
mkdirSync(out, { recursive: true });
const config = {
  extends: resolve("tsconfig.json"),
  compilerOptions: {
    noEmit: true,
    paths: {
      "@intity/epub-js": [resolve("node_modules/@intity/epub-js/types/index.d.ts")],
      "craftbridge/pdf": [`${dir}/src/pdf/index.ts`],
      "craftbridge/deck": [`${dir}/src/deck/index.ts`],
    },
  },
  include: [resolve("src")],
  // the stubs stand in for what this check reads for real
  exclude: [resolve("src/stubs")],
};
const file = `${out}/tsconfig.craftbridge.json`;
writeFileSync(file, JSON.stringify(config, null, 2));
try {
  execFileSync("npx", ["tsc", "-p", file], { stdio: "inherit" });
} catch {
  process.exit(1);
}
console.log(`src/ typechecks against craftbridge at ${dir}`);
