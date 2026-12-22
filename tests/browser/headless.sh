#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -eq 0 ]; then
  echo "usage: tests/browser/headless.sh <command>..." >&2
  exit 2
fi

runtime=$(mktemp -d)
weston=
finish() {
  pulseaudio --kill 2> /dev/null || true
  if [ -n "$weston" ]; then
    kill "$weston" 2> /dev/null || true
  fi
  rm -rf "$runtime"
}
trap finish EXIT

export XDG_RUNTIME_DIR="$runtime" WAYLAND_DISPLAY=wayland-tests
weston --backend=headless --socket="$WAYLAND_DISPLAY" --idle-time=0 > "$runtime/weston.log" 2>&1 &
weston=$!
for ((attempt = 0; attempt < 100; attempt++)); do
  if [ -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY" ]; then
    break
  fi
  sleep 0.1
done
if [ ! -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY" ]; then
  cat "$runtime/weston.log" >&2
  exit 1
fi
pulseaudio --daemonize --exit-idle-time=-1 -n \
  --load=module-native-protocol-unix --load=module-null-sink

"$@"
