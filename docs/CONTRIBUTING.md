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
| `chromium-fallback` | WebGL 2, after a WebGPU device that the test destroys at each image |
| `chromium-webgl2` | WebGL 2, without a WebGPU adapter |
| `firefox-webgl2` | WebGL 2, with WebGPU disabled |

Each case opens the page, reads the ROM, then checks the light and the sharpness of a moving picture, the music on each side, the keyboard and a setting that it changes. It loses the GPU twice: once for a moment, and the picture returns on the same canvas; once until the page tells the loss, and the picture, the music, the keyboard and the setting return without a reload. The output names the case, the step and the measure or the cause of the failure. A missing ROM or browser is a failure, and so is an exception in the page.

The losses are simulated. The test destroys the WebGPU device or loses the WebGL context, restores the context itself after the first loss, and refuses each adapter and each new context during the second. The Chromium cases draw on SwiftShader, a software GPU. Firefox draws on the graphics card of the computer, when it has one. No case covers WebGPU on a graphics card, a driver that fails or a GPU process that dies. A picture that is upside down or has wrong colors passes.
