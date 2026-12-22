import { DEFAULT_LOCALE } from "../../build/js/locales/index.js";
import { fill } from "../../build/js/locales/message.js";

export const { shell, portal } = DEFAULT_LOCALE;
export const said = (message, cause = "") => fill(shell[message], { cause }).trim();
