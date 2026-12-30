#!/bin/sh
set -eu

# Pages images do not always include rustup.
export PATH="$HOME/.cargo/bin:$PATH"
if ! command -v rustup >/dev/null 2>&1; then
  curl --proto '=https' --tlsv1.2 -fsSL --retry 3 https://sh.rustup.rs -o .build/rustup-init.sh
  sh .build/rustup-init.sh -y --no-modify-path --profile minimal --default-toolchain none
fi
rustup toolchain install 1.90.0 --profile minimal --target wasm32-unknown-unknown
