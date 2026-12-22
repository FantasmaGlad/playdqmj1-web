#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -lt 2 ] || [ "$#" -gt 3 ]; then
  echo "usage: build-twice.sh <playdqmj1-client checkout> <output directory> [<engine modules already built>]" >&2
  exit 2
fi

client=$(realpath "$1")
out=$(realpath -m "$2")
modules=${3:-}
repository=$(git -C "$(dirname "$(realpath "$0")")" rev-parse --show-toplevel)
mkdir -p "${RUNNER_TEMP:-/tmp}"
work=$(mktemp -d -p "${RUNNER_TEMP:-/tmp}" package.XXXXXX)
trap 'rm -rf "$work"' EXIT

build() {
  local place=$1 engine=$2
  mkdir -p "$place"
  if [ -z "$engine" ]; then
    engine="$place/engine"
    git clone --quiet "$client" "$place/client"
    "$repository/scripts/build-wasm.sh" "$place/client" "$engine"
  fi
  git clone --quiet "$repository" "$place/site"
  pnpm --dir "$place/site" install --frozen-lockfile
  PLAYDQMJ1_WASM_DIR=$engine pnpm --dir "$place/site" run package
}

build "$work/first" "$modules"
build "$work/another/directory/second" ""

mkdir -p "$out"
for file in "$work"/first/site/build/playdqmj1-web-*; do
  cmp "$file" "$work/another/directory/second/site/build/$(basename "$file")"
  cp "$file" "$out/"
done
(cd "$out" && sha256sum -- playdqmj1-web-*)
