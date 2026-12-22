<p align="center">
  <img src="docs/cover.png" width="240" alt="Cover art of Dragon Quest Monsters: Joker">
</p>

<h1 align="center">playdqmj1-web</h1>

<p align="center">
  The game page and the public portal of PlayDQMJ1.
</p>

<p align="center">
  <a href="https://play.dqmj1.wiki"><b>Play</b></a> ·
  <a href="https://play.dqmj1.wiki/leaderboards">Leaderboards</a> ·
  <a href="https://play.dqmj1.wiki/replays">Replays</a> ·
  <a href="https://play.dqmj1.wiki/status">Status</a> ·
  <a href="docs/SECURITY.md">Security</a>
</p>

<p align="center">
  <a href="https://github.com/FantasmaGlad/playdqmj1-web/actions/workflows/ci.yml"><img src="https://github.com/FantasmaGlad/playdqmj1-web/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue" alt="License: MIT"></a>
</p>

## Install

Build the site with Node, pnpm and Rust, from a checkout of [playdqmj1-client](https://github.com/FantasmaGlad/playdqmj1-client) at the commit that `package.json` names:

```sh
scripts/build-wasm.sh ../playdqmj1-client /tmp/engine
pnpm install --frozen-lockfile
PLAYDQMJ1_WASM_DIR=/tmp/engine pnpm run package
```

The archive holds the pages, their security headers and `SHA256SUMS`. [playdqmj1-server](https://github.com/FantasmaGlad/playdqmj1-server) serves the pages next to the PvP server.

No game data is included: players open their own ROM, which stays on their device.

## Security

Report a vulnerability privately: [security policy](docs/SECURITY.md).

## Related

| Repository | Content |
| :--- | :--- |
| [playdqmj1-client](https://github.com/FantasmaGlad/playdqmj1-client) | The game, for desktop and browser |
| [playdqmj1-server](https://github.com/FantasmaGlad/playdqmj1-server) | PvP server and public API |
| [playdqmj1-core](https://github.com/FantasmaGlad/playdqmj1-core) | Formats, battles and protocol |
| [playdqmj1-reverse](https://github.com/FantasmaGlad/playdqmj1-reverse) | ROM tools and verification |
| [playdqmj1-security](https://github.com/FantasmaGlad/playdqmj1-security) | Vulnerability reports and release keys |

## License

MIT: [LICENSE](LICENSE). The cover art belongs to Square Enix and is not covered by this license.
