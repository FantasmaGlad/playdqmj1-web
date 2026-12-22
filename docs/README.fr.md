<p align="center">
  <img src="cover.png" width="240" alt="Jaquette de Dragon Quest Monsters: Joker">
</p>

<h1 align="center">playdqmj1-web</h1>

<p align="center">
  <a href="../README.md">English</a> · <b>Français</b> · <a href="README.ja.md">日本語</a>
</p>

<p align="center">
  La page de jeu et le portail public de PlayDQMJ1.
</p>

<p align="center">
  <a href="https://play.dqmj1.wiki"><b>Jouer</b></a> ·
  <a href="https://play.dqmj1.wiki/leaderboards">Classements</a> ·
  <a href="https://play.dqmj1.wiki/replays">Rediffusions</a> ·
  <a href="https://play.dqmj1.wiki/status">État</a> ·
  <a href="https://security.dqmj1.wiki/fr/">Sécurité</a>
</p>

<p align="center">
  <a href="https://codeberg.org/FantasmaGlad/playdqmj1-web"><picture><source media="(prefers-color-scheme: dark)" srcset="icons/codeberg-white.svg"><img src="icons/codeberg.svg" width="16" height="16" valign="middle" alt="Codeberg"></picture></a>&nbsp;Copie de secours :&nbsp;<a href="https://codeberg.org/FantasmaGlad/playdqmj1-web">codeberg.org/FantasmaGlad/playdqmj1-web</a>
</p>

<p align="center">
  <a href="https://github.com/FantasmaGlad/playdqmj1-web/actions/workflows/ci.yml"><img src="https://github.com/FantasmaGlad/playdqmj1-web/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue" alt="Licence : MIT"></a>
</p>

## Installer

Chaque [version](https://github.com/FantasmaGlad/playdqmj1-web/releases) contient le site en une archive. Ses notes donnent les commandes qui contrôlent la signature, la somme et la provenance avec la [clé des versions](https://security.dqmj1.wiki/fr/). Sur un hôte préparé par [playdqmj1-server](https://github.com/FantasmaGlad/playdqmj1-server), lancez `playdqmj1-install web`.

Depuis les sources, avec pnpm, Rust, la version de Node.js et le commit de [playdqmj1-client](https://github.com/FantasmaGlad/playdqmj1-client) fixés par `package.json` :

```sh
scripts/build-wasm.sh ../playdqmj1-client /tmp/engine
pnpm install --frozen-lockfile
PLAYDQMJ1_WASM_DIR=/tmp/engine pnpm run package
```

Une fois le site installé, `node scripts/announce.mjs` annonce ses adresses par IndexNow.

Aucune donnée du jeu n'est incluse : chaque joueur ouvre sa propre ROM, qui reste sur son appareil.

## Sécurité

Signaler une faille en privé : [page de signalement](https://security.dqmj1.wiki/fr/).

## Contribuer

Lisez d'abord le [guide de contribution](CONTRIBUTING.md) et le [code de conduite](CODE_OF_CONDUCT.md), en anglais.

## Autres dépôts

| Dépôt | Contenu |
| :--- | :--- |
| [playdqmj1-client](https://github.com/FantasmaGlad/playdqmj1-client) | Le client, pour ordinateur et navigateur |
| [playdqmj1-server](https://github.com/FantasmaGlad/playdqmj1-server) | Serveur PvP et API publique |
| [playdqmj1-core](https://github.com/FantasmaGlad/playdqmj1-core) | Formats, combats et protocole |
| [playdqmj1-reverse](https://github.com/FantasmaGlad/playdqmj1-reverse) | Outils pour la ROM et vérification |
| [playdqmj1-decomp](https://github.com/FantasmaGlad/playdqmj1-decomp) | [reverse.dqmj1.wiki](https://reverse.dqmj1.wiki) |
| [playdqmj1-security](https://github.com/FantasmaGlad/playdqmj1-security) | Signalement des failles et clés des versions |
| [playdqmj1-wiki](https://github.com/FantasmaGlad/playdqmj1-wiki) | [dqmj1.wiki](https://dqmj1.wiki) |

## Licence

MIT : [LICENSE](../LICENSE). Elle ne couvre ni la jaquette, ni le jeu Dragon Quest Monsters: Joker : tous les droits sur les deux appartiennent à ARMOR PROJECT, BIRD STUDIO, SQUARE ENIX et, pour la musique, SUGIYAMA KOBO. PlayDQMJ1 est un projet de fans non officiel, sans lien avec SQUARE ENIX.
