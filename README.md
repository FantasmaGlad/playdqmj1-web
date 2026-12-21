# playdqmj1-web

Static browser shell for [play.dqmj1.wiki](https://play.dqmj1.wiki). The viewport loads the WebAssembly client from `/wasm/`. Public pages open in separate tabs and run without a ROM or WebAssembly.

## Public pages

Serve `dist/` with directory indexes and the isolation headers in `public/_headers`. Route `/api/v1/` to the HTTP server on the same origin.

| Path | Data |
| :--- | :--- |
| `/leaderboards` | Top 500 players per league in pages of 50. Refresh restarts the ranking from the first page. |
| `/replays` | Replay catalog availability. Downloads require a matching resource in the catalog. |
| `/status` | Service status and ranked totals. Refresh runs every 30 seconds while visible. |

The portal reads at most 32 KiB of decoded JSON per request and validates the response before display. Rate limits pause requests according to `Retry-After`. Outdated snapshots retain their original UTC timestamp.

Run `pnpm install --frozen-lockfile`, `pnpm run typecheck`, `pnpm run lint`, `pnpm test` and `pnpm run build`. The 100 KiB static budget excludes `dist/wasm/`.

## Layout

| Directory | Role |
| :--- | :--- |
| `src/shell` | Browser runtime shell, audio bridge, and local cache |
| `src/portal` | Public leaderboard, replay, and status views |
| `public` | Static entry assets and security headers |

## Related

| Repository | Role |
| :--- | :--- |
| [playdqmj1-core](https://github.com/FantasmaGlad/playdqmj1-core) | Core formats, deterministic logic, and protocol |
| [playdqmj1-reverse](https://github.com/FantasmaGlad/playdqmj1-reverse) | ROM extraction, inspection, and verification tools |
| [playdqmj1-client](https://github.com/FantasmaGlad/playdqmj1-client) | Native and WebAssembly 3D and audio client |
| [playdqmj1-server](https://github.com/FantasmaGlad/playdqmj1-server) | Authoritative WebSocket battles, ranked results, and public HTTP API |
| [playdqmj1-web](https://github.com/FantasmaGlad/playdqmj1-web) | Static web shell and public portal for play.dqmj1.wiki |

## License

MIT: [LICENSE](LICENSE).
