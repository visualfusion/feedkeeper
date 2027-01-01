/** Patterns for derived plain text (`derivedText`), in English. */
export default {
  credits: [
    /^(?:Image|Photo)\s+source\s*[,:]/i,
    /^[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){1,3}\s+for\s+[\p{Lu}][\p{L}\p{N}.'’ -]{1,35}$/u,
    /^(?:by|By)\s+[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){1,3}\s+Illustration\s+by\s+[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){0,3}\s*\/\s*[\p{Lu}][\p{L}\p{N}.'&-]{1,20}(?:\s+[\p{Lu}][\p{L}\p{N}.'&-]{1,20}){0,2}$/u,
    /\b(?:Photo credit|Image credit)\s*:\s*[^.!?\n]{2,60}$/i,
  ],
  headMeta: [
    /^(Updated|Published|Posted)\b.{0,40}\d/i,
    /^(Comments|Share|Print)$/i,
    /^(Tags?|Keywords)\s*:?\s+[^.!?]{0,160}$/i,
    /^table\s+of\s+contents\s*[:：]?$/i,
    /^Audio\s+will\s+be\s+available\s+later\s+today\.?$/i,
  ],
  ctas: [
    /\bpreferred source\b/i,
    /\bfollow us\b/i,
    /\bNewsletter\b.{0,240}\bsubscribe\b/i,
    /\bsubscribe\b.{0,60}\b(?:newsletter|YouTube|channel)\b/i,
    /\bBy subscribing\b/i,
    /^SUBSCRIBE NOW$/i,
  ],
  comments: [
    /\b(?:let us know|tell us) .{0,40}in the comments\b/i,
  ],
  tagLabels: ["Tags?", "Keywords", "Topics"],
  sectionLabels: [
    "Popular Stories",
    "Related (?:Stories|Articles|Posts|Reading)",
    "More (?:Stories|from)",
    "Top Stories",
    "Comments?",
  ],
  leadingKickers: ["science", "politics", "economy", "tech", "opinion", "analysis", "review", "news", "offbeat"],
};
