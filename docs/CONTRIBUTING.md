# Contributing

The rules are those of PlayDQMJ1: [FantasmaGlad/playdqmj1-client, CONTRIBUTING.md](https://github.com/FantasmaGlad/playdqmj1-client/blob/main/docs/CONTRIBUTING.md). Contributions are accepted under the [MIT license](../LICENSE). Vulnerabilities: [SECURITY.md](SECURITY.md).

## Build

It needs pnpm, Rust, and the Node.js version and the [playdqmj1-client](https://github.com/FantasmaGlad/playdqmj1-client) commit that `package.json` pins:

```bash
scripts/build-wasm.sh ../playdqmj1-client /tmp/engine
pnpm install --frozen-lockfile
PLAYDQMJ1_WASM_DIR=/tmp/engine pnpm run package
```

On a host set up by [playdqmj1-server](https://github.com/FantasmaGlad/playdqmj1-server), `playdqmj1-install web` installs a release. `node scripts/announce.mjs` then announces its addresses through IndexNow.

## Checks

```bash
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm run lint
pnpm test
```

`pnpm test` skips the tests of the engine unless `PLAYDQMJ1_WASM_DIR` is set. CI also runs `pnpm run test:browser` in Chromium and Firefox.

`pnpm run share` draws the images of `public/share/`, which a link to a page shows, from the texts of `src/locales/`. The files of `scripts/share/` are the same in each repository that has a site. Its font, under its own [license](../scripts/share/OFL.txt), holds the letters in use: `subset.py` adds one.

With a European ROM of your own, this command plays a served site in both browsers, with WebGPU and WebGL 2. The losses of the graphics device are simulated: say what you saw on a real one.

```bash
PLAYDQMJ1_ROM_EUR=/roms/game.nds pnpm run test:live \
  http://localhost:8080
```
