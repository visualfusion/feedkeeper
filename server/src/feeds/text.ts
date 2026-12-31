const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", sbquo: "‚", bdquo: "„",
  laquo: "«", raquo: "»", ndash: "–", mdash: "—", hellip: "…", middot: "·",
  bull: "•", euro: "€", copy: "©", reg: "®", trade: "™", deg: "°",
  auml: "ä", ouml: "ö", uuml: "ü", Auml: "Ä", Ouml: "Ö", Uuml: "Ü", szlig: "ß",
};

const ENTITY = /&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi;

function decodeOnce(text: string): string {
  return text.replace(ENTITY, (match, name: string) => {
    if (name[0] === "#") {
      const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[name] ?? match;
  });
}

/**
 * Inline formatting that some feeds put into a title, such as the `<b>` Google Alerts wraps around the search term. Only these tags are
 * removed, so a title that really contains an angle bracket stays as it is.
 */
const TITLE_MARKUP = /<\/?(?:b|i|u|em|strong|mark|span|small|sub|sup|font|a|br)\b[^>]*>/gi;

/** A title as one line of text: entities decoded, inline markup removed, line breaks and runs of spaces collapsed to one space, trimmed. */
export function plainTitle(text: string | null | undefined): string | undefined {
  let cleaned = decodeEntities(text);
  if (!cleaned) return undefined;
  let previous: string;
  do {
    previous = cleaned;
    cleaned = cleaned.replace(TITLE_MARKUP, tag => (/^<br/i.test(tag) ? " " : ""));
  } while (cleaned !== previous);
  cleaned = cleaned.replace(/\s+/g, " ").trim();
  return cleaned || undefined;
}

const TITLE_SUFFIX_SEPARATORS = /\s+(?:\||｜|-|–|—|::|»)\s+/;

/**
 * Strips a trailing publisher name (and at most one short category breadcrumb before it,
 * e.g. `Headline | Lifestyle | Publisher`) when it matches the feed's own title.
 */
export function cleanItemTitle(rawTitle: string | null | undefined, feedTitle?: string | null): string | undefined {
  const cleaned = plainTitle(rawTitle);
  if (!cleaned) return undefined;
  const site = plainTitle(feedTitle);
  if (!site || site.length < 3) return cleaned;

  const escapedSite = site.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const suffixRe = new RegExp(
    `(?:\\s+(?:\\||｜|-|–|—|::|»)\\s+[^|｜»]{1,24})?\\s+(?:\\||｜|-|–|—|::|»)\\s+${escapedSite}$`,
    "i",
  );
  const match = suffixRe.exec(cleaned);
  if (!match || !TITLE_SUFFIX_SEPARATORS.test(match[0])) return cleaned;
  const trimmed = cleaned.slice(0, match.index).trim();
  return trimmed.length >= 8 ? trimmed : cleaned;
}

/**
 * Decode HTML entities in plain-text fields such as titles. Some feeds encode twice
 * (`&amp;#8217;`), so decoding repeats until the text stops changing.
 */
export function decodeEntities(text: string): string;
export function decodeEntities(text: string | null | undefined): string | null | undefined;
export function decodeEntities(text: string | null | undefined): string | null | undefined {
  if (!text || !text.includes("&")) return text;
  let current = text;
  for (let pass = 0; pass < 3; pass++) {
    const next = decodeOnce(current);
    if (next === current) break;
    current = next;
  }
  return current;
}

/** Ruby reading annotations (`<rt>`, `<rp>`) are helpful in rendered HTML but duplicate words in plain text and snippets. */
const RUBY_ANNOTATIONS = /<(rt|rp)\b[^>]*>[\s\S]*?<\/\1>/gi;

/** Strips HTML tags cleanly in a loop so nested or malformed markup cannot reconstruct a tag. */
export function stripHtmlTags(input: string, replacement = ""): string {
  let text = input;
  let previous: string;
  do {
    previous = text;
    text = text.replace(RUBY_ANNOTATIONS, "").replace(/<[^>]+>/g, replacement);
  } while (text !== previous);
  return text;
}

/**
 * Derives a compact headline from item text when a feed (e.g. Bluesky, Mastodon, microblogs) omits `<title>`.
 * Prefers the first non-empty line or sentence and truncates cleanly at a word boundary.
 */
export function deriveTitleFromText(text: string | null | undefined, maxLength = 84): string | undefined {
  if (!text) return undefined;
  const decoded = decodeEntities(text) ?? text;
  const lines = stripHtmlTags(
    decoded.replace(/<(?:br|\/p|\/div|\/li|\/blockquote)\b[^>]*>/gi, "\n"),
    " ",
  )
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const firstLine = lines[0];
  if (!firstLine) return undefined;
  if (firstLine.length <= maxLength) return firstLine;

  const sentenceMatch = /^(.{20,}?[.!?])(?:\s|$)/.exec(firstLine);
  if (sentenceMatch && sentenceMatch[1].length <= maxLength) {
    return sentenceMatch[1];
  }

  const slice = firstLine.slice(0, maxLength - 1);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace >= Math.floor(maxLength * 0.45) ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[,:;—–-]+$/, "").trimEnd()}…`;
}
