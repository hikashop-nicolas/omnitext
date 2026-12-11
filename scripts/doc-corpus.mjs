#!/usr/bin/env node
// Fetches the public AsciiDoc and Markdown documents listed in doc-corpus.sources.json, each at
// its pinned commit, into corpus/docs (gitignored, never committed). With the Ruby asciidoctor
// gem installed, it also writes reference HTML to corpus/docs/_ref-adoc for the comparison.
//   node scripts/doc-corpus.mjs            fetch what is missing, then the reference
//   node scripts/doc-corpus.mjs --refresh  fetch everything again
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "corpus", "docs");
const { sources } = JSON.parse(readFileSync(join(root, "scripts", "doc-corpus.sources.json"), "utf8"));
const refresh = process.argv.includes("--refresh");
const git = (cwd, ...args) => execFileSync("git", args, { cwd, stdio: ["ignore", "ignore", "inherit"] });

for (const s of sources) {
  const dir = join(out, s.name);
  if (existsSync(join(dir, ".git")) && !refresh) continue;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  console.log(`${s.name} @ ${s.commit.slice(0, 10)}`);
  git(dir, "init", "-q");
  git(dir, "remote", "add", "origin", s.repo);
  git(dir, "config", "remote.origin.partialclonefilter", "blob:none");
  git(dir, "sparse-checkout", "set", "--no-cone", ...s.paths);
  git(dir, "fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", s.commit);
  git(dir, "checkout", "-q", "FETCH_HEAD");
}

const ref = join(root, "scripts", "doc-corpus-ref.rb");
try {
  execFileSync("ruby", [ref, join(out, "adoc"), join(out, "_ref-adoc")], { stdio: "inherit" });
} catch {
  console.log("No reference HTML: install the asciidoctor gem (gem install --user-install asciidoctor) to compare with Ruby Asciidoctor.");
}
