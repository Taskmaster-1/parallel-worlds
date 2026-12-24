#!/bin/sh
# Checks, tests and builds the city engine. Needs Blood 0.0.22, Clang 16+ and wasm-ld.
set -eu
cd "$(dirname "$0")/../engine"
blood check
blood test
blood build world.root --target wasm32-unknown-unknown --emit cdylib -o ../public/world.wasm
