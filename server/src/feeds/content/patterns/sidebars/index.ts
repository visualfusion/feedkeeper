import ar from "./ar.js";
import de from "./de.js";
import en from "./en.js";
import ja from "./ja.js";

/** One file per language, searched all at once. To add a language, add a file next to these and list it here. */
export const SIDEBAR_HEADINGS: readonly RegExp[] = [ar, de, en, ja].flat();
export { SIDEBAR_SELECTORS } from "./selectors.js";
