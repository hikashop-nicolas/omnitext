// The format registry as the app declares it, read from src/formats for the scripts that
// describe it (format pages, the web manifest's file handlers).
import { readdirSync } from "node:fs";
import { register } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// The app's modules import each other without file extensions, which node does not resolve
// on its own. Must run before the dynamic imports below.
register("./ts-resolve-hook.mjs", import.meta.url);

const root = fileURLToPath(new URL("..", import.meta.url));

// ---------------------------------------------------------------------------
// The registry, as the app itself declares it
// ---------------------------------------------------------------------------

/** Every format descriptor the app defines, by id. Node strips the types for us. */
export async function loadManifests() {
  const dir = join(root, "src", "formats");
  const wanted = (f) => f.endsWith(".ts") && !f.endsWith(".impl.ts") && !f.endsWith(".test.ts");
  // Some formats are a directory (csv), so look one level down as well.
  const files = readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? readdirSync(join(dir, e.name)).filter(wanted).map((f) => join(e.name, f))
      : wanted(e.name)
        ? [e.name]
        : [],
  );
  const byId = new Map();
  const skipped = [];
  for (const f of files) {
    let mod;
    try {
      mod = await import(join(dir, f));
    } catch (e) {
      // A module that needs a browser is not one we describe on a page, but say so: a
      // silent skip here once turned a resolution failure into "the app dropped this
      // format", which sent me looking in the wrong place entirely.
      skipped.push(`${f}: ${String(e.message).split("\n")[0]}`);
      continue;
    }
    for (const [name, value] of Object.entries(mod)) {
      // Most formats are exported as a descriptor object...
      if (value && typeof value === "object" && value.manifest?.kind === "format") {
        byId.set(value.manifest.id, value.manifest);
      }
      // ...but the media, image, archive and long-tail code formats come from a factory
      // (makeViewerFormats, makeTextFormats). Those are most of what the app opens, so a
      // loader that only looked at plain exports could not describe any of them.
      if (typeof value === "function" && /^make\w*Formats$/.test(name)) {
        for (const d of value()) {
          if (d?.manifest?.kind === "format") byId.set(d.manifest.id, d.manifest);
        }
      }
    }
  }
  return { byId, skipped };
}
