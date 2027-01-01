import de from "./de.js";
import en from "./en.js";
import ja from "./ja.js";

const LANGUAGES = [de, en, ja];

export const AD_LABEL = new RegExp(`^(?:${LANGUAGES.flatMap(l => l.labels).join("|")})\\s*[:：]?$`, "i");
export const AD_SLOT_LABEL = new RegExp(`^(?:${LANGUAGES.flatMap(l => l.slotLabels).join("|")})\\s*[:：]?$`, "i");
export const PRODUCT_LABEL = new RegExp(`^(?:${LANGUAGES.flatMap(l => l.productLabels).join("|")})\\s*[:：]?$`, "i");
export const DISCLOSURE_PATTERNS: readonly RegExp[] = LANGUAGES.flatMap(l => l.disclosures);
export const AD_PATTERNS: readonly RegExp[] = LANGUAGES.flatMap(l => l.ads);
