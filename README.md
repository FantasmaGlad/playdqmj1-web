# playdqmj1-web

Static web shell and public portal for [play.dqmj1.wiki](https://play.dqmj1.wiki). It hosts the browser runtime shell for PlayDQMJ1 alongside public leaderboards, replays, and server status pages.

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
| [playdqmj1-server](https://github.com/FantasmaGlad/playdqmj1-server) | Multiplayer server, public API, and DS WFC gateway |
| [playdqmj1-web](https://github.com/FantasmaGlad/playdqmj1-web) | Static web shell and public portal for play.dqmj1.wiki |

## License

MIT: [LICENSE](LICENSE).
