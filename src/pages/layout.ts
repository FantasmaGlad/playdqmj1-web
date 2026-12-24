import { DEFAULT_LOCALE, LOCALES } from "../locales/index.ts";
import type { Locale } from "../locales/text.ts";
import { FAVICON } from "./favicon.ts";

export const ORIGIN = "https://play.dqmj1.wiki";
export const REPOSITORY = "https://github.com/FantasmaGlad/playdqmj1-client";
const COPY = "https://codeberg.org/FantasmaGlad/playdqmj1-client";
const SECURITY = "https://security.dqmj1.wiki";
const PROJECT = "https://dqmj1.wiki";
const ROM_MAP = "https://reverse.dqmj1.wiki";
const MUSIC = "https://music.dqmj1.wiki";
const PACKAGES = "https://packages.dqmj1.wiki";
export const EMPTY_VIEWS: ReadonlySet<string> = new Set(["/leaderboards", "/replays"]);
const HIDDEN = '<meta name="robots" content="noindex">';
const ENTITIES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

export type Assets = Readonly<Record<string, string>>;

export interface Head {
  readonly locale: Locale;
  readonly path: string;
  readonly title: string;
  readonly description: string;
  readonly links: readonly string[];
}

export function escape(text: string): string {
  return text.replace(/[&<>"]/g, (char) => ENTITIES[char] ?? char);
}

export function dataBlock(attributes: string, value: unknown): string {
  return `<script ${attributes}>${JSON.stringify(value).replaceAll("<", "\\u003c")}</script>`;
}

export function assetUrl(assets: Assets, name: string): string {
  const url = assets[name];
  if (!url) throw new Error(`no asset is built for ${name}`);
  return url;
}

export const pathOf = (locale: Locale, path: string): string =>
  locale === DEFAULT_LOCALE ? path : `/${locale.lang}${path}`;

export const portalViews = (locale: Locale): readonly (readonly [path: string, name: string])[] => [
  ["/leaderboards", locale.leaderboards.heading],
  ["/replays", locale.replays.heading],
  ["/status", locale.state],
];

export const urlOf = (locale: Locale, path: string): string => `${ORIGIN}${pathOf(locale, path)}`;

function alternates(path: string): string[] {
  const links = LOCALES.map((locale) => [locale.lang, urlOf(locale, path)]);
  return [...links, ["x-default", urlOf(DEFAULT_LOCALE, path)]].map(
    ([language, href]) => `<link rel="alternate" hreflang="${language}" href="${href}">`,
  );
}

function sharing({ locale, path, title, description }: Head): string[] {
  const others = LOCALES.filter((other) => other !== locale);
  const properties: [string, string][] = [
    ["og:type", "website"],
    ["og:site_name", "PlayDQMJ1"],
    ["og:title", title],
    ["og:description", description],
    ["og:url", urlOf(locale, path)],
    ["og:locale", locale.territory],
    ...others.map((other): [string, string] => ["og:locale:alternate", other.territory]),
  ];
  return properties.map(([name, value]) => `<meta property="${name}" content="${escape(value)}">`);
}

function shareImage({ lang, share }: Locale): string[] {
  const properties: [string, string][] = [
    ["og:image", `${ORIGIN}/share/${lang}.png`],
    ["og:image:type", "image/png"],
    ["og:image:width", "1280"],
    ["og:image:height", "640"],
    ["og:image:alt", [share.title, ...share.lines].join(" | ")],
  ];
  return [...properties.map(([name, value]) => `<meta property="${name}" content="${escape(value)}">`), '<meta name="twitter:card" content="summary_large_image">'];
}

export function renderHead(head: Head): string {
  const { locale, path, title, description, links } = head;
  return [
    "<!doctype html>",
    `<html lang="${locale.lang}">`,
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escape(title)}</title>`,
    `<meta name="description" content="${escape(description)}">`,
    ...(EMPTY_VIEWS.has(path) ? [HIDDEN] : []),
    `<link rel="canonical" href="${urlOf(locale, path)}">`,
    ...alternates(path),
    ...sharing(head),
    ...shareImage(locale),
    ...FAVICON,
    ...links,
    "</head>",
  ].join("\n");
}

export function renderHiddenHead(title: string, links: readonly string[]): string {
  return [
    "<!doctype html>",
    `<html lang="${DEFAULT_LOCALE.lang}">`,
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    HIDDEN,
    `<title>${escape(title)}</title>`,
    ...FAVICON,
    ...links,
    "</head>",
  ].join("\n");
}

export function renderFooter(locale: Locale, path: string): string {
  const languages = LOCALES.map((other) =>
    other === locale
      ? `<b lang="${other.lang}" aria-current="true">${other.name}</b>`
      : `<a href="${pathOf(other, path)}" lang="${other.lang}" hreflang="${other.lang}">${other.name}</a>`,
  );
  const home = pathOf(locale, "/");
  const { project } = locale;
  const links = [
    [`${PROJECT}${home}project/`, project.about],
    [REPOSITORY, project.source],
    [COPY, project.copy],
    [`${ROM_MAP}${home}`, project.decompilation],
    [`${MUSIC}${home}`, project.music],
    [`${PACKAGES}${home}`, project.packages],
    [`${REPOSITORY}/blob/main/docs/CONTRIBUTING.md`, project.contribute],
    [`${SECURITY}${home}`, project.report],
    [`${REPOSITORY}/issues/new/choose`, project.problem],
  ].map(([href, label = ""]) => `<a href="${href}">${escape(label)}</a>`);
  return `<footer>
<nav aria-label="${escape(locale.languages)}">${languages.join(" · ")}</nav>
<p>${links.join(" · ")}</p>
<p>${escape(locale.rights)}</p>
</footer>`;
}
