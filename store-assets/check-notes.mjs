// Checks release notes in the Play Console format: every store language, bullets only, 500 characters at most.
//   node store-assets/check-notes.mjs store-assets/whats-new-<version>.play.txt
import { readFileSync } from "node:fs";

const notes = readFileSync(process.argv[2], "utf8");
const listing = readFileSync(new URL("./listing/texts.txt", import.meta.url), "utf8");
const want = [...listing.matchAll(/^@@ (\S+)/gm)].map((m) => m[1]);
const got = new Map([...notes.matchAll(/^<([\w-]+)>\n([\s\S]*?)\n<\/\1>$/gm)].map((m) => [m[1], m[2]]));
const bullets = (t) => t.split("\n").length;
const problems = [];
for (const l of want) if (!got.has(l)) problems.push(`${l}: missing`);
for (const [l, text] of got) {
  if (!want.includes(l)) problems.push(`${l}: not a store language`);
  if (text.length > 500) problems.push(`${l}: ${text.length} characters, 500 at most`);
  if (text.split("\n").some((line) => !line.startsWith("• "))) problems.push(`${l}: a line is not a bullet`);
  if (bullets(text) !== bullets(got.get("en-US") ?? "")) problems.push(`${l}: not as many bullets as en-US`);
}
console.log(problems.join("\n") || `${got.size} languages, all fine`);
process.exit(problems.length ? 1 : 0);
