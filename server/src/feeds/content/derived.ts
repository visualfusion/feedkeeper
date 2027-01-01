import { JSDOM } from "jsdom";
import { AD_PATTERNS, DISCLOSURE_PATTERNS } from "./patterns/ad-labels/index.js";
import {
  CALL_TO_ACTION_PATTERNS,
  COMMENT_PATTERNS,
  CREDIT_PATTERNS,
  HEAD_META_PATTERNS,
  LEADING_KICKER_ONLY,
  SECTION_LABEL,
  SOCIAL_NETWORKS,
  TAG_LABEL,
  VIDEO_CARD,
} from "./patterns/derived/index.js";
import { SNIPPET_INLINE_PATTERNS, SNIPPET_LINE_PATTERNS } from "./patterns/snippets/index.js";
import { SNIPPET_BYLINES, SNIPPET_IMAGE_CREDIT, SNIPPET_IMAGE_FILENAME, SNIPPET_IMAGE_METADATA, SNIPPET_MARKERS } from "./patterns/snippet-metadata/index.js";
import { type NoiseStats, flat } from "./shared.js";
import {
  BYLINE,
  PLACEHOLDER,
  TAIL_CHARACTERS,
  leafBlocks,
  normalized,
} from "./dom.js";
import { removeReaderNoise } from "./reader/index.js";

const MIN_KEPT_CHARACTERS = 150;
const HEAD_BLOCKS = 6;
const TAIL_CUT_FROM = 0.6;

function matchesAny(text: string, patterns: readonly RegExp[]): boolean {
  return patterns.some(pattern => pattern.test(text));
}

function isSocialList(text: string): boolean {
  return text.length <= 200 && SOCIAL_NETWORKS.filter(name => text.includes(name)).length >= 3;
}

function isLinkOnly(block: Element, text: string): boolean {
  const anchors = block.querySelectorAll("a");
  return anchors.length === 1 && flat(anchors[0].textContent) === text;
}

/**
 * Plain, single-line publisher text without page chrome: for snippets, search, teasers and curation, never for
 * display as a page. Falls back to the plain flattening when cleaning would leave almost nothing.
 */
