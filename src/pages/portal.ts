import type { Locale } from "../locales/text.ts";
import { type Assets, assetUrl, dataBlock, escape, pathOf, portalViews, renderFooter, renderHead } from "./layout.ts";

export type PortalPage = "leaderboards" | "replays" | "status";

const FIRST_REQUESTS: Readonly<Record<PortalPage, readonly string[]>> = {
  leaderboards: ["/api/v1/leaderboards?league=vanilla"],
  replays: ["/api/v1/replays"],
  status: ["/api/v1/status", "/api/v1/stats"],
};

function tabs(locale: Locale, page: PortalPage): string {
  const views = [
    ["/", locale.game] as const,
    ...portalViews(locale),
  ];
  const links = views.map(([path, name]) => {
    const current = path === `/${page}` ? ' aria-current="page"' : "";
    return `<a href="${pathOf(locale, path)}"${current}>${escape(name)}</a>`;
  });
  return `<nav class="tabs" aria-label="${escape(locale.views)}">\n${links.join("\n")}\n</nav>`;
}

function leagueButtons({ league, portal }: Locale): string {
  const { vanilla, untested } = portal.leagues;
  return `<div class="leagues" role="group" aria-label="${escape(league)}">
<button class="league" data-league="vanilla" aria-pressed="true">${escape(vanilla)}</button>
<button class="league" data-league="untested" aria-pressed="false">${escape(untested)}</button>
</div>
`;
}

function pager({ results, previous, next }: Locale): string {
  return `<nav id="pager" aria-label="${escape(results)}" hidden>
<button id="previous">${escape(previous)}</button>
<span id="position"></span>
<button id="next">${escape(next)}</button>
</nav>
`;
}

export function renderPortal(locale: Locale, page: PortalPage, assets: Assets): string {
  const path = `/${page}`;
  const { title, description, heading, lead } = locale[page];
  const links = [
    `<link rel="stylesheet" href="${assetUrl(assets, "/assets/portal.css")}">`,
    ...FIRST_REQUESTS[page].map((url) => `<link rel="preload" href="${url}" as="fetch" crossorigin>`),
  ];
  return `${renderHead({ locale, path, title, description, links })}
<body data-page="${page}">
<a class="skip-link" href="#results">${escape(locale.skip)}</a>
<header class="topbar">
${tabs(locale, page)}
</header>
<main>
<div class="heading">
<h1>${escape(heading)}</h1>
<button id="refresh">${escape(locale.refresh)}</button>
</div>
<p>${escape(lead)}</p>
${page === "leaderboards" ? leagueButtons(locale) : ""}<noscript>${escape(locale.script_needed)}</noscript>
<p id="message" role="status"></p>
<section id="results" tabindex="-1" aria-label="${escape(heading)}"></section>
${page === "status" ? "" : pager(locale)}</main>
${renderFooter(locale, path)}
${dataBlock('type="application/json" id="text"', locale.portal)}
<script type="module" src="${assetUrl(assets, "/assets/portal.js")}"></script>
</body>
</html>
`;
}
