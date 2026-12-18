#!/bin/sh
# Builds the Portable Markdown engine (pmd-rs's pmd-web crate, Rust to wasm, MIT) into vendor/pmd/pmd.wasm,
# at the commit in pmd.rev. Needs git and a Rust toolchain (1.85 or newer) with the wasm32-unknown-unknown target.
# The module has no imports and no bindings, so no wasm-bindgen; a build without it leaves the .pmd viewer out.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
rev=$(tr -d '[:space:]' < "$here/pmd.rev")
dir="$here/vendor/pmd"
src="$dir/pmd-rs"
if [ ! -d "$src/.git" ]; then
  mkdir -p "$src"
  git init --quiet "$src"
  git -C "$src" remote add origin https://github.com/portable-markdown/pmd-rs.git
fi
if [ "$(git -C "$src" rev-parse HEAD 2>/dev/null || true)" != "$rev" ]; then
  git -C "$src" fetch --quiet --depth 1 origin "$rev"
  git -C "$src" -c advice.detachedHead=false checkout --quiet --detach "$rev"
fi
rustc --version
# Paths are remapped so the module is the same bytes wherever it is built.
(cd "$src" && RUSTFLAGS="${RUSTFLAGS:-} --remap-path-prefix=$src=/pmd-rs --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo" \
  cargo build --quiet --locked --release -p pmd-web --target wasm32-unknown-unknown)
cp "$src/target/wasm32-unknown-unknown/release/pmd_web.wasm" "$dir/pmd.wasm"
cp "$src/LICENSE" "$dir/LICENSE"
# Rust 1.99.1 at the pinned commit gives sha256 30c7d33be59f2f8115f472f0c5fb78e21cbcf74eb2489084bbdeddf8917c5dbc.
sum=$( (sha256sum "$dir/pmd.wasm" 2>/dev/null || shasum -a 256 "$dir/pmd.wasm") | cut -d' ' -f1)
echo "pmd.wasm: $(wc -c < "$dir/pmd.wasm" | tr -d ' ') bytes, sha256 $sum"