export function derivedText(html: string | null | undefined, title?: string | null, stats: NoiseStats = {}): string {
  if (!html) return "";
  const root = JSDOM.fragment(html);
  const headImgAlts = [...root.querySelectorAll("img[alt]")]
    .slice(0, 3)
    .map(img => normalized(flat(img.getAttribute("alt"))))
    .filter(alt => alt.length >= 25);
  root.querySelectorAll("script, style, noscript, nav, footer, iframe, rt, rp").forEach(node => node.remove());
  for (const header of [...root.querySelectorAll("header")]) {
    const headerText = flat(header.textContent);
    if (headerText.includes("ORCID:") || headerText.includes("Cite this article") || header.querySelectorAll("ul sup").length >= 4) {
      header.remove();
    }
  }
  root.querySelectorAll("br").forEach(node => node.replaceWith(" "));
  const plain = () => {
    root.querySelectorAll("p, div, li, h1, h2, h3, h4, h5, h6, blockquote").forEach(node => node.append(" "));
    return flat(root.textContent);
  };
  removeReaderNoise(root, title, stats);
  root.querySelectorAll("figcaption").forEach(node => node.remove());

  const entries = leafBlocks(root)
    .filter(element => !/^H[1-6]$/.test(element.tagName))
    .map(element => ({ element, text: flat(element.textContent) }))
    .filter(entry => entry.text);
  const total = entries.reduce((sum, entry) => sum + entry.text.length, 0);
  if (entries.length === 0 || total < 2 * MIN_KEPT_CHARACTERS) return plain();

  const dropped = new Set<number>();
  const mark = (index: number, rule: string) => {
    if (dropped.has(index)) return;
    dropped.add(index);
    stats[rule] = (stats[rule] ?? 0) + 1;
  };
  let before = 0;
  let cutAt = -1;
  entries.forEach((entry, index) => {
    const { text } = entry;
    const early = index < HEAD_BLOCKS || before <= 600;
    const late = total - before - text.length <= TAIL_CHARACTERS || index >= entries.length - 8;
    const position = before / total;
    before += text.length;
    if (cutAt >= 0) return;

    if (SECTION_LABEL.test(text) && text.length <= 400) {
      if (position >= TAIL_CUT_FROM && before - text.length >= MIN_KEPT_CHARACTERS) { cutAt = index; stats["recommendations"] = (stats["recommendations"] ?? 0) + 1; return; }
      mark(index, "recommendations");
      for (let next = index + 1; next < entries.length && isLinkOnly(entries[next].element, entries[next].text); next++) mark(next, "recommendations");
      return;
    }
    if (TAG_LABEL.test(text)) {
      mark(index, "head-meta");
      for (let next = index + 1; next < entries.length && isLinkOnly(entries[next].element, entries[next].text); next++) mark(next, "head-meta");
      return;
    }
    if (text.length > 400) return;
    if (text.length <= 160 && VIDEO_CARD.test(text) && entry.element.querySelector("a")) mark(index, "player");
    else if (matchesAny(text, AD_PATTERNS)) mark(index, "advertising");
    else if (text.length <= 300 && (early || late) && matchesAny(text, CALL_TO_ACTION_PATTERNS)) mark(index, "call-to-action");
    else if (text.length <= 300 && late && matchesAny(text, COMMENT_PATTERNS)) mark(index, "comments");
    else if (isSocialList(text)) mark(index, "call-to-action");
    else if (early && text.length <= 300 && matchesAny(text, DISCLOSURE_PATTERNS)) mark(index, "disclosure");
    else if (PLACEHOLDER.test(text)) mark(index, "placeholder");
    else if (early && text.length <= 160 && matchesAny(text, HEAD_META_PATTERNS)) mark(index, "head-meta");
    else if (early && headImgAlts.some(alt => {
      const norm = normalized(text);
      return norm.length >= 25 && (norm === alt || norm.startsWith(alt));
    })) mark(index, "credit");
    else if (early && text.length <= 60 && (BYLINE.test(text) || /^By(?=\p{Lu})[\p{L}'’.-]+(?:\s+[\p{L}'’.-]+){1,3}$/u.test(text)) && !/[.!?。！？]/.test(text) && text.split(/\s+/).length <= 6) {
      mark(index, "byline");
      const next = entries[index + 1];
      if (next && next.text.length <= 45 && !/[.!?。！？]/.test(next.text) && /\b(?:reporter|correspondent|editor|writer|journalist|analyst|columnist|redakteur(?:in)?|korrespondent(?:in)?)\b/i.test(next.text)) {
        mark(index + 1, "byline");
      }
    }
    else if ((early || late) && text.length <= 300 && matchesAny(text, CREDIT_PATTERNS)) {
      mark(index, "credit");
      // In the head a credit line follows the caption it belongs to.
      const caption = entries[index - 1];
      if (early && caption && index - 1 < HEAD_BLOCKS && caption.text.length <= 200 && /^(©|\(c\)|copyright|Bildrechte|Bildquelle|Foto|Photo|Image|Credit)/i.test(text)) mark(index - 1, "credit");
    }
  });

  const kept = entries.filter((_, index) => !dropped.has(index) && (cutAt < 0 || index < cutAt));
  // Drop a standalone single-word section/kicker label when it is the very first block and prose follows.
  if (kept.length > 1 && LEADING_KICKER_ONLY.test(kept[0]!.text)) {
    kept.shift();
  }
  let text = "";
  for (let i = 0; i < kept.length; i++) {
    const entry = kept[i]!;
    if (i > 0) {
      const prev = kept[i - 1]!;
      let sep = " ";
      if (prev.element.tagName === "LI" && entry.element.tagName === "LI" && !/[.!?。！？:;·]$/.test(prev.text)) {
        sep = " · ";
      } else if (
        (/^H[1-6]$/.test(prev.element.tagName) || prev.text.length <= 140) &&
        !/[.!?。！？:;·–—]$/.test(prev.text)
      ) {
        sep = " — ";
      }
      text += sep;
    }
    text += entry.text;
  }
  if (text.length < Math.min(MIN_KEPT_CHARACTERS, total) && text.length < total * 0.7) return plain();
  return text;
}

/**
 * A feed's summary without the footers feed plugins append ("The post … appeared first on …", "Read the full
 * story at …"), without a repeated headline and with whitespace collapsed to paragraphs.
 */
