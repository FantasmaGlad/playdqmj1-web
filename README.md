# playdqmj1-web

Static browser shell for [play.dqmj1.wiki](https://play.dqmj1.wiki). The game page runs the WebAssembly client, which draws the screens, the F3 overlay and the settings menu itself. Public pages open in separate tabs and run without a ROM or WebAssembly.

## Game page

| Part | Behaviour |
| :--- | :--- |
| Surface | One canvas per window, sized in device pixels from `ResizeObserver`. The engine places the two DS screens as viewports. |
| ROM | A module worker reads the selected file, hashes it with SHA-256 and caches it in the origin private file system in 8 MiB slices. The engine reads the ROM by range from a JavaScript buffer and indexes it incrementally. |
| Audio | The synthesizer runs inside an `AudioWorklet` built from the `playdqmj1-worklet` module. The main thread forwards commands and reads reports four times per second. |
| Dual Window | The DS bottom screen opens in a popup window on the same device. Closing the popup returns to the adaptive layout. |
| Contract | Settings, snapshots and events cross the WebAssembly boundary as JSON validated against `contract-v0.schema.json` from the client. |

The page exposes a frozen `window.playdqmj1` with `api_version` 0, `version`, `isolated`, `loadRom(file)`, `keyDown(code)`, `keyUp(code)`, `settings()`, `setSetting(id, value)` and `snapshot()`. Setting and event identifiers are stable snake case strings.

## Public pages

Serve `dist/` with directory indexes and the isolation headers in `public/_headers`. Route `/api/v1/` to the HTTP server on the same origin.

| Path | Data |
| :--- | :--- |
| `/leaderboards` | Top 500 players per league in pages of 50. Refresh restarts the ranking from the first page. |
| `/replays` | Replay catalog availability. Downloads require a matching resource in the catalog. |
| `/status` | Service status and ranked totals. Refresh runs every 30 seconds while visible. |

The portal reads at most 32 KiB of decoded JSON per request and validates the response before display. Rate limits pause requests according to `Retry-After`. Outdated snapshots retain their original UTC timestamp.

## Build

`package.json` pins the client commit in `config.client_revision`. Build the engine modules from a checkout of that commit, then the site:

```sh
scripts/build-wasm.sh ../playdqmj1-client /tmp/engine
export PLAYDQMJ1_WASM_DIR=/tmp/engine
pnpm install --frozen-lockfile
pnpm run typecheck && pnpm run lint && pnpm test && pnpm run build
```

`scripts/build-wasm.sh` downloads wasm-bindgen 0.2.130 and binaryen 131 with checked SHA-256 digests. The build refuses modules from another client commit. esbuild writes content-hashed files to `dist/assets/`, served with `Cache-Control: public, max-age=31536000, immutable`. HTML pages and `version.json` are not hashed and must be revalidated. The 100 KiB Brotli budget covers every file except `.wasm` modules.

## Layout

| Directory | Role |
| :--- | :--- |
| `src/shell` | Game page: surface, ROM worker, audio worklet, Dual Window, keyboard and `window.playdqmj1` |
| `src/styles` | Page styles bundled to `dist/assets/` |
| `src/types` | Declarations for the engine modules and bundled assets |
| `src/portal` | Public leaderboard, replay, and status views |
| `public` | HTML pages, manifest and security headers |
| `scripts` | Engine module build, site build and lint |

## Related

| Repository | Role |
| :--- | :--- |
| [playdqmj1-core](https://github.com/FantasmaGlad/playdqmj1-core) | Core formats, save handling, deterministic battle simulation, and binary protocol |
| [playdqmj1-reverse](https://github.com/FantasmaGlad/playdqmj1-reverse) | ROM extraction, inspection, and differential verification tools |
| [playdqmj1-client](https://github.com/FantasmaGlad/playdqmj1-client) | Native and WebAssembly renderer, DS audio synthesizer, and F3 diagnostics |
| [playdqmj1-server](https://github.com/FantasmaGlad/playdqmj1-server) | WebSocket PvP server, ranked results, and public HTTP API |
| [playdqmj1-web](https://github.com/FantasmaGlad/playdqmj1-web) | Game page and public portal for play.dqmj1.wiki |

## License

MIT: [LICENSE](LICENSE).
