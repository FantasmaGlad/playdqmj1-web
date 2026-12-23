import { LOCALES } from "./locales/index.ts";
import { ORIGIN } from "./pages/layout.ts";

export const CARDS = Object.fromEntries(LOCALES.map(({ lang, share }) => [lang, { ...share, address: new URL(ORIGIN).host }]));
