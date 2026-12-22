import { LOCALES } from "../locales/index.ts";
import { type Assets, assetUrl, escape, pathOf, renderHiddenHead } from "./layout.ts";

export function renderSecondScreen(assets: Assets): string {
  const style = `<link rel="stylesheet" href="${assetUrl(assets, "/assets/shell.css")}">`;
  return `${renderHiddenHead("PlayDQMJ1", [style])}
<body>
<canvas id="bottom-screen" class="bottom-screen"></canvas>
</body>
</html>
`;
}

export function renderMissing(assets: Assets): string {
  const style = `<link rel="stylesheet" href="${assetUrl(assets, "/assets/portal.css")}">`;
  const languages = LOCALES.map(
    (locale) =>
      `<p lang="${locale.lang}">${escape(locale.missing)} <a href="${pathOf(locale, "/")}">${escape(locale.game)}</a></p>`,
  );
  return `${renderHiddenHead("404 | PlayDQMJ1", [style])}
<body>
<main>
<h1>404</h1>
${languages.join("\n")}
</main>
</body>
</html>
`;
}
