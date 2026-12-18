// Capacitor runs this after copying dist. Keep the web build compressed and its
// hashed URLs intact. CraftBridge accepts decoded WebAssembly at the same URLs
// (as with Content-Encoding: br). Let APK compression handle the Android copy.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";

if (process.env.CAPACITOR_PLATFORM_NAME === "android") {
  const assets = "android/app/src/main/assets/public/assets";
  const magic = Buffer.from([0, 0x61, 0x73, 0x6d]);
  for (const file of readdirSync(assets)) {
    if (!/^(pdf|deck)craft_wasm_bg\.wasm-[\w-]+\.br$/.test(file)) continue;
    const path = join(assets, file);
    const bytes = readFileSync(path);
    if (bytes.subarray(0, 4).equals(magic)) continue;
    const wasm = brotliDecompressSync(bytes);
    if (!wasm.subarray(0, 4).equals(magic)) throw new Error(`Invalid WebAssembly in ${file}`);
    writeFileSync(path, wasm);
  }
}
