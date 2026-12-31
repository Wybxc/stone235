#!/bin/sh
set -eu
export PATH="$HOME/.cargo/bin:$PATH"
if [ "${CF_PAGES:-}" = 1 ]; then
  mkdir -p .build
  sh scripts/pages.sh
fi

version=$(sed -n 's/^wasm-bindgen = "=\([^"]*\)"/\1/p' engine/Cargo.toml)
root="$PWD/.build/bindgen-$version"
export PATH="$root/bin:$PATH"
# Verify the official Linux release before using it on Pages and CI.
linux_cli() {
  name="wasm-bindgen-$version-x86_64-unknown-linux-musl"
  archive="$root/$name.tar.gz"
  sha=98086fb6ceb07d67906c476c7d1ea86fa1a0c6b8ccf5d1023acdaf7088fec862
  curl -fsSL --retry 2 "https://github.com/wasm-bindgen/wasm-bindgen/releases/download/$version/$name.tar.gz" -o "$archive" &&
    echo "$sha  $archive" | sha256sum -c - &&
    tar -xzf "$archive" -C "$root/bin" --strip-components=1 "$name/wasm-bindgen"
}
if [ "$(wasm-bindgen --version 2>/dev/null || true)" != "wasm-bindgen $version" ]; then
  mkdir -p "$root/bin"
  if [ "$(uname -sm)" != "Linux x86_64" ] || [ "$version" != 0.2.131 ] || ! linux_cli; then
    cargo install wasm-bindgen-cli --locked --version "=$version" --root "$root"
  fi
fi
RUSTFLAGS="${RUSTFLAGS:-} -C target-feature=+simd128" cargo build --manifest-path engine/Cargo.toml --locked --release --target wasm32-unknown-unknown
wasm-bindgen engine/target/wasm32-unknown-unknown/release/stone235.wasm --target web --omit-default-module-path --out-dir src/engine/generated
