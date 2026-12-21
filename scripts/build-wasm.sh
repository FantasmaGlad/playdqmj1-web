#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 2 ]; then
  echo "usage: scripts/build-wasm.sh <playdqmj1-client checkout> <output directory>" >&2
  exit 2
fi

client=$(realpath "$1")
out=$(realpath -m "$2")
tools=$(mktemp -d)
trap 'rm -rf "$tools"' EXIT

fetch() {
  local url=$1 digest=$2 file=$3
  curl --fail --silent --show-error --location --proto '=https' --retry 3 "$url" -o "$file"
  printf '%s  %s\n' "$digest" "$file" | sha256sum --check --quiet -
}

bindgen="wasm-bindgen-0.2.130-x86_64-unknown-linux-musl"
fetch "https://github.com/wasm-bindgen/wasm-bindgen/releases/download/0.2.130/$bindgen.tar.gz" \
  9687f3bb551b9f66f37ed32a40d7913a00f7962db653054e56857bc306c3227f "$tools/bindgen.tgz"
tar -xzf "$tools/bindgen.tgz" -C "$tools" "$bindgen/wasm-bindgen"
binaryen="binaryen-version_131"
fetch "https://github.com/WebAssembly/binaryen/releases/download/version_131/$binaryen-x86_64-linux.tar.gz" \
  b5bf1f0eaf17c63ee588ff7a5954dc8f6ce2c26989051c66f24dfe9ece3e46db "$tools/binaryen.tgz"
tar -xzf "$tools/binaryen.tgz" -C "$tools" "$binaryen/bin/wasm-opt"

(cd "$client" && env -u RUSTC_WRAPPER cargo build \
  -p playdqmj1-wasm -p playdqmj1-worklet --target wasm32-unknown-unknown --release --locked)

mkdir -p "$out"
for module in playdqmj1_wasm playdqmj1_worklet; do
  "$tools/$bindgen/wasm-bindgen" --target web --out-dir "$out" \
    "$client/target/wasm32-unknown-unknown/release/$module.wasm"
  "$tools/$binaryen/bin/wasm-opt" -Oz --strip-debug --enable-bulk-memory \
    --enable-nontrapping-float-to-int --enable-sign-ext --enable-mutable-globals \
    --enable-reference-types --enable-multivalue "$out/${module}_bg.wasm" -o "$out/${module}_bg.wasm"
done
cp "$client/schema/contract-v0.schema.json" "$out/"
git -C "$client" rev-parse HEAD > "$out/client-revision"
