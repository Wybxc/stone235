#!/bin/sh
set -eu
cd "$(dirname "$0")"
rustc --edition=2021 -O -C target-cpu=native --crate-type cdylib selfplay.rs -o selfplay.so
