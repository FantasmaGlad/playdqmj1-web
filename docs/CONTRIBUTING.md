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

CI has no ROM. `pnpm run test:live <origin>` plays a served site with the European ROM that `PLAYDQMJ1_ROM_EUR` names, in four cases:

| Case | Picture |
|---|---|
| `chromium-webgpu` | WebGPU |
| `chromium-fallback` | WebGL 2, after the WebGPU device is lost at each image |
| `chromium-webgl2` | WebGL 2, without a WebGPU adapter |
| `firefox-webgl2` | WebGL 2, with WebGPU disabled |

Each case opens the page, reads the ROM, checks that the picture and the sound advance, cuts the GPU until the page says so, then waits for the picture without a reload. The output names the case, the step and the measure or the cause of the failure. A missing ROM or browser is a failure.
