import de from "./de.js";
import en from "./en.js";
import ja from "./ja.js";

const LANGUAGES = [de, en, ja];

export const COMMENT_RULES_HEADING = new RegExp(`^(?:${LANGUAGES.flatMap(l => l.commentRules).join("|")})\\s*[:：]?$`, "i");
export const CONSENT_WALL_HEADING = new RegExp(`^(?:${LANGUAGES.flatMap(l => l.consentWall).join("|")})\\s*[:：]?$`, "i");
export const SIGNUP_PROMO_RE = new RegExp(`(?:${LANGUAGES.flatMap(l => l.signupPromo).join("|")})`, "iu");
export const TRAILING_EMPTY_AUTHOR_HEADING = new RegExp(`^(?:${LANGUAGES.flatMap(l => l.emptyAuthorHeading).join("|")})\\s*[:：]?$`, "i");
export const TRAILING_EMPTY_COMMENT_HEADING = new RegExp(`^(?:${LANGUAGES.flatMap(l => l.emptyCommentHeading).join("|")})\\s*[:：]?$`, "i");
export const TAXONOMY_PREFIX_RE = new RegExp(`^(?:${LANGUAGES.flatMap(l => l.taxonomyPrefix).join("|")})\\s*[:：][\\s,|·•/–—#:-]*$`, "i");
export const MENTIONED_IN_ARTICLE_HEADING = new RegExp(`^(?:${LANGUAGES.flatMap(l => l.mentionedHeading).join("|")})$`, "i");
