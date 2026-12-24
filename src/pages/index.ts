import { LOCALES } from "../locales/index.ts";
import type { Locale } from "../locales/text.ts";
import { renderGame } from "./game.ts";
import { renderMissing, renderSecondScreen } from "./hidden.ts";
import { type Assets, EMPTY_VIEWS, pathOf, urlOf } from "./layout.ts";
import { type PortalPage, renderPortal } from "./portal.ts";

export interface RenderedPage {
  readonly file: string;
  readonly html: string;
}

type Renderer = (locale: Locale, assets: Assets) => string;

const portal = (page: PortalPage): [string, Renderer] => [`/${page}`, (locale, assets) => renderPortal(locale, page, assets)];
const ROUTES: readonly [path: string, render: Renderer][] = [
  ["/", renderGame],
  portal("leaderboards"),
  portal("replays"),
  portal("status"),
];

export const MISSING_PAGE = "404.html";
export const ADDRESSES: readonly string[] = ROUTES.filter(([path]) => !EMPTY_VIEWS.has(path)).flatMap(([path]) =>
  LOCALES.map((locale) => urlOf(locale, path)),
);

const fileOf = (path: string): string => `${path.replace(/^\/|\/$/g, "")}/index.html`.replace(/^\//, "");

export function renderPages(assets: Assets): RenderedPage[] {
  const pages = ROUTES.flatMap(([path, render]) =>
    LOCALES.map((locale) => ({ file: fileOf(pathOf(locale, path)), html: render(locale, assets) })),
  );
  return [
    ...pages,
    { file: "secondary.html", html: renderSecondScreen(assets) },
    { file: MISSING_PAGE, html: renderMissing(assets) },
  ];
}
