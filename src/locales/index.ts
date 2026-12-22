import { EN } from "./en.ts";
import { FR } from "./fr.ts";
import { JA } from "./ja.ts";
import type { Locale } from "./text.ts";

export const DEFAULT_LOCALE = EN;
export const LOCALES: readonly Locale[] = [DEFAULT_LOCALE, FR, JA];
