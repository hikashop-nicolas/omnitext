// Copies tikzkit's Computer Modern fonts and their licences into public/tikzkit/fonts/, where
// TikZ drawings load them on use. Its math fonts are left out: the KaTeX ones stand in.
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";

const SRC = "node_modules/@gezhi-io/tikzkit/web/fonts";
const OUT = "public/tikzkit/fonts";
mkdirSync(OUT, { recursive: true });
let n = 0;
for (const f of readdirSync(SRC)) {
  if (/^TikZKit(Math_|Heros)/.test(f) || !/\.(woff|txt)$/.test(f) || /(Heros|Latin-Modern-Math|GUST)/.test(f)) continue;
  copyFileSync(`${SRC}/${f}`, `${OUT}/${f}`);
  n++;
}
console.log(`tikzkit fonts: ${n} files -> ${OUT}`);
