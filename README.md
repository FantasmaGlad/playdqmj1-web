# playdqmj1-web

Static web shell and public leaderboard portal for [play.dqmj1.wiki](https://play.dqmj1.wiki).

## Layout

| Directory | Responsibility |
| :--- | :--- |
| `src/shell/` | WASM loader, `window.playdqmj1` bridge, WebGPU and WebGL2 detection, Adaptive, Classic DS 256x192, and split screen layout, AudioWorklet driver, OPFS ROM cache, F3 overlay |
| `src/portal/` | Strict JSON validators and DOM views for `/api/v1/leaderboards`, `/api/v1/replays`, and `/api/v1/status` |
| `public/` | Static HTML, CSS, AudioWorklet processor, web manifest, and strict COOP, COEP, CORP, and CSP `_headers` |

## Validation

```sh
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm run lint
pnpm test
pnpm run build
```

## License

MIT: [LICENSE](LICENSE).

## Related

| Repository | Role |
| :--- | :--- |
| [playdqmj1-core](https://github.com/FantasmaGlad/playdqmj1-core) | Deterministic core library, DS formats, simulation and binary protocol |
| [playdqmj1-reverse](https://github.com/FantasmaGlad/playdqmj1-reverse) | Extraction CLI, inspection tools and differential emulator harness |
| [playdqmj1-client](https://github.com/FantasmaGlad/playdqmj1-client) | Native and WebAssembly wgpu 3D client, DS audio synthesizer and CLI bridge |
| [playdqmj1-server](https://github.com/FantasmaGlad/playdqmj1-server) | Self-hosted Rust multiplayer server, public OpenAPI service and DS WFC gateway |
| [playdqmj1-web](https://github.com/FantasmaGlad/playdqmj1-web) | Static web shell and public leaderboard portal for play.dqmj1.wiki |
