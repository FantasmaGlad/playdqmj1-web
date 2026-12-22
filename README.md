<p align="center">
  <img src="docs/cover.png" width="240" alt="Cover art of Dragon Quest Monsters: Joker">
</p>

<h1 align="center">playdqmj1-web</h1>

<p align="center">
  <b>English</b> · <a href="docs/README.fr.md">Français</a> · <a href="docs/README.ja.md">日本語</a>
</p>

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
  <a href="https://codeberg.org/FantasmaGlad/playdqmj1-web"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/icons/codeberg-white.svg"><img src="docs/icons/codeberg.svg" width="16" height="16" valign="middle" alt="Codeberg"></picture></a>&nbsp;Backup copy:&nbsp;<a href="https://codeberg.org/FantasmaGlad/playdqmj1-web">codeberg.org/FantasmaGlad/playdqmj1-web</a>
</p>

<p align="center">
  <a href="https://github.com/FantasmaGlad/playdqmj1-web/actions/workflows/ci.yml"><img src="https://github.com/FantasmaGlad/playdqmj1-web/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue" alt="License: MIT"></a>
</p>

## Install

Each [release](https://github.com/FantasmaGlad/playdqmj1-web/releases) holds the site in one archive. Its notes give the commands that check the signature, the checksum and the provenance with the [release key](https://security.dqmj1.wiki). On a host set up by [playdqmj1-server](https://github.com/FantasmaGlad/playdqmj1-server), run `playdqmj1-install web`.

From source, with pnpm, Rust, the Node.js version and the [playdqmj1-client](https://github.com/FantasmaGlad/playdqmj1-client) commit that `package.json` pins:

```sh
scripts/build-wasm.sh ../playdqmj1-client /tmp/engine
pnpm install --frozen-lockfile
PLAYDQMJ1_WASM_DIR=/tmp/engine pnpm run package
```

Once the site is installed, `node scripts/announce.mjs` announces its addresses through IndexNow.

No game data is included: players open their own ROM, which stays on their device.

## Security

Report a vulnerability privately: [security policy](docs/SECURITY.md).

## Contributing

Read the [contributing guide](docs/CONTRIBUTING.md) and the [code of conduct](docs/CODE_OF_CONDUCT.md) first.

## Related

| Repository | Content |
| :--- | :--- |
| [playdqmj1-client](https://github.com/FantasmaGlad/playdqmj1-client) | The client, for desktop and browser |
| [playdqmj1-server](https://github.com/FantasmaGlad/playdqmj1-server) | PvP server and public API |
| [playdqmj1-core](https://github.com/FantasmaGlad/playdqmj1-core) | Formats, battles and protocol |
| [playdqmj1-reverse](https://github.com/FantasmaGlad/playdqmj1-reverse) | ROM tools and verification |
| [playdqmj1-decomp](https://github.com/FantasmaGlad/playdqmj1-decomp) | [reverse.dqmj1.wiki](https://reverse.dqmj1.wiki) |
| [playdqmj1-security](https://github.com/FantasmaGlad/playdqmj1-security) | Vulnerability reports and release keys |
| [playdqmj1-wiki](https://github.com/FantasmaGlad/playdqmj1-wiki) | [dqmj1.wiki](https://dqmj1.wiki) |

## License

MIT: [LICENSE](LICENSE). It covers neither the cover art nor the game Dragon Quest Monsters: Joker: all rights to both belong to ARMOR PROJECT, BIRD STUDIO, SQUARE ENIX and, for the music, SUGIYAMA KOBO. PlayDQMJ1 is an unofficial fan project, not affiliated with SQUARE ENIX.
