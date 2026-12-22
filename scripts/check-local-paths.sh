#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -eq 0 ]; then
  echo "usage: scripts/check-local-paths.sh <file>..." >&2
  exit 2
fi

text=$(mktemp)
trap 'rm -f "$text"' EXIT

for file in "$@"; do
  strings -a "$file" > "$text"
  if grep -E '/(home|root|Users)/|C:[\\]' "$text" >&2; then
    echo "$file contains a path of the build host" >&2
    exit 1
  fi
done
