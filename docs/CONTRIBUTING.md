# Contributing

The rules are those of PlayDQMJ1: [FantasmaGlad/playdqmj1-client, CONTRIBUTING.md](https://github.com/FantasmaGlad/playdqmj1-client/blob/main/docs/CONTRIBUTING.md). Contributions are accepted under the [MIT license](../LICENSE). Vulnerabilities: [SECURITY.md](SECURITY.md).

The checks a pull request must pass here:

```bash
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm run lint
pnpm test
```

`pnpm test` skips the tests of the engine unless `PLAYDQMJ1_WASM_DIR` names the directory that `scripts/build-wasm.sh` wrote. CI also builds the site twice and compares the results, then runs `pnpm run test:browser` in Chromium and Firefox.
