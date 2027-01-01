import de from "./de.js";
import en from "./en.js";
import ja from "./ja.js";

const LANGUAGES = [de, en, ja];

const SHARED_CREDITS: readonly RegExp[] = [
  /^(©|\(c\)\s|copyright\b)/i,
  /^[([]?(Bild|Foto|Fotos|Bildquelle|Bildrechte|Bildnachweis|Titelbild|Beitragsbild|Photo|Image|Credits?|Grafik|Illustration|Source|Quelle)[)\]]?\s*[:/|]/i,
  /^صدر الصورة\s*[،,:]/,
  /\|\s*(Image|Photo|Foto|Bild|Credit)s?\s*:/i,
  /\(\s*(Bildquelle|Bildrechte|Foto|Bild|Photo|Image|Credit|Quelle)\s*:[^)]{1,60}\)\s*\.?$/i,
  /©[^\n]{1,40}$/,
  /\/\s*(Getty Images|Reuters|AP|AFP|AFP-JIJI|Kyodo|Jiji(?: Press)?|dpa|Imago)\s*$/i,
  /\bvia (REUTERS|Reuters|AP|AFP|AFP-JIJI|Kyodo|Jiji(?: Press)?|dpa|Getty Images|Imagen)\s*$/,
  /^[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){0,3}\s*\/\s*(?:Getty Images|Shutterstock|Reuters|AP|AFP|AFP-JIJI|Kyodo|Jiji(?: Press)?|dpa|Imago|Alamy|Unsplash|iStock)\s*$/iu,
];

const SHARED_HEAD_META: readonly RegExp[] = [
  /^(\d{1,2}\.\s?\d{1,2}\.\s?\d{2,4}|[A-Z][a-z]{2,8}\.? \d{1,2}, \d{4})([,\s•·|-]+\d{1,2}[:.]\d{2}( Uhr)?)?$/,
  /^\p{L}[\p{L}\p{N} .&-]{0,30}\s(\d{1,2}\.\s?\d{1,2}\.\s?\d{2,4}|[A-Z][a-z]{2,8}\.? \d{1,2}, \d{4})([,\s•·|-]+\d{1,2}[:.]\d{2}( Uhr)?)?$/u,
  /^[\p{Lu}][\p{L}\p{N}/+-]*(?:\s+[\p{L}\p{N}/+-]+){0,2}(?:\s*,\s*[\p{Lu}][\p{L}\p{N}/+-]*(?:\s+[\p{L}\p{N}/+-]+){0,2}){1,5}$/u,
  /^\[[A-Za-z0-9 ._-]{2,24}\]$/,
];

const SHARED_CTAS: readonly RegExp[] = [/^★.+★$/];

export const CREDIT_PATTERNS: readonly RegExp[] = [...SHARED_CREDITS, ...LANGUAGES.flatMap(l => l.credits)];
export const HEAD_META_PATTERNS: readonly RegExp[] = [...SHARED_HEAD_META, ...LANGUAGES.flatMap(l => l.headMeta)];
export const CALL_TO_ACTION_PATTERNS: readonly RegExp[] = [...SHARED_CTAS, ...LANGUAGES.flatMap(l => l.ctas)];
export const COMMENT_PATTERNS: readonly RegExp[] = LANGUAGES.flatMap(l => l.comments);
export const TAG_LABEL = new RegExp(`^(?:${LANGUAGES.flatMap(l => l.tagLabels).join("|")})\\s*:?$`, "i");
export const SECTION_LABEL = new RegExp(`^(?:${LANGUAGES.flatMap(l => l.sectionLabels).join("|")})\\b\\s*:?`, "i");
export const LEADING_KICKER_ONLY = new RegExp(`^(?:${LANGUAGES.flatMap(l => l.leadingKickers).join("|")})$`, "iu");
export const VIDEO_CARD = /^\d{1,2}:\d{2}(:\d{2})?(?=\D)\s*\S/;
export const SOCIAL_NETWORKS = ["Facebook", "Instagram", "Reddit", "Threads", "Twitter", "Mastodon", "YouTube", "TikTok", "Google News", "Flipboard", "WhatsApp", "LinkedIn"];
