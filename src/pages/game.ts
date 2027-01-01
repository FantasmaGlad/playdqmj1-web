import { DEFAULT_LOCALE, LOCALES } from "../locales/index.ts";
import type { Locale } from "../locales/text.ts";
import {
  type Assets,
  assetUrl,
  dataBlock,
  escape,
  ORIGIN,
  pathOf,
  portalViews,
  renderFooter,
  renderHead,
  REPOSITORY,
} from "./layout.ts";

const PATH = "/";

function facts(): string {
  const home = `${ORIGIN}/`;
  return dataBlock('type="application/ld+json"', {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        name: "PlayDQMJ1",
        alternateName: new URL(ORIGIN).host,
        url: home,
        inLanguage: LOCALES.map(({ lang }) => lang),
      },
      {
        "@type": "WebApplication",
        name: "PlayDQMJ1",
        url: home,
        description: DEFAULT_LOCALE.play.description,
        applicationCategory: "GameApplication",
        browserRequirements: "WebAssembly, and WebGPU or WebGL 2",
        isAccessibleForFree: true,
        author: { "@type": "Person", name: "FantasmaGlad", url: "https://github.com/FantasmaGlad" },
        sameAs: REPOSITORY,
        about: {
          "@type": "VideoGame",
          name: "Dragon Quest Monsters Joker",
          alternateName: "ドラゴンクエストモンスターズ ジョーカー",
          gamePlatform: "Nintendo DS",
          publisher: { "@type": "Organization", name: "SQUARE ENIX" },
        },
      },
    ],
  });
}

function portalLinks(locale: Locale): string {
  const label = `<span class="sr-only"> ${escape(locale.new_tab)}</span>`;
  const links = portalViews(locale).map(
    ([path, name]) => `<a href="${pathOf(locale, path)}" target="_blank" rel="noopener">${escape(name)}${label}</a>`,
  );
  return `<nav aria-label="${escape(locale.views)}">\n${links.join("\n")}\n</nav>`;
}

function preload(url: string): string {
  return `<link rel="preload" href="${url}" as="fetch" type="application/wasm" crossorigin>`;
}

export function renderGame(locale: Locale, assets: Assets): string {
  const { title, description, heading, lead, progress, screen, engine_needed, reload, retry, open } = locale.play;
  const script = assetUrl(assets, "/assets/shell.js");
  const links = [
    '<link rel="manifest" href="/manifest.webmanifest">',
    `<link rel="stylesheet" href="${assetUrl(assets, "/assets/shell.css")}">`,
    `<link rel="modulepreload" href="${script}">`,
    preload(assetUrl(assets, "wasm")),
    preload(assetUrl(assets, "worklet")),
    ...(locale === DEFAULT_LOCALE ? [facts()] : []),
  ];
  return `${renderHead({ locale, path: PATH, title, description, links })}
<body>
<main>
<canvas id="screen" aria-label="${escape(screen)}"></canvas>
<section id="panel" class="panel" aria-labelledby="title">
<h1 id="title">${escape(heading)}</h1>
<ul class="progress">
${progress.map((line) => `<li>${escape(line)}</li>`).join("\n")}
</ul>
<p id="status" role="status" aria-live="polite"></p>
<noscript>${escape(engine_needed)}</noscript>
<p id="error" class="error" role="alert" hidden></p>
<button id="reload" type="button" hidden>${escape(reload)}</button>
<button id="retry" type="button" hidden>${escape(retry)}</button>
<label class="file-btn" for="rom-input">${escape(open)}<input id="rom-input" type="file" accept=".nds" autocomplete="off"></label>
<p>${escape(lead)}</p>
${portalLinks(locale)}
${renderFooter(locale, PATH)}
</section>
</main>
<p id="notice" class="notice" role="status" aria-live="polite" hidden></p>
${dataBlock('type="application/json" id="text"', locale.shell)}
<script type="module" src="${script}"></script>
</body>
</html>
`;
}