export function cleanSnippet(snippet: string | null | undefined, title?: string | null): string | null {
  if (snippet === null || snippet === undefined) return null;
  let text = snippet.replace(/\r\n?/g, "\n").replace(/[ \t\u00a0]+/g, " ");
  for (const pattern of SNIPPET_INLINE_PATTERNS) text = text.replace(pattern, "");
  const headline = normalized(title ?? "");
  let inMetadata = true;
  let afterImageFilename = false;
  text = text.split("\n").filter(line => {
    const value = line.trim();
    if (!value) return false;
    if (inMetadata && SNIPPET_IMAGE_FILENAME.test(value)) { afterImageFilename = true; return false; }
    if (inMetadata && afterImageFilename && SNIPPET_IMAGE_CREDIT.test(value)) { afterImageFilename = false; return false; }
    afterImageFilename = false;
    if (inMetadata && (matchesAny(value, SNIPPET_BYLINES) || matchesAny(value, SNIPPET_IMAGE_METADATA) ||
        (headline && normalized(value) === headline))) return false;
    if (inMetadata && matchesAny(value, SNIPPET_MARKERS)) return true;
    inMetadata = false;
    return true;
  }).join("\n");
  const lines = text.split("\n").map(line => line.trim()).filter((line, index) =>
    line && !SNIPPET_LINE_PATTERNS.some(pattern => pattern.test(line)) && !isSocialList(line) &&
    !/^(?:\[?comments\]?|(?:article url|comments url|points|#\s*comments):.*)$/i.test(line) &&
    !(index === 0 && headline && normalized(line) === headline));
  return lines.join("\n")
    .replace(/^\s*\d+\s+points?\s+by\s+\S+.*?(?:\|\s*(?:hide|past|favorite|flag|discuss|\d+\s+comments?)\s*)+\s*/is, "")
    .replace(/(?:^|\s)(?:(?:Article URL|Comments URL):\s*https?:\/\/\S+|Points:\s*\d+(?:\s+#\s*Comments:\s*\d+)?|#\s*Comments:\s*\d+)/gi, "")
    .replace(/\s*(?:Consider applying for YC['’]s\b|Guidelines\s*\|\s*FAQ\s*\|\s*Lists\b).*$/is, "")
    .replace(/^(?:[—–-]\s+)+/, "")
    .trim();
}

/** Raised whenever the rules above change what they remove, so stored leads are derived again. */
export const LEAD_VERSION = 18;
const LEAD_LENGTH = 600;

const NON_SENTENCE_ORDINAL_RE = /(?:^|[^\d])\d{1,2}$/;
const NON_SENTENCE_INITIAL_RE = /(?:^|[\s(])[\p{L}]$/u;
const NON_SENTENCE_ABBREV_RE = /(?:^|[\s(])(?:dr|prof|mr|mrs|ms|st|vs|ca|bzw|usw|etc|nr|mio|mrd|tel|vgl|inkl|zzgl|ggf|evtl|mind|max|min|inc|ltd|corp|co|dept|fig|no|vol|jan|feb|mrz|mär|apr|jun|jul|aug|sep|sept|okt|oct|nov|dez|dec)$/iu;

function isNonSentencePeriod(slice: string, dotIndex: number): boolean {
  const before = slice.slice(0, dotIndex);
  return NON_SENTENCE_ORDINAL_RE.test(before) || NON_SENTENCE_INITIAL_RE.test(before) || NON_SENTENCE_ABBREV_RE.test(before);
}

function lastSentenceEnd(slice: string, minIndex: number): number {
  for (let i = slice.length - 1; i >= minIndex; i -= 1) {
    const ch = slice[i];
    if (ch === "。" || ch === "！" || ch === "？") return i;
    if ((ch === "!" || ch === "?") && slice[i + 1] === " ") return i;
    if (ch === "." && slice[i + 1] === " " && !isNonSentencePeriod(slice, i)) return i;
  }
  return -1;
}

function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  let slice = text.slice(0, max);
  if (/[\uD800-\uDBFF]$/.test(slice)) slice = slice.slice(0, -1);
  // Japanese and Chinese text has no spaces: a sentence ends at its own full stop, and a clause at its comma.
  const sentence = lastSentenceEnd(slice, Math.ceil(max * 0.5));
  if (sentence >= max * 0.5) return slice.slice(0, sentence + 1);
  const clause = Math.max(slice.lastIndexOf("、"), slice.lastIndexOf("，"));
  if (clause >= max * 0.5) return slice.slice(0, clause) + "…";
  const space = slice.lastIndexOf(" ");
  return (space >= max * 0.5 ? slice.slice(0, space) : slice).replace(/[\s,;:–-]+$/, "") + "…";
}

/**
 * The beginning of an article as one plain line, for teasers: the cleaned body, or the cleaned feed summary when
 * that says more (a failed download leaves only the summary).
 */
const DATE_STAMP = /\s*(Mon|Tue|Wed|Thu|Fri|Sat|Sun),?\s+\d{1,2}\/\d{1,2}\/\d{4}\s*[-–]\s*\d{1,2}:\d{2}\s*$/;
const HUMAN_NAME = /^\p{Lu}[\p{L}'’.-]+(\s+\p{Lu}[\p{L}'’.-]+){1,3}$/u;

/** A text that is the headline, the author and a date stamp ("Titel Saskia Trebing Wed, 10/28/2026 - 15:00") says nothing beyond the headline. */
function withoutHeadlineEcho(text: string, title: string | null | undefined): string {
  const headline = (title ?? "").trim();
  if (!headline || !text.startsWith(headline) || !DATE_STAMP.test(text)) return text;
  const rest = text.slice(headline.length).replace(DATE_STAMP, "").trim();
  return rest === "" || HUMAN_NAME.test(rest) ? "" : text;
}

export function leadText(parts: { html?: string | null; snippet?: string | null; title?: string | null }, max = LEAD_LENGTH): string {
  const body = derivedText(parts.html, parts.title);
  const summary = flat(cleanSnippet(parts.snippet, parts.title));
  const chosen = withoutHeadlineEcho(body.length >= summary.length ? body : summary, parts.title);
  // What is shown has gone through the same clean-up as a summary, whichever of the two it came from.
  const lead = shorten(flat(cleanSnippet(chosen, parts.title)), max);
  return PLACEHOLDER.test(lead) ? "" : lead;
}
