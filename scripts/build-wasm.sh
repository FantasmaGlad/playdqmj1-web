#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 2 ]; then
  echo "usage: scripts/build-wasm.sh <playdqmj1-client checkout> <output directory>" >&2
  exit 2
fi

scripts=$(dirname "$(realpath "${BASH_SOURCE[0]}")")
client=$(realpath "$1")
out=$(realpath -m "$2")
target="$client/target"

changes=$(git -C "$client" status --porcelain --untracked-files=all)
if [ -n "$changes" ]; then
  echo "$client has uncommitted changes, the modules would not match its revision" >&2
  exit 1
fi

tools=$(mktemp -d)
staged="$tools/modules"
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

cargo_home=${CARGO_HOME:-$HOME/.cargo}
sysroot=$(cd "$client" && rustc --print sysroot)

build_modules() {
  local commit flags
  commit=$(rustc -vV | sed -n 's/^commit-hash: //p')
  flags=(
    "--remap-path-prefix=$cargo_home=/cargo"
    "--remap-path-prefix=$sysroot=/rust"
    "--remap-path-prefix=$sysroot/lib/rustlib/src/rust=/rustc/$commit"
    "--remap-path-prefix=$client=/client"
  )
  RUSTC_WRAPPER='' RUSTC_WORKSPACE_WRAPPER='' CARGO_ENCODED_RUSTFLAGS=$(IFS=$'\x1f'; echo "${flags[*]}") cargo build \
    -p playdqmj1-wasm -p playdqmj1-worklet --target wasm32-unknown-unknown --release --locked \
    --target-dir "$target"
}

(cd "$client" && build_modules)

mkdir "$staged"
for module in playdqmj1_wasm playdqmj1_worklet; do
  "$tools/$bindgen/wasm-bindgen" --target web --out-dir "$staged" \
    "$target/wasm32-unknown-unknown/release/$module.wasm"
  "$tools/$binaryen/bin/wasm-opt" -Oz --strip-debug --enable-bulk-memory \
    --enable-nontrapping-float-to-int --enable-sign-ext --enable-mutable-globals \
    --enable-reference-types --enable-multivalue "$staged/${module}_bg.wasm" -o "$staged/${module}_bg.wasm"
done
cp "$client/schema/contract-v1.schema.json" "$staged/"
"$scripts/check-local-paths.sh" "$cargo_home:$sysroot:$client:$tools" "$staged"/*.*
node "$scripts/engine-licenses.mjs" "$client" "$staged/licenses"

mkdir -p "$out"
rm -rf "$out/client-revision" "$out/licenses"
cp -R "$staged/." "$out/"
git -C "$client" rev-parse HEAD > "$out/client-revision"
