import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { drawCard } from "../scripts/share/card.ts";
import { readPng, samePixels } from "../scripts/share/png.ts";
import { LOCALES } from "../src/locales/index.ts";
import { renderPages } from "../src/pages/index.ts";
import { ORIGIN } from "../src/pages/layout.ts";
import { CARDS } from "../src/share.ts";

const ASSETS = new Proxy({}, { get: (_, name) => `/assets/${String(name)}` });
const PAGES = renderPages(ASSETS)
  .filter(({ file }) => file.endsWith("index.html"))
  .map(({ file, html }) => ({ file, html, locale: LOCALES.find(({ lang }) => file.startsWith(`${lang}/`)) ?? LOCALES[0] }));
const MOST_BYTES = 300 * 1024;
const image = (lang) => readFileSync(new URL(`../public/share/${lang}.png`, import.meta.url));

test("a shared link shows the image of its language, with its size and its text", () => {
  assert.equal(PAGES.length, 12);
  for (const { file, locale, html } of PAGES) {
    const { width, height } = readPng(image(locale.lang));
    const { title, lines } = locale.share;
    for (const [name, content] of [
      ["og:image", `${ORIGIN}/share/${locale.lang}.png`],
      ["og:image:type", "image/png"],
      ["og:image:width", String(width)],
      ["og:image:height", String(height)],
      ["og:image:alt", [title, ...lines].join(" | ")],
    ]) assert.equal(html.split(`<meta property="${name}" content="${content}">`).length, 2, `${file}: ${name}`);
    assert.equal(html.split('<meta name="twitter:card" content="summary_large_image">').length, 2);
  }
});

test("each image is the one that the script draws, and stays light", () => {
  for (const [lang, card] of Object.entries(CARDS)) {
    assert.ok(image(lang).length <= MOST_BYTES, `${lang}: ${image(lang).length} bytes`);
    assert.ok(samePixels(readPng(image(lang)), drawCard(card)), `${lang}: run "pnpm run share"`);
  }
});
