import { cleanVideoPage } from "./content/noise/videoPages.js";
import { cleanHackerNewsPost } from "./content/noise/hackerNewsPosts.js";
import { cleanRedditPost } from "./content/noise/redditPosts.js";
import { lazyImages } from "./content/noise/lazyImages.js";
import { JSDOM } from "jsdom";
import { SNIPPET_BYLINES, SNIPPET_IMAGE_CREDIT, SNIPPET_IMAGE_FILENAME, SNIPPET_IMAGE_METADATA, SNIPPET_MARKERS } from "./content/patterns/snippet-metadata/index.js";
import { BOILERPLATE_NEWSLETTER, BOILERPLATE_ORPHAN_HEADINGS } from "./content/patterns/boilerplate/index.js";
import { CONSENT_ANCHORS, CONSENT_COMPANIONS } from "./content/patterns/consent/index.js";
import { SIDEBAR_HEADINGS } from "./content/patterns/sidebars/index.js";
import { NUMERIC_DATELINE, RELATIVE_AGES, SECTION_KICKERS } from "./content/patterns/datelines/index.js";
import { TAG_HEADINGS } from "./content/patterns/tag-headings/index.js";
import { resolveEmbeds } from "./content/embeds/index.js";
import { embedTarget } from "./content/embeds/video.js";
import { socialFrameTarget } from "./content/embeds/social.js";
import { loadingPlaceholders } from "./content/noise/loading.js";
import { trackingPixels } from "./content/noise/pixels.js";
import { emptyContents } from "./content/noise/emptyContents.js";
import { pageChrome } from "./content/noise/pageChrome.js";
import { boilerplate } from "./content/noise/boilerplate.js";
import { isDurationOnlyList, sidebars } from "./content/noise/sidebars.js";
import { permalinkGlyphs } from "./content/noise/permalinkGlyphs.js";
import { stateHidden } from "./content/noise/stateHidden.js";
import { teaserLinks } from "./content/noise/teaserLinks.js";
import { markVideoTeasers } from "./content/noise/videoTeasers.js";
import { type NoiseStats, flat, linkParagraph, pruneEmpty } from "./content/shared.js";

export type { NoiseStats };

/**
 * Publisher pages carry page chrome inside the article body: breadcrumbs, dateline repeats, player leftovers,
 * recommendation lists, follow prompts. This module removes it in two layers that follow one principle:
 *
 * - `cleanReaderHtml` is what a reader shows. It removes only what cannot work in a reader or merely repeats what
 *   the reader already shows (breadcrumbs, in-page jump links, a date line, the headline, consent placeholders,
 *   player labels). Attribution, sponsored and affiliate content, disclosures and a publisher's own calls to action
 *   stay: a source's revenue model is not ours to remove.
 * - `derivedText` and `cleanSnippet` feed text that is not read as a page (snippets, search, teasers, curation).
 *   There noise only costs relevance, so credits, ads, calls to action and recommendation lists go as well.
 *
 * Rules are structural or generic idioms. A phrase belongs here only when more than one publisher uses it.
 */

const BLOCKS = "p, li, h1, h2, h3, h4, h5, h6, blockquote, figcaption, dt, dd, td, th, pre";

function normalized(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

const BLOCK_TAGS = new Set(["P", "LI", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "FIGCAPTION", "DT", "DD", "TD", "TH", "PRE"]);

function leafBlocks(root: ParentNode): Element[] {
  const hasBlockDescendant = new Set<Element>();
  const candidates: Element[] = [];
  const doc = root.ownerDocument;
  if (!doc) return candidates;
  const walker = doc.createTreeWalker(root, 1);
  for (let node = walker.nextNode() as Element | null; node; node = walker.nextNode() as Element | null) {
    const tag = node.tagName;
    const isBlock = BLOCK_TAGS.has(tag);
    if (!isBlock && tag !== "DIV") continue;
    candidates.push(node);
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      if (isBlock || parent.tagName === "DIV") hasBlockDescendant.add(parent);
    }
  }
  return candidates.filter((element) => !hasBlockDescendant.has(element));
}

function createCharOffsetIndex(root: DocumentFragment): { before(element: Element): number; invalidate(): void } {
  const offsets = new Map<Element, number>();
  let dirty = true;
  const rebuild = () => {
    offsets.clear();
    let count = 0;
    let hadNonSpace = false;
    let pendingSpace = false;
    const walker = root.ownerDocument.createTreeWalker(root, 1 | 4);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === 1) {
        offsets.set(node as Element, count);
        continue;
      }
      const collapsed = ((node as Text).data ?? "").replace(/\s+/g, " ");
      if (collapsed === "") continue;
      if (collapsed === " ") {
        if (hadNonSpace) pendingSpace = true;
        continue;
      }
      const startsSpace = collapsed.startsWith(" ");
      const endsSpace = collapsed.endsWith(" ");
      const coreLen = collapsed.length - (startsSpace ? 1 : 0) - (endsSpace ? 1 : 0);
      if (coreLen > 0) {
        if (hadNonSpace && (pendingSpace || startsSpace)) count += 1;
        count += coreLen;
        hadNonSpace = true;
        pendingSpace = endsSpace;
      }
    }
    dirty = false;
  };
  return {
    before(element: Element): number {
      if (dirty) rebuild();
      const cached = offsets.get(element);
      if (cached !== undefined) return cached;
      const range = root.ownerDocument.createRange();
      range.setStart(root, 0);
      range.setEndBefore(element);
      return flat(range.toString()).length;
    },
    invalidate() {
      dirty = true;
    },
  };
}

const BREADCRUMB_MARKERS = [
  "[aria-label*='breadcrumb' i]",
  "[itemtype*='BreadcrumbList' i]",
  "[class~='breadcrumb']",
  "[class~='breadcrumbs']",
  "[id='breadcrumb' i]",
  "[id='breadcrumbs' i]",
];
const BREADCRUMB_PREFIX = /^(?:you are here\s*:|du bist hier\s*:|sie sind hier\s*:|現在の?位置\s*[：:])/i;

const LANGUAGE_NAMES = ["English", "Deutsch", "Français", "Español", "Italiano", "Português", "Nederlands", "Polski", "Türkçe",
  "Русский", "日本語", "한국어", "简体字", "繁體字", "简体中文", "繁體中文", "中文", "العربية"];

const PRODUCT_CARD_CHARACTERS = 220;
/** An amount of money: `88,89 EUR`, `$199`, `19.99 €`. */
const PRICE = /(?:\d[\d.,]*\s?(?:€|EUR|\$|USD|£|GBP|CHF)|(?:€|\$|£)\s?\d)/;
const MONTHS = "Januar|Februar|März|Maerz|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember|January|February|March|June|July|October|December|Jan|Feb|Mar|Mrz|Mrz\\.|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Okt|Okt\\.|Nov|Dec|Dez|Dez\\.|Jan\\.|Feb\\.";
const TIME_OF_DAY = "(?:(?:[,\\s•·|-]+|\\s+um\\s+)\\d{1,2}[:.]\\d{2}(?::\\d{2})?(?:\\s?(?:Uhr|[ap]\\.?m\\.?))?)?";
const DATE_PREFIX = "(?:(?:am|on|stand|zuletzt aktualisiert|aktualisiert(?:\\s+am)?|ver(?:ö|oe)ffentlicht(?:\\s+am)?|erschienen(?:\\s+am)?|updated(?:\\s+on)?|published(?:\\s+on)?|posted(?:\\s+on)?)\\s*[:·|•-]*\\s*)?";
const WEEKDAY_PREFIX = "(?:(?:Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag|Mo|Di|Mi|Do|Fr|Sa|So|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun)\\.?,?\\s+)?";
/** A whole line that is a date, with or without a time or status prefix: `Stand: 19.10.2026 • 14:34 Uhr`, `15. Oktober 2026, 10:51 Uhr`, `Oct 15, 2026`. */
const DATE_PART = `(?:\\d{1,2}\\.\\s?\\d{1,2}\\.\\s?\\d{2,4}|\\d{1,2}\\.?\\s(?:${MONTHS})\\.?\\s\\d{4}|(?:${MONTHS})\\.?\\s\\d{1,2},?\\s\\d{4})`;
const DATE_ONLY = new RegExp(`^${DATE_PREFIX}${WEEKDAY_PREFIX}${DATE_PART}${TIME_OF_DAY}(?:\\s*[·•|])?$`, "iu");
/** The date at the end of a byline (`von Michael Bartl I 15.10.2026 - 11:41`): the author stays, the date is in the reader's head. */
const BYLINE = /^(?:(?:von|by|text|autor(?:in)?|author|written by|words by|story by|report(?:ed)? by|posted by|photo(?:s)? by)\b|著者|文)/i;
const BYLINE_DATE_TAIL = new RegExp(`(?:^|\\s)[|•·–—I-]\\s*${DATE_PART}${TIME_OF_DAY}\\s*$`, "iu");
const EMPTY_BYLINE_PART = new RegExp(
  `(?:^(?:(?:von|by|text|autor(?:in)?|author|written by|words by|story by|report(?:ed)? by|posted by|photo(?:s)? by)\\b|著者|文)|${DATE_PART}${TIME_OF_DAY}|\\d{4}[-/年]\\d{1,2}[-/月]\\d{1,2}日?${TIME_OF_DAY}|\\b(?:kommentieren|kommentare?|comments?|leave a comment)\\b|コメント(?:する)?)`,
  "giu"
);

function isEmptyBylineMetadata(text: string): boolean {
  if (!BYLINE.test(text) || text.length > 120) return false;
  return text.replace(EMPTY_BYLINE_PART, "").replace(/[\s|•·–—I:/-]+/g, "") === "";
}

function stripBylineDate(block: Element): boolean {
  const walker = block.ownerDocument.createTreeWalker(block, 4);
  let last: Text | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) if (flat(node.textContent)) last = node as Text;
  if (!last || !BYLINE_DATE_TAIL.test(last.data)) return false;
  last.data = last.data.replace(BYLINE_DATE_TAIL, "");
  return true;
}

const TRAILING_APPEARED_FIRST_RE = /(?:^|\s)((?:The|This) (?:article|post) [^\n]{3,200} (?:first appeared|appeared first) on [^\n]{2,60}\.?)$/i;

/** Removes a trailing "The article … appeared first on …" sentence appended inside the last paragraph. */
function stripTrailingAppearedFirstSentence(block: Element): boolean {
  const text = flat(block.textContent);
  const match = TRAILING_APPEARED_FIRST_RE.exec(text);
  if (!match) return false;
  const tail = match[1]!;
  const suffixStart = match.index + (match[0].length - tail.length);
  if (suffixStart < 12) return false;
  const doc = block.ownerDocument;
  const walker = doc.createTreeWalker(block, 4);
  const textNodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) textNodes.push(n as Text);
  let targetNode: Text | null = null;
  let targetOffset = -1;
  for (let i = textNodes.length - 1; i >= 0; i -= 1) {
    const node = textNodes[i]!;
    const re = /(?:The|This)\s+(?:article|post)\b/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(node.data)) !== null) {
      const piece = flat(node.data.slice(m.index));
      if (piece && (tail.toLowerCase().startsWith(piece.toLowerCase()) || piece.toLowerCase().startsWith(tail.slice(0, 12).toLowerCase()))) {
        targetNode = node;
        targetOffset = m.index;
      }
    }
    if (targetNode) break;
  }
  if (!targetNode || targetOffset < 0) return false;
  const range = doc.createRange();
  range.setStart(targetNode, targetOffset);
  range.setEnd(block, block.childNodes.length);
  range.deleteContents();
  const last = block.lastChild;
  if (last && last.nodeType === 3) {
    last.textContent = (last.textContent ?? "").replace(/\s+$/, "");
  }
  return true;
}
/** A whole line that is a reading time: `2 min`, `5 Min. Lesezeit`, `Lesezeit: 3 Minuten`, `4 min read`. */
const READING_TIME_ONLY = /^(?:Lesezeit:?\s*)?\d{1,3}\s*(?:min\.?|minuten?|leseminuten?|minutes?)(?:\s*(?:Lesezeit|read|lesen))?$|^\d{1,3}分で読める$|^\d{1,3}分で読めます$|^読了目安\s*\d{1,3}\s*分$|^مدة القراءة\s*[:：]?\s*\d{1,3}\s*(?:دقيقة|دقائق|دقيقتين|دقيق)\.?$/i;
const DATE_AND_READING_TIME = new RegExp(`^${DATE_PREFIX}${DATE_PART}${TIME_OF_DAY}\\s*[·•|/–—-]\\s*(?:(?:Lesezeit:?\\s*)?\\d{1,3}\\s*(?:min\\.?|minuten?|leseminuten?|minutes?)(?:\\s*(?:Lesezeit|read|lesen))?|\\d{1,3}分で読め(?:る|ます)|読了目安\\s*\\d{1,3}\\s*分)$`, "iu");
const JA_PUBLISH_DATELINE = /^(?:(?:\d{1,3}分で読め(?:る|ます)|読了目安\s*\d{1,3}\s*分)\s+)?(?:公開日時|更新日時|投稿日時|配信日時)\s*[:：]\s*\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?(?:\s+\d{1,2}[:時]\d{2}分?)?$/u;
const BRACKETED_PUBLISHER_TAG = /^\[([A-Za-z0-9._ -]{2,30})\]$/;
const TRAILING_EMPTY_AUTHOR_HEADING = /^(?:この記事の著者|著者プロフィール|About the author|Über den Autor|Über die Autorin)\s*[:：]?$/i;

function matchesSourceHostBrand(label: string, sourceUrl: string | null | undefined): boolean {
  if (!sourceUrl) return false;
  const brand = label.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (brand.length < 3) return false;
  try {
    const labels = new URL(sourceUrl).hostname.toLowerCase().replace(/^www\./, "").split(".");
    return labels.some(part => part === brand);
  } catch {
    return false;
  }
}

/** JSON-LD and similar: an object with a schema context or type, standing as text. */
function isStructuredData(text: string): boolean {
  if (text.length < 20 || !text.startsWith("{") || !/"@(context|type)"/.test(text)) return false;
  try { return typeof JSON.parse(text) === "object"; } catch { return false; }
}

function removeReaderNoise(root: DocumentFragment, title: string | null | undefined, stats: NoiseStats, author?: string | null, url?: string | null): boolean {
  let changed = false;
  const total = (root.textContent ?? "").length;
  const chars = createCharOffsetIndex(root);
  const drop = (element: Element, rule: string) => {
    if (!element.parentNode) return;
    const parent = element.parentNode;
    element.remove();
    pruneEmpty(parent);
    chars.invalidate();
    stats[rule] = (stats[rule] ?? 0) + 1;
    changed = true;
  };

  // A feed's own text ends with "[mehr]": the link to the article is no part of what is read.
  if (teaserLinks.apply(root, stats)) changed = true;
  if (permalinkGlyphs.apply(root, stats)) changed = true;
  if (loadingPlaceholders.apply(root, stats)) changed = true;
  if (trackingPixels.apply(root, stats)) changed = true;
  if (pageChrome.apply(root, stats)) changed = true;
  if (stateHidden.apply(root, stats)) changed = true;
  if (emptyContents.apply(root, stats)) changed = true;
  if (sidebars.apply(root, stats)) { chars.invalidate(); changed = true; }

  // Non-functional UI buttons and empty headings left behind by feeds/accordions carry no story content.
  for (const button of [...root.querySelectorAll("button")]) {
    if (!button.parentNode || button.querySelector("img, picture, video, audio, a[href]")) continue;
    const text = flat(button.textContent);
    if (text.length <= 60) drop(button, text === "" ? "empty-button" : "ui-button");
  }
  for (const heading of [...root.querySelectorAll("h1, h2, h3, h4, h5, h6")]) {
    if (!heading.parentNode) continue;
    if (flat(heading.textContent) === "" && !heading.querySelector("img, picture, video, audio, a[href]")) {
      drop(heading, "empty-heading");
    }
  }
  // Inline caption toggle labels (e.g. NPR's nested `<b><b>hide caption</b></b>`).
  for (const inline of [...root.querySelectorAll("b, strong, span, em")]) {
    if (!root.contains(inline) || inline.querySelector("img, picture, video, audio, a[href]")) continue;
    if (/^(?:hide|show|toggle)\s+caption$|^Bildunterschrift\s+(?:ein|aus)blenden$|^キャプションを(?:表示|閉じる)$/i.test(flat(inline.textContent))) {
      drop(inline, "caption-toggle");
    }
  }
  // Unresolved `data:image/...` URIs left after lazy-image resolution carry no usable picture.
  for (const img of [...root.querySelectorAll("img[src^='data:image/' i]")]) {
    if (!root.contains(img)) continue;
    const srcset = img.getAttribute("srcset") ?? "";
    if (!/\bhttps?:\/\//i.test(srcset)) drop(img, "data-image");
  }
  // Bare placeholder text nodes ("None", "null", "undefined") next to feed teaser thumbnails.
  for (const child of [...root.childNodes]) {
    if (child.nodeType === 3 && PLACEHOLDER.test(flat(child.textContent))) {
      child.parentNode?.removeChild(child);
      chars.invalidate();
      stats["placeholder"] = (stats["placeholder"] ?? 0) + 1;
      changed = true;
    }
  }

  for (const selector of BREADCRUMB_MARKERS) {
    try { root.querySelectorAll(selector).forEach(element => drop(element, "breadcrumb")); } catch { /* selector unsupported by the DOM */ }
  }
  // Short list of single links near the start (breadcrumbs) or in the tail (topic/tag chips).
  for (const list of root.querySelectorAll("ol, ul")) {
    if (list.closest("details")) continue;
    const items = [...list.children].filter(child => child.tagName === "LI");
    if (items.length < 2 || items.length > 8) continue;
    if (items.every(item => item.querySelector("a[href^='#']"))) continue;
    const before = chars.before(list);
    const isHead = before <= 300;
    const isTail = (total - before) <= TAIL_CHARACTERS;
    if (!isHead && !isTail) continue;
    const onlyLinks = items.every(item => {
      const links = item.querySelectorAll("a");
      const label = flat(item.textContent);
      return links.length === 1 && label.length > 0 && label.length <= 30 && flat(links[0].textContent) === label;
    });
    if (onlyLinks) drop(list, isHead ? "breadcrumb" : "topic-list");
  }

  // Screen-reader byline metadata lists near the start (e.g. "Author, / Role, ... / reading time").
  for (const list of [...root.querySelectorAll("ol, ul")]) {
    if (!root.contains(list) || list.parentElement?.closest("ul, ol")) continue;
    if (chars.before(list) > 800 || list.querySelector("img, picture, video, audio, iframe")) continue;
    const leafItems = [...list.querySelectorAll("li")].filter(item => !item.querySelector("ul, ol"));
    if (leafItems.length === 0) continue;
    const allShort = leafItems.every(item => flat(item.textContent).length <= 120);
    const hasBylineMarker = leafItems.some(item => /^(?:Author|Role)\s*[,:]/i.test(flat(item.textContent)));
    if (allShort && hasBylineMarker) drop(list, "byline");
  }

  // Inline breadcrumb trail near the start ("You are here: Home » News » Title" or "Home › News › Title").
  for (const block of leafBlocks(root)) {
    if (!block.parentNode) continue;
    if (chars.before(block) > 300) break;
    const text = flat(block.textContent);
    if (text.length === 0 || text.length > 300 || block.querySelector("img, picture, video, iframe")) continue;
    const links = block.querySelectorAll("a[href]").length;
    if (links === 0) continue;
    const separators = text.match(/[»›]/g)?.length ?? 0;
    if (BREADCRUMB_PREFIX.test(text) || (links >= 2 && separators >= 2)) {
      drop(block, "breadcrumb");
    }
  }

  // Empty list items render as blank bullets or numbers; a list gutted to empty items and textless media links is a broken widget.
  for (const list of [...root.querySelectorAll("ol, ul")]) {
    if (!root.contains(list)) continue;
    const items = [...list.children].filter(child => child.tagName === "LI");
    if (items.length === 0) continue;
    let removedEmpty = 0;
    for (const item of items) {
      if (flat(item.textContent) !== "" || item.querySelector("img, picture, video, audio, iframe, svg, canvas, object, embed")) continue;
      item.remove();
      chars.invalidate();
      removedEmpty++;
      stats["empty-list-item"] = (stats["empty-list-item"] ?? 0) + 1;
      changed = true;
    }
    if (removedEmpty === items.length || (removedEmpty > 0 && flat(list.textContent) === "")) {
      drop(list, "empty-list");
    }
  }

  // A product card of a shop link: its picture is a CSS background, which no reader draws, and its price is a snapshot
  // that is out of date when the article is read later. What is left would be a label, a link and a number.
  for (const shell of [...root.querySelectorAll("[style*='url(' i]")]) {
    if (!shell.parentNode || !/background(-image)?\s*:[^;]*url\(/i.test(shell.getAttribute("style") ?? "") || flat(shell.textContent) !== "") continue;
    let card: Element | null = null;
    for (let ancestor = shell.parentElement; ancestor; ancestor = ancestor.parentElement) {
      const text = flat(ancestor.textContent);
      if (text.length > PRODUCT_CARD_CHARACTERS) break;
      if (ancestor.querySelector("a[href]") && PRICE.test(text)) card = ancestor;
    }
    if (card) {
      const parent = card.parentElement;
      drop(card, "product-card");
      // A long product name can put the enclosing header just beyond the card's size limit.
      if (parent && PRODUCT_LABEL.test(flat(parent.textContent)) && !parent.querySelector("img, picture, iframe, video, a[href]")) {
        drop(parent, "empty-product-label");
      }
    }
  }

  // Structured data is for machines. Frameworks render it as an element of any name (`<component type="application/ld+json">`),
  // and a stray block may hold nothing else: neither is text for a reader.
  for (const element of [...root.querySelectorAll("[type]")]) {
    if (/^application\/([\w.+-]*\+)?json(;.*)?$/i.test(element.getAttribute("type") ?? "")) drop(element, "structured-data");
  }
  for (const block of leafBlocks(root)) {
    if (block.parentNode && isStructuredData(flat(block.textContent))) drop(block, "structured-data");
  }

  const headline = normalized(title ?? "");
  const seen = new Set<string>();
  const authorHref = /\/(?:authors?|autoren?|korrespondenten?|correspondents?|redaktion|journalists?|writers?|contributors?|staff|team|profiles?|people|著者)\//i;
  const authorKeys = (author ?? "").split(",").map(name => normalized(name)).filter(Boolean);
  if (authorKeys.length > 0) {
    for (const box of [...root.querySelectorAll("div, section, aside")]) {
      if (!root.contains(box)) continue;
      if (chars.before(box) > 400) break;
      if (box.querySelector("h1, h2, h3, ul, ol, table, blockquote, video, audio, iframe")) continue;
      const boxText = flat(box.textContent);
      if (!boxText || boxText.length > 350) continue;
      const images = [...box.querySelectorAll("img")];
      if (images.length > 1) continue;
      const hasAuthorLink = [...box.querySelectorAll("a[href]")].some(a => authorHref.test(a.getAttribute("href") ?? ""));
      const hasSmallAvatar = images.length === 1 && (() => {
        const w = Number(images[0]!.getAttribute("width") ?? 0);
        const h = Number(images[0]!.getAttribute("height") ?? 0);
        return (w > 0 && w <= 96 && h > 0 && h <= 96) || hasAuthorLink;
      })();
      const hasAuthorNameBlock = [...box.querySelectorAll("p, span, div, a, strong")].some(el => {
        const t = normalized(flat(el.textContent));
        return t.length > 0 && authorKeys.includes(t);
      });
      if (hasAuthorNameBlock && (hasSmallAvatar || hasAuthorLink || boxText.length <= 120)) {
        drop(box, "author-bio");
      }
    }
  }

  // Standalone author avatar near the start (linked to an author/correspondent profile, no caption or prose).
  for (const block of [...root.querySelectorAll("p, div")]) {
    if (!root.contains(block)) continue;
    if (chars.before(block) > 600) break;
    if (block.querySelector("p, div, figcaption, h1, h2, h3, h4, h5, h6")) continue;
    if (flat(block.textContent) !== "") continue;
    const images = [...block.querySelectorAll("img")];
    if (images.length !== 1) continue;
    const link = images[0]!.closest("a[href]");
    if (!link || !authorHref.test(link.getAttribute("href") ?? "")) continue;
    const alt = flat(images[0]!.getAttribute("alt"));
    const w = Number(images[0]!.getAttribute("width") ?? 0);
    const isShortName = alt.length >= 2 && alt.length <= 50 && !/[.!?。]/.test(alt) && alt.split(" ").length <= 5;
    if (isShortName || (w > 0 && w <= 160)) drop(block, "author-avatar");
  }
  const cleanByline = (block: Element, text: string) => {
    if (!BYLINE.test(text)) return;
    if (authorKeys.length > 0 && authorKeys.every(name => normalized(text).includes(name))) { drop(block, "byline"); return; }
    if (stripBylineDate(block)) { stats["byline-date"] = (stats["byline-date"] ?? 0) + 1; changed = true; }
  };
  // Some publishers use an inline wrapper as a standalone byline. Never treat spans inside prose as metadata.
  for (const span of root.querySelectorAll("span")) {
    if (!root.contains(span) || span.closest(BLOCKS) || span.querySelector(`${BLOCKS}, div`)) continue;
    if (chars.before(span) > 800) break;
    const text = flat(span.textContent);
    if (text.length > 60 || !BYLINE.test(text)) continue;
    if ([...(span.parentNode?.childNodes ?? [])].some(node => node !== span && node.nodeType === 3 && flat(node.textContent))) continue;
    if ([...(span.parentElement?.children ?? [])].some(sibling => sibling !== span &&
      !sibling.matches(`${BLOCKS}, div, article, section, header, footer, figure, ul, ol, table, aside`) && flat(sibling.textContent))) continue;
    cleanByline(span, text);
  }
  let leading = 0;
  let reachedText = false;
  let pastStart = false;
  for (const block of leafBlocks(root)) {
    const text = flat(block.textContent);
    if (!text || block.querySelector("a[data-media]")) continue;
    const position = leading++;
    const heading = /^H[1-3]$/.test(block.tagName);
    // Before the first real paragraph: a standalone date and a section chip repeat what the page head says.
    if (!reachedText && text.length >= 80) reachedText = true;
    if (!reachedText && position < 12) {
      const anchorsInBlock = block.querySelectorAll("a");
      const chip = !block.closest("details") && anchorsInBlock.length === 1 && flat(anchorsInBlock[0].textContent) === text && text.length <= 30 && text.split(" ").length <= 3;
      if (chip) { drop(block, "section-chip"); continue; }
      if (/^(\d{1,2}\.\s?\d{1,2}\.\s?\d{2,4}|[A-Z][a-z]{2,8}\.? \d{1,2}, \d{4})([,\s•·|-]+\d{1,2}[:.]\d{2}( Uhr)?)?$/.test(text)) { drop(block, "dateline"); continue; }
    }

    // Near the start, a line that is only a date or a reading time repeats what the reader shows in its own head.
    if (!pastStart && text.length <= 120) {
      const before = chars.before(block);
      if (before > 800) {
        pastStart = true;
      } else {
        if (isEmptyBylineMetadata(text)) { drop(block, "byline"); continue; }
        if (text.length <= 80) {
          if (DATE_ONLY.test(text) || DATE_AND_READING_TIME.test(text) || JA_PUBLISH_DATELINE.test(text) || NUMERIC_DATELINE.test(text) || RELATIVE_AGES.some(pattern => pattern.test(text))) { drop(block, "dateline"); continue; }
          if (READING_TIME_ONLY.test(text)) { drop(block, "reading-time"); continue; }
          if (SECTION_KICKERS.some(pattern => pattern.test(text))) { drop(block, "section-kicker"); continue; }
          // The page number of a one-page article ("1 / 1") belongs to the publisher's pager, not to the story.
          if (/^\d{1,3}\s*[/／]\s*\d{1,3}$/.test(text)) { drop(block, "pager"); continue; }
          // When the feed names the author, the reader shows the name in its head: a byline that only says that goes.
          cleanByline(block, text);
          if (!root.contains(block)) continue;
          // Inline "<Author> <Month DD, YYYY> <N> min" metadata line near the start.
          if (/^[\p{L}'’.-]+(?:\s+[\p{L}'’.-]+){1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+\d{1,2},\s+\d{4}\s+\d{1,3}\s+min(?:\s+read)?$/iu.test(text)) {
            const hasAuthorLink = [...block.querySelectorAll("a[href]")].some(a => authorHref.test(a.getAttribute("href") ?? ""));
            const matchesAuthor = authorKeys.some(name => normalized(text).includes(name));
            if (hasAuthorLink || matchesAuthor) { drop(block, "byline"); continue; }
          }
        }
      }
    }
    // A block that holds a picture is more than the repeated headline: the picture stays.
    if (headline && !block.closest("details") && normalized(text) === headline && (position < 4 || (heading && position < 14)) && !block.querySelector("img, picture, video")) { drop(block, "title-repeat"); continue; }
    // A link to the story itself at the very start ("JUST IN <headline> (12:21)"): the headline plus a short label or time.
    if (headline.length >= 8 && position < 4 && block.querySelector("a[href]") && !block.querySelector("img, picture, video") && chars.before(block) <= 300) {
      const own = normalized(text);
      if (own !== headline && own.includes(headline) && own.length <= headline.length + 24) { drop(block, "title-repeat"); continue; }
    }
    // A kicker + repeated headline near the start ("Wegfall von Tankrabatt Tankstellen rechnen mit Preissprung nach Silvester").
    if (headline.length >= 16 && position < 4 && !block.querySelector("img, picture, video") && chars.before(block) <= 300) {
      const own = normalized(text);
      if (own !== headline && own.endsWith(headline) && own.length <= headline.length + 45) { drop(block, "title-repeat"); continue; }
    }
    // Raw text-only embed leftover inside reader HTML (e.g. "Embed <iframe src=...>").
    if (/^(?:Download\s+)?Embed\s*<iframe\b[^>]*>(?:[\s\S]*?<\/iframe>)?\s*$/i.test(text)) { drop(block, "embed-leftover"); continue; }
    // Newsletter intro boilerplate near the start of an article (EN/DE).
    if (position < 6 && chars.before(block) <= 300 && !block.querySelector("img, picture, video, audio")) {
      const brandMatch = BRACKETED_PUBLISHER_TAG.exec(text);
      if (brandMatch && matchesSourceHostBrand(brandMatch[1]!, url)) {
        drop(block, "publisher-tag");
        continue;
      }
      if (
        /^(?:Good\s+(?:morning|afternoon|evening)\.\s+)?You['’]re\s+reading\s+(?:the\s+)?[^.!?\n]{2,60}\s+newsletter\./i.test(text) ||
        /^Stay\s+up\s+to\s+date\s+with\s+our\s+[^.!?\n]{2,60}\s+newsletter\b/i.test(text) ||
        /^(?:Guten\s+(?:Morgen|Tag|Abend)\.\s+)?(?:Du\s+liest|Sie\s+lesen)\s+(?:gerade\s+)?(?:den|unseren)\s+[^.!?\n]{2,60}[- ]?Newsletter\./i.test(text) ||
        /^Bleib(?:e|en\s+Sie)?\s+mit\s+unserem\s+[^.!?\n]{2,60}[- ]?Newsletter\s+auf\s+dem\s+Laufenden\./i.test(text)
      ) {
        drop(block, "newsletter-intro");
        continue;
      }
      if (/^[（(]関連記事[）)]$/u.test(text)) { drop(block, "related-inline"); continue; }
      if (/^この記事は[^\n。]{5,180}(?:編集を加えて転載したものです|再編集したものです)/u.test(text)) { drop(block, "reprint-notice"); continue; }
      if (/^\d{4}\.\d{1,2}\.\d{1,2}\s+(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+posted\s+at\s+\d{1,2}:\d{2}(?:\s+[A-Z]{2,5})?$/i.test(text)) { drop(block, "dateline"); continue; }
    }
    if (/^[（(]関連記事[）)]$/u.test(text)) { drop(block, "related-inline"); continue; }
    if (!block.querySelector("img, picture, video, audio, iframe, a[href]") && PLACEHOLDER.test(text)) { drop(block, "placeholder"); continue; }
    // Standalone caption toggle buttons (e.g. NPR "hide caption").
    if (/^(?:hide|show|toggle)\s+caption$|^Bildunterschrift\s+(?:ein|aus)blenden$|^キャプションを(?:表示|閉じる)$/i.test(text)) { drop(block, "caption-toggle"); continue; }
    // Broken voting widget progress text (e.g. "0 / 10 picked").
    if (/^\d{1,3}\s*\/\s*\d{1,3}\s+picked$/i.test(text)) { drop(block, "widget-leftover"); continue; }
    // Trailing empty metadata labels, copyright notices, and feed-plugin footers left at the very end of extracted HTML.
    if (total - chars.before(block) <= 600 && !block.querySelector("img, picture, video, audio")) {
      if (
        /^(?:(?:The|This) (?:post|article) .+ (?:first appeared|appeared first) on .+|Der Beitrag .+ wurde zuerst (?:auf|bei|beim) .+ veröffentlicht\.?|(?:Copyright\s*)?©\s*[^\n]{2,120}All Rights Reserved\.?)$/i.test(text) ||
        /^(?:read more here|weiterlesen auf [\w.-]+)$/i.test(text)
      ) {
        drop(block, "tail-chrome");
        continue;
      }
      if (total - chars.before(block) <= 400 && !block.querySelector("a[href]") && /^(?:Details|Last Updated|Location|Related Terms|Share)$/i.test(text)) {
        drop(block, "empty-meta-tail");
        continue;
      }
      if (total - chars.before(block) - text.length <= 5 && !block.querySelector("a[href]") && TRAILING_EMPTY_AUTHOR_HEADING.test(text)) {
        drop(block, "empty-meta-tail");
        continue;
      }
      if (stripTrailingAppearedFirstSentence(block)) {
        chars.invalidate();
        stats["tail-chrome"] = (stats["tail-chrome"] ?? 0) + 1;
        changed = true;
      }
    }
    if (position < 14 && /^(Audiobeitrag|Videobeitrag)\s*>/.test(text) && headline && normalized(text).endsWith(headline)) { drop(block, "title-repeat"); continue; }
    if (/^[>›»|/·•–—-]+$/.test(text)) { drop(block, "separator"); continue; }
    if (/^(Audiobeitrag|Videobeitrag|Bildbeitrag|Autoplay)$/i.test(text) || (position < 8 && /^(Bild|Photo|写真)$/i.test(text))) { drop(block, "player"); continue; }
    if (!block.querySelector("img, picture, video, audio, iframe") && /^[\w\-. ]{3,120}\.(?:jpe?g|png|webp|gif|avif)$/i.test(text)) { drop(block, "filename"); continue; }
    if (!pastStart && text.length <= 70 && block.querySelector("time") && chars.before(block) <= 600) {
      const rest = flat(text.replace(flat(block.querySelector("time")?.textContent), ""));
      // A short category link next to the date ("2026年11月17日 17時54分 AI") is the section chip of the dateline.
      const chips = [...block.querySelectorAll("a")].map(anchor => flat(anchor.textContent));
      const unlinked = chips.length > 0 && chips.every(chip => chip.length <= 30) ? flat(chips.reduce((left, chip) => (chip ? left.replace(chip, "") : left), rest)) : rest;
      if (/^[（(\[]?\s*(?:am|on|news|ニュース|公開|更新|配信|nachrichten|stand|zuletzt aktualisiert|aktualisiert|ver(ö|oe)ffentlicht|updated|published|posted)?\s*[:·|•-]*\s*[）)\]]?$/i.test(unlinked)) { drop(block, "dateline"); continue; }
    }
    const anchors = block.querySelectorAll("a");
    if (!block.closest("details") && text.length <= 60 && anchors.length === 1 && anchors[0].getAttribute("href")?.startsWith("#") && flat(anchors[0].textContent) === text) {
      drop(block, "jump-link"); continue;
    }
    if (text.length <= 200 && /^\d{1,2}:\d{2}\b/.test(text) && /\bAutoplay\b/i.test(text)) { drop(block, "player"); continue; }
    if (text.length <= 160 && LANGUAGE_NAMES.filter(name => text.includes(name)).length >= 4) { drop(block, "language-switch"); continue; }
    if (position < 10 && text.length >= 25) {
      const key = normalized(text);
      if (seen.has(key)) { drop(block, "repeat"); continue; }
      seen.add(key);
    }
  }

  // A comment section's house rules at the end of the text: no reader has comments, so heading and what follows go.
  for (const block of leafBlocks(root)) {
    if (!block.parentNode || !COMMENT_RULES_HEADING.test(flat(block.textContent))) continue;
    if (total - chars.before(block) > TAIL_CHARACTERS) continue;
    let node: Node = block;
    while (node.parentNode && node !== root) {
      while (node.nextSibling) node.nextSibling.remove();
      node = node.parentNode;
    }
    drop(block, "comment-rules");
    break;
  }

  // A consent wall, tracking choice or publisher welcome at the end: heading and everything below go.
  for (const block of leafBlocks(root)) {
    if (!block.parentNode || !CONSENT_WALL_HEADING.test(flat(block.textContent))) continue;
    if (total - chars.before(block) > TAIL_CHARACTERS) continue;
    let node: Node = block;
    while (node.parentNode && node !== root) {
      while (node.nextSibling) node.nextSibling.remove();
      node = node.parentNode;
    }
    drop(block, "consent-wall");
    break;
  }

  // The tag cloud at the foot of a page ("Tags", "注目ワード") and the page navigation below it: heading and everything after go.
  for (const block of [...root.querySelectorAll("h2, h3, h4, h5, h6")]) {
    if (!block.parentNode || !TAG_HEADINGS.some(pattern => pattern.test(flat(block.textContent)))) continue;
    if (total - chars.before(block) > TAIL_CHARACTERS) continue;
    let node: Node = block;
    while (node.parentNode && node !== root) {
      while (node.nextSibling) node.nextSibling.remove();
      node = node.parentNode;
    }
    drop(block, "tag-cloud");
    break;
  }

  // An orphan recommendation heading left without subsequent links or content.
  for (const block of leafBlocks(root)) {
    if (!block.parentNode) continue;
    const text = flat(block.textContent);
    if (!SIDEBAR_HEADINGS.some(pattern => pattern.test(text))) continue;
    const next = block.nextElementSibling;
    if (isDurationOnlyList(next)) {
      next!.remove();
      drop(block, "empty-section-label");
      continue;
    }
    const parent = block.parentElement;
    if (parent && !parent.querySelector("a[href], img, picture, video, iframe") && flat(parent.textContent) === text) {
      drop(parent, "empty-section-label");
    } else if (!block.querySelector("a[href], img, picture, video, iframe") && block.nextElementSibling === null) {
      drop(block, "empty-section-label");
    }
  }

  // Trailing broken "Mentioned in this article" sections that contain only a heading and image(s) without any link.
  for (const section of [...root.querySelectorAll("section, div")]) {
    if (!root.contains(section) || total - chars.before(section) > TAIL_CHARACTERS) continue;
    if (section.querySelector("a[href], video, audio, iframe")) continue;
    const text = flat(section.textContent);
    if (!text || text.length > 80) continue;
    const hasHeading = [...section.querySelectorAll("p, h2, h3, h4, h5, h6")].some(el =>
      /^(?:Mentioned in this article|In diesem Artikel erwähnt|この記事で紹介した[^\n]{0,20})$/i.test(flat(el.textContent)));
    if (hasHeading) drop(section, "empty-section-label");
  }

  // A trailing author heading ("この記事の著者", "About the author", ...) whose sibling holds no text (only an avatar image or nothing).
  for (const heading of [...root.querySelectorAll("h2, h3, h4")]) {
    if (!root.contains(heading)) continue;
    if (total - chars.before(heading) > TAIL_CHARACTERS) continue;
    if (!/^(?:この記事の著者|著者情報|執筆者|About the author|Über (?:den|die) Autor(?:in)?)\s*[:：]?$/i.test(flat(heading.textContent))) continue;
    const next = heading.nextElementSibling;
    if (!next) {
      drop(heading, "author-bio");
      continue;
    }
    if (flat(next.textContent) === "" && !next.querySelector("video, audio, iframe, p a[href]")) {
      drop(next, "author-bio");
      drop(heading, "author-bio");
    }
  }

  // Empty nested slots are structural evidence: the next story paragraph is outside this ad container.
  // Do not infer an empty ad from a standalone heading followed by text (which may itself be sponsored).
  for (const container of [...root.querySelectorAll("div, aside, section, p")]) {
    if (!root.contains(container)) continue;
    const text = flat(container.textContent);
    const product = PRODUCT_LABEL.test(text);
    if (!product && !AD_LABEL.test(text)) continue;
    if (container.querySelector("img, picture, iframe, video, audio, a[href], object, embed")) continue;
    const emptySlot = container.querySelector("div:empty, ins:empty");
    // Readability may remove the empty slot, leaving only its enclosing block and label paragraph.
    const isolated = container.matches("div, aside, section") && container.querySelector("p") &&
      (product || AD_SLOT_LABEL.test(text));
    const standaloneBox = container.matches("aside, section") && AD_SLOT_LABEL.test(text) && !product;
    const next = container.nextElementSibling;
    const nextHasMedia = next && (next.matches("img, picture, iframe, video, audio, a[href]") ||
      next.querySelector("img, picture, iframe, video, audio, a[href]"));
    if (emptySlot || standaloneBox || (isolated && !nextHasMedia)) drop(container, product ? "empty-product-label" : "empty-ad-label");
  }

  // Orphaned newsletter signup boxes and registration promo boxes in the second half.
  if (total > 0) {
    const SIGNUP_PROMO_RE = /(?:register as a new user|sign up (?:to|for|now to) (?:use|get|unlock)|what you can do with signing up|create (?:a )?free account to|als neue[rn]? Nutzer(?:in)? registrieren|jetzt kostenlos registrieren|vorteile (?:einer|der) Registrierung|konto erstellen und|新規登録して|会員登録して|アカウントを作成して|登録するとできること)/iu;
    for (const box of [...root.querySelectorAll("section, aside, div")]) {
      if (!box.parentNode || box.querySelector("article, main, img, picture, video, audio, iframe")) continue;
      const text = flat(box.textContent);
      if (text === "" || chars.before(box) / total < 0.5) continue;
      if (text.length <= 400 && box.querySelectorAll("p, h2, h3, h4").length >= 2 && BOILERPLATE_NEWSLETTER.some(pattern => pattern.test(text))) {
        drop(box, "newsletter-box");
        continue;
      }
      if (text.length <= 360 && (box.querySelector("ul, ol") || box.querySelectorAll("p, h2, h3, h4").length >= 2) && SIGNUP_PROMO_RE.test(text)) {
        drop(box, "signup-promo");
      }
    }
  }

  // Ad / recommendation custom elements (Web Components / Angular) without prose or article wrappers.
  const AD_CUSTOM_TAG_RE = /(?:^|-)(?:advertisement|advert|ad-slot|outbrain|taboola)(?:$|-)/i;
  const RELATED_CUSTOM_TAG_RE = /(?:^|-)related-content(?:-|$)/i;
  for (const el of [...root.querySelectorAll("*")]) {
    if (!root.contains(el)) continue;
    const tag = el.tagName.toLowerCase();
    if (!tag.includes("-")) continue;
    if (el.querySelector("article, main")) continue;
    if ([...el.querySelectorAll("p")].some(p => flat(p.textContent).length >= 200)) continue;
    const text = flat(el.textContent);
    if (AD_CUSTOM_TAG_RE.test(tag) && text.length <= 200) {
      drop(el, "ad-component");
      continue;
    }
    if (RELATED_CUSTOM_TAG_RE.test(tag) && text.length <= 80 && !el.querySelector("a[href], img, picture, video, audio, iframe")) {
      drop(el, "orphan-heading");
    }
  }

  // Orphaned recommendation headings in the second half (left behind when an embed/related-links widget was empty).
  if (total > 0) {
    for (const block of [...root.querySelectorAll("p, h2, h3, h4")]) {
      if (!block.parentNode || block.querySelector("img, picture, video, audio, iframe, a[href]")) continue;
      const text = flat(block.textContent);
      if (!text || chars.before(block) / total < 0.5 || !BOILERPLATE_ORPHAN_HEADINGS.some(p => p.test(text))) continue;
      let after: Element | null = block.nextElementSibling;
      while (after?.tagName === "HR") after = after.nextElementSibling;
      const hasList = after && (after.matches("ul, ol") || Boolean(after.querySelector("ul, ol, a[href]")) && flat(after.textContent).length < 240 && !after.matches("h1, h2, h3, h4, h5, h6, p"));
      if (hasList) continue;
      const prev = block.previousElementSibling;
      const next = block.nextElementSibling;
      if (prev?.tagName === "HR") prev.remove();
      if (next?.tagName === "HR") next.remove();
      drop(block, "orphan-heading");
    }
  }

  // Trailing comment-section headings with no text or media following anywhere after them.
  for (const heading of [...root.querySelectorAll("h2, h3, h4")]) {
    if (!root.contains(heading) || total - chars.before(heading) > TAIL_CHARACTERS) continue;
    if (!/^(?:Comments?|Kommentare?|コメント)\s*[:：]?$/i.test(flat(heading.textContent))) continue;
    const afterRange = root.ownerDocument.createRange();
    afterRange.setStartAfter(heading);
    afterRange.setEndAfter(root.lastChild ?? heading);
    if (flat(afterRange.toString()) !== "") continue;
    const fragment = afterRange.cloneContents();
    if (fragment.querySelector("img, picture, video, audio, iframe, table, pre, ul, ol")) continue;
    drop(heading, "orphan-heading");
  }

  for (const details of [...root.querySelectorAll("details")]) {
    if (!root.contains(details)) continue;
    const hasBody = [...details.childNodes].some((node) => {
      if (node.nodeType === 1 && (node as Element).tagName === "SUMMARY") return false;
      if (node.nodeType === 3) return flat(node.textContent) !== "";
      if (node.nodeType === 1) {
        const el = node as Element;
        return flat(el.textContent) !== "" || Boolean(el.querySelector("img, picture, video, audio, iframe, table, pre, hr"));
      }
      return false;
    });
    if (!hasBody) drop(details, "empty-details");
  }

  // Trailing bare tag or labelled taxonomy rows (`<p><a rel="tag">Cocoa</a> <a rel="tag">iOS</a></p>`, `<p>Kategorien: <a>...</a></p>`).
  const TAXONOMY_PREFIX_RE = /^(?:Kategorien?|Schlagwörter|Themen|Tags?|Categories|Category|Topics?|カテゴリー?|タグ)\s*[:：][\s,|·•/–—#:-]*$/i;
  for (const block of [...root.querySelectorAll("p, div")]) {
    if (!root.contains(block) || total - chars.before(block) > TAIL_CHARACTERS) continue;
    if (block.querySelector("p, div, ul, ol, h1, h2, h3, h4, h5, h6, table, blockquote, img, picture, video, audio, iframe")) continue;
    const tagLinks = [...block.querySelectorAll("a[rel~='tag'], a[rel~='category']")];
    if (tagLinks.length === 0 || tagLinks.length !== block.querySelectorAll("a").length) continue;
    let rest = flat(block.textContent);
    for (const link of tagLinks) rest = rest.replace(flat(link.textContent), "");
    const bareRow = tagLinks.length >= 2 && /^[\s,|·•/–—#:-]*$/.test(rest);
    const labelledRow = TAXONOMY_PREFIX_RE.test(rest.trim());
    if (bareRow || labelledRow) {
      const prev = block.previousElementSibling;
      drop(block, "topic-list");
      if (prev?.tagName === "HR" && prev.parentNode) {
        let hasAfter = false;
        for (let sib = prev.nextElementSibling; sib; sib = sib.nextElementSibling) {
          if (flat(sib.textContent) !== "" || sib.querySelector("img, picture, video, audio, iframe")) {
            hasAfter = true;
            break;
          }
        }
        if (!hasAfter) {
          prev.remove();
          chars.invalidate();
        }
      }
    }
  }

  // An ad label whose ad is not there (a script fills it): sponsored content itself stays, the label above nothing goes.
  const labelled = leafBlocks(root);
  labelled.forEach((block, index) => {
    if (!block.parentNode || !AD_LABEL.test(flat(block.textContent)) || block.querySelector("img, iframe, a")) return;
    const sibling = block.nextElementSibling;
    if (sibling && (sibling.matches("img, iframe, video, picture, figure, a") || sibling.querySelector("img, iframe, video, picture, a"))) return;
    const next = labelled.slice(index + 1).find(other => other.parentNode && flat(other.textContent));
    if (!next || /^H[1-6]$/.test(next.tagName) || AD_LABEL.test(flat(next.textContent))) drop(block, "empty-ad-label");
  });

  // Consent placeholders of embedded third-party content: only the neighbours of a known anchor phrase go.
  // A single block may hold the whole notice (up to 800 chars) when both an anchor and a companion phrase match;
  // if it also carries a known video or social link, keep that as a marked media card.
  const blocks = leafBlocks(root);
  blocks.forEach((block, index) => {
    if (!block.parentNode) return;
    const blockText = flat(block.textContent);
    const hasAnchor = CONSENT_ANCHORS.some(pattern => pattern.test(blockText));
    if (!hasAnchor) return;
    if (blockText.length > 800) return;
    if (blockText.length > 400 && !CONSENT_COMPANIONS.some(pattern => pattern.test(blockText))) return;

    const matched: Element[] = [block];
    for (const next of blocks.slice(index + 1, index + 7)) {
      const text = flat(next.textContent);
      if (!next.parentNode || text.length > 220) break;
      if (CONSENT_ANCHORS.some(pattern => pattern.test(text)) || CONSENT_COMPANIONS.some(pattern => pattern.test(text))) {
        matched.push(next);
      }
    }

    let media: { url: string; name: string; kind: string; source: string } | null = null;
    for (const element of matched) {
      for (const link of element.querySelectorAll("a[href]")) {
        const href = link.getAttribute("href") ?? "";
        const video = embedTarget(href);
        if (video) { media = { url: video.url, name: video.name, kind: "video", source: video.name }; break; }
        const post = socialFrameTarget(href);
        if (post) { media = { url: post.url, name: post.platform.name, kind: post.platform.kind, source: post.platform.name }; break; }
      }
      if (media) break;
    }

    if (media) {
      const replacement = linkParagraph(block.ownerDocument, media.url, media.name);
      const anchor = replacement.querySelector("a");
      if (anchor) {
        anchor.setAttribute("data-media", media.kind);
        anchor.setAttribute("data-source", media.source);
      }
      block.replaceWith(replacement);
      stats["consent-placeholder"] = (stats["consent-placeholder"] ?? 0) + 1;
      changed = true;
      for (const rest of matched.slice(1)) drop(rest, "consent-placeholder");
    } else {
      for (const item of matched) drop(item, "consent-placeholder");
    }
  });
  // Last, so that orphan headings with surrounding <hr> are handled before boilerplate removes bare headings.
  if (boilerplate.apply(root, stats)) { chars.invalidate(); changed = true; }
  // Remove non-functional interactive forms after boilerplate's newsletterBoxes has inspected them.
  for (const form of [...root.querySelectorAll("form")]) {
    if (!root.contains(form) || form.querySelector("article, main")) continue;
    if ([...form.querySelectorAll("p")].some(p => flat(p.textContent).length >= 200)) continue;
    drop(form, "form");
  }
  // Re-check empty trailing comment headings (including sub-headings like "Top-Kommentare") left after forms/widgets are gone.
  for (const heading of [...root.querySelectorAll("h2, h3, h4")]) {
    if (!root.contains(heading) || total - chars.before(heading) > TAIL_CHARACTERS) continue;
    if (!/^(?:Comments?|Top[- ]Comments?|Kommentare?|Top[- ]Kommentare?|コメント|トップコメント)\s*[:：]?$/i.test(flat(heading.textContent))) continue;
    const afterRange = root.ownerDocument.createRange();
    afterRange.setStartAfter(heading);
    afterRange.setEndAfter(root.lastChild ?? heading);
    const afterText = flat(afterRange.toString());
    if (afterText !== "" && !/^(?:Comments?|Top[- ]Comments?|Kommentare?|Top[- ]Kommentare?|コメント|トップコメント)\s*[:：]?$/i.test(afterText)) continue;
    const fragment = afterRange.cloneContents();
    if (fragment.querySelector("img, picture, video, audio, iframe, table, pre, ul, ol")) continue;
    drop(heading, "orphan-heading");
  }
  if (markVideoTeasers(root, title, stats)) changed = true;
  for (const anchor of [...root.querySelectorAll("a[href]")]) {
    if (!root.contains(anchor)) continue;
    if (flat(anchor.textContent) === "" && !anchor.querySelector("img, picture, svg, video, audio, iframe")) {
      const parent = anchor.parentNode;
      anchor.remove();
      pruneEmpty(parent);
      changed = true;
    }
  }
  for (const paragraph of [...root.querySelectorAll("p")]) {
    if (!root.contains(paragraph)) continue;
    if (flat(paragraph.textContent) === "" && !paragraph.querySelector("img, picture, svg, video, audio, iframe, a[href], hr")) {
      const parent = paragraph.parentNode;
      paragraph.remove();
      pruneEmpty(parent);
      changed = true;
    }
  }
  return changed;
}

const PRESENTATIONAL_TAGS = new Set(["FONT", "BIG", "SMALL", "CENTER", "TT", "U", "STRIKE", "S", "BASEFONT", "BLINK", "NOBR", "SPAN", "MARK", "PICTURE"]);
const PRESENTATIONAL_ATTRIBUTES = ["style", "class", "color", "face", "size", "bgcolor", "align", "valign", "border", "cellpadding",
  "cellspacing", "background", "hspace", "vspace", "nowrap"];
const SIZED_TAGS = new Set(["IMG", "VIDEO", "CANVAS", "IFRAME", "EMBED", "OBJECT"]);
// Tracking and scripting hooks no client uses. Lazy-load sources stay: they may be an image's only address.
const LAZY_SOURCES = new Set(["data-src", "data-srcset", "data-lazy-src", "data-original"]);
// The marks a reader card is made from. Extraction sets them, and the reader's own pass must not take them away again.
const MEDIA_MARKS = new Set(["data-media", "data-source"]);
const INERT_ATTRIBUTES = new Set(["role", "tabindex", "itemprop", "itemscope", "itemtype", "itemid", "draggable", "contenteditable"]);

function isInertAttribute(name: string): boolean {
  if (LAZY_SOURCES.has(name) || MEDIA_MARKS.has(name)) return false;
  return name.startsWith("data-") || name.startsWith("aria-") || name.startsWith("on") || INERT_ATTRIBUTES.has(name);
}
const EMPHASIS_EXEMPT = "h1, h2, h3, h4, h5, h6, th, strong, b";

function wrapChildren(element: Element, tag: "strong" | "em"): void {
  const wrapper = element.ownerDocument.createElement(tag);
  while (element.firstChild) wrapper.append(element.firstChild);
  element.append(wrapper);
}

/**
 * Typography belongs to the client: fonts, sizes, colours, alignment and classes are removed so that only
 * structure (headings, paragraphs, lists, quotes, tables, links, images) and emphasis (bold, italic) are left.
 * Emphasis that was only a style (`font-weight: bold` on a span) is kept as strong or em.
 */
function removeTypography(root: DocumentFragment, stats: NoiseStats): boolean {
  let changed = false;
  const comments: Node[] = [];
  const commentWalker = root.ownerDocument.createTreeWalker(root, 128);
  for (let node = commentWalker.nextNode(); node; node = commentWalker.nextNode()) comments.push(node);
  for (const node of comments) {
    node.parentNode?.removeChild(node);
    changed = true;
  }
  root.querySelectorAll("script, noscript, template, style, link[rel~='stylesheet'], picture > source").forEach(node => { node.remove(); changed = true; });
  const targets = new Set([...root.querySelectorAll("a[href^='#']")].map(anchor => (anchor.getAttribute("href") ?? "").slice(1)));
  for (const element of [...root.querySelectorAll("*")]) {
    const style = element.getAttribute("style") ?? "";
    const bold = /font-weight\s*:\s*(bold|bolder|[6-9]00)\b/i.test(style);
    const italic = /font-style\s*:\s*(italic|oblique)\b/i.test(style);
    const plain = !element.matches(EMPHASIS_EXEMPT) && !element.closest(EMPHASIS_EXEMPT) && flat(element.textContent) !== "";
    for (const name of PRESENTATIONAL_ATTRIBUTES) {
      if (element.hasAttribute(name)) { element.removeAttribute(name); changed = true; }
    }
    for (const name of element.getAttributeNames()) {
      if (isInertAttribute(name)) { element.removeAttribute(name); changed = true; }
    }
    if (!SIZED_TAGS.has(element.tagName)) {
      for (const name of ["width", "height"]) {
        if (element.hasAttribute(name)) { element.removeAttribute(name); changed = true; }
      }
    }
    if (plain && bold) wrapChildren(element, "strong");
    if (plain && italic && !element.closest("em, i")) wrapChildren(element, "em");
    const anchorTarget = element.id && targets.has(element.id);
    if (element.id && !anchorTarget) { element.removeAttribute("id"); changed = true; }
    if (element.tagName === "A" && element.hasAttribute("name") && !targets.has(element.getAttribute("name") ?? "")) { element.removeAttribute("name"); changed = true; }
    if (PRESENTATIONAL_TAGS.has(element.tagName) && !anchorTarget) {
      element.replaceWith(...element.childNodes);
      changed = true;
    }
  }
  if (changed) stats["typography"] = (stats["typography"] ?? 0) + 1;
  return changed;
}

function serialize(root: DocumentFragment): string {
  const holder = root.ownerDocument.createElement("div");
  holder.append(root);
  return holder.innerHTML;
}

/** The article HTML as a reader should show it. Unchanged input is returned as is. */
export function cleanReaderHtml(html: string, title?: string | null, stats: NoiseStats = {}, author?: string | null, url?: string | null): string {
  if (!html) return html;
  const root = JSDOM.fragment(html);
  const videoPage = cleanVideoPage(root, url, title, stats);
  const redditPost = cleanRedditPost(root, stats);
  const hackerNewsPost = cleanHackerNewsPost(root, stats);
  const lazy = lazyImages.apply(root, stats);
  const images = resolveCustomImages(root, stats);
  const duplicates = collapseAdjacentImages(root, stats);
  const variants = collapseImageVariants(root, stats);
  const embeds = resolveEmbeds(root, stats);
  const noise = removeReaderNoise(root, title, stats, author, url);
  const typography = removeTypography(root, stats);
  return videoPage || redditPost || hackerNewsPost || lazy || images || duplicates || variants || embeds || noise || typography ? serialize(root) : html;
}

/**
 * Some publishers wrap a picture in their own element and let a script fill the image: `<a-img src="/imgs/…">`
 * around an `<img>` that only holds a grey placeholder. Without the script no reader would ever show the picture, so
 * the wrapper's address takes the placeholder's place and the wrapper, which means nothing outside the page, goes.
 */
const UNSUPPORTED_IMG_EXT = /\.(?:jxl|heic|heif)(?:[?#]|$)/i;
const SUPPORTED_SOURCE_MIME = /^image\/(?:webp|png|jpeg|jpg|gif|avif)$/i;

function pickPictureFallback(picture: Element): string | null {
  const sources = [...picture.querySelectorAll("source[srcset]")];
  const rank = (source: Element): number => {
    const type = (source.getAttribute("type") ?? "").trim().toLowerCase();
    if (type && !SUPPORTED_SOURCE_MIME.test(type)) return -1;
    let score = 0;
    if (!source.hasAttribute("media")) score += 100;
    if (type === "image/webp") score += 40;
    else if (type === "image/png" || type === "image/jpeg" || type === "image/jpg") score += 30;
    else if (type === "image/avif") score += 20;
    else if (!type) score += 10;
    return score;
  };
  const ordered = sources
    .map((source) => ({ source, score: rank(source) }))
    .filter((entry) => entry.score >= 0)
    .sort((a, b) => b.score - a.score);
  for (const { source } of ordered) {
    const candidates = (source.getAttribute("srcset") ?? "")
      .split(",")
      .map((part) => part.trim().split(/\s+/)[0] ?? "")
      .filter((url) => url && !/^data:/i.test(url) && !UNSUPPORTED_IMG_EXT.test(url));
    const best = candidates[candidates.length - 1];
    if (best) return best;
  }
  return null;
}

function resolveCustomImages(root: DocumentFragment, stats: NoiseStats): boolean {
  let changed = false;
  for (const wrapper of [...root.querySelectorAll("a-img")]) {
    const source = (wrapper.getAttribute("src") ?? "").trim();
    if (source && !/^data:/i.test(source)) {
      let image = wrapper.querySelector("img");
      if (!image) {
        image = wrapper.ownerDocument.createElement("img");
        image.setAttribute("alt", wrapper.getAttribute("alt") ?? "");
        wrapper.append(image);
      }
      const current = (image.getAttribute("src") ?? "").trim();
      if (!current || /^data:/i.test(current)) image.setAttribute("src", source);
    }
    wrapper.replaceWith(...wrapper.childNodes);
    changed = true;
  }
  for (const picture of [...root.querySelectorAll("picture")]) {
    const image = picture.querySelector("img");
    if (!image) continue;
    const current = (image.getAttribute("src") ?? "").trim();
    const missingOrData = !current || /^data:/i.test(current);
    const unsupported = UNSUPPORTED_IMG_EXT.test(current);
    if (!missingOrData && !unsupported) continue;
    let fallback = pickPictureFallback(picture);
    if (!fallback && missingOrData) {
      for (const source of picture.querySelectorAll("source[srcset]")) {
        const candidate = (source.getAttribute("srcset") ?? "").split(",")[0]?.trim().split(/\s+/)[0] ?? "";
        if (candidate && !/^data:/i.test(candidate)) {
          fallback = candidate;
          break;
        }
      }
    }
    if (fallback) {
      image.setAttribute("src", fallback);
      if (UNSUPPORTED_IMG_EXT.test(image.getAttribute("srcset") ?? "")) image.removeAttribute("srcset");
      changed = true;
    }
  }
  if (changed) stats["custom-image"] = (stats["custom-image"] ?? 0) + 1;
  return changed;
}

/**
 * Publishers put one badge in two colour schemes into a link (`<a><img alt="X"><img alt="X"></a>`) and let their
 * stylesheet show one of them. A reader has no such stylesheet, so both stand there at full size. Images that carry
 * the same label inside one link and no other text are variants of one thing: the link keeps its label as text, or,
 * without a label, its first image. The call to action itself stays.
 */
function collapseImageVariants(root: DocumentFragment, stats: NoiseStats): boolean {
  let changed = false;
  for (const anchor of [...root.querySelectorAll("a")]) {
    const images = [...anchor.querySelectorAll("img")];
    if (images.length < 2 || flat(anchor.textContent) !== "") continue;
    const labels = new Set(images.map(image => flat(image.getAttribute("alt"))));
    if (labels.size !== 1) continue;
    const [label] = labels;
    if (label) anchor.replaceChildren(anchor.ownerDocument.createTextNode(label));
    else images.slice(1).forEach(image => image.remove());
    stats["image-variants"] = (stats["image-variants"] ?? 0) + 1;
    changed = true;
  }
  return changed;
}

/** Responsive copies may be separate images whose CSS normally hides one. Only exact adjacent copies go;
 * text, other media, different links, captions and responsive sources keep images distinct. */
function collapseAdjacentImages(root: DocumentFragment, stats: NoiseStats): boolean {
  const walker = root.ownerDocument.createTreeWalker(root, 1 | 4);
  let previous: string | null = null;
  const duplicates: Element[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === 3) {
      if (flat(node.textContent)) previous = null;
      continue;
    }
    const element = node as Element;
    if (element.matches("video, audio, iframe, object, embed, hr")) previous = null;
    if (element.tagName !== "IMG") continue;
    const src = flat(element.getAttribute("data-src") || element.getAttribute("data-lazy-src") ||
      element.getAttribute("data-original") || element.getAttribute("src"));
    if (!src || /^(data|blob):/i.test(src)) { previous = null; continue; }
    const picture = element.closest("picture");
    const key = JSON.stringify([src, element.getAttribute("srcset"), element.getAttribute("data-srcset"),
      element.getAttribute("alt"), element.getAttribute("title"), element.closest("a")?.getAttribute("href"),
      [...(picture?.querySelectorAll("source") ?? [])].map(source =>
        [source.getAttribute("srcset"), source.getAttribute("media"), source.getAttribute("type")])]);
    if (previous === key) duplicates.push(picture?.querySelectorAll("img").length === 1 ? picture : element);
    else previous = key;
  }
  for (const duplicate of duplicates) {
    const parent = duplicate.parentNode;
    duplicate.remove();
    pruneEmpty(parent);
    stats["duplicate-image"] = (stats["duplicate-image"] ?? 0) + 1;
  }
  return duplicates.length > 0;
}

/** The notice that a text carries affiliate links: it belongs to the page, not to the story, so a lead and a summary leave it out. */
const DISCLOSURE_PATTERNS: RegExp[] = [
  /^※?\s*(本ページ|当サイト|この記事|本記事)[^。\n]{0,40}(アフィリエイト|広告|プロモーション)/,
  /^(This (post|article|page) (contains|includes) (some )?affiliate links|Dieser (Beitrag|Artikel) enthält (Affiliate|Werbe)[- ]?links?)/i,
];

/** What a text field holds when a feed generator printed an empty value. */
const PLACEHOLDER = /^(none|null|undefined|nan|n\/a|\(null\)|\[object Object\])$/i;

const CREDIT_PATTERNS: RegExp[] = [
  /^(©|\(c\)\s|copyright\b)/i,
  /^[([]?(Bild|Foto|Fotos|Bildquelle|Bildrechte|Bildnachweis|Titelbild|Beitragsbild|Photo|Image|Credits?|Grafik|Illustration|Source|Quelle)[)\]]?\s*[:/|]/i,
  /^(?:Image|Photo)\s+source\s*[,:]/i,
  /^صدر الصورة\s*[،,:]/,
  /\|\s*(Image|Photo|Foto|Bild|Credit)s?\s*:/i,
  /\(\s*(Bildquelle|Bildrechte|Foto|Bild|Photo|Image|Credit|Quelle)\s*:[^)]{1,60}\)\s*\.?$/i,
  /\bBildrechte:\s*(Bildrechte:\s*)?[^.]{1,60}$/i,
  /©[^\n]{1,40}$/,
  /\/\s*(Getty Images|Reuters|AP|AFP|AFP-JIJI|Kyodo|Jiji(?: Press)?|dpa|Imago)\s*$/i,
  /\bvia (REUTERS|Reuters|AP|AFP|AFP-JIJI|Kyodo|Jiji(?: Press)?|dpa|Getty Images|Imagen)\s*$/,
  /^Quelle:?\s*\S{0,40}$/i,
  /^(?:Symbolbild|Archivbild)(?:\s*[-–—:]\s*[^.!?\n]{1,40})?$/i,
  /^[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){1,3}\s+for\s+[\p{Lu}][\p{L}\p{N}.'’ -]{1,35}$/u,
  /^[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){0,3}\s*\/\s*(?:Getty Images|Shutterstock|Reuters|AP|AFP|AFP-JIJI|Kyodo|Jiji(?: Press)?|dpa|Imago|Alamy|Unsplash|iStock)\s*$/iu,
  /^(?:by|By)\s+[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){1,3}\s+Illustration\s+by\s+[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){0,3}\s*\/\s*[\p{Lu}][\p{L}\p{N}.'&-]{1,20}(?:\s+[\p{Lu}][\p{L}\p{N}.'&-]{1,20}){0,2}$/u,
  /\b(?:Bildquelle|Bildnachweis|Fotoquelle|Photo credit|Image credit)\s*:\s*[^.!?\n]{2,60}$/i,
];
const HEAD_META_PATTERNS: RegExp[] = [
  /^(Stand|Aktualisiert|Zuletzt aktualisiert|Ver(ö|oe)ffentlicht|Updated|Published|Posted)\b.{0,40}\d/i,
  /^公開日時\s*[:：]\s*\d{4}[/年-]\d{1,2}[/月-]\d{1,2}/,
  /^von\s+.{2,40}\s[I|]\s+\d{1,2}\.\d{1,2}\.\d{2,4}/i,
  /^(\d{1,2}\.\s?\d{1,2}\.\s?\d{2,4}|[A-Z][a-z]{2,8}\.? \d{1,2}, \d{4})([,\s•·|-]+\d{1,2}[:.]\d{2}( Uhr)?)?$/,
  /^\p{L}[\p{L}\p{N} .&-]{0,30}\s(\d{1,2}\.\s?\d{1,2}\.\s?\d{2,4}|[A-Z][a-z]{2,8}\.? \d{1,2}, \d{4})([,\s•·|-]+\d{1,2}[:.]\d{2}( Uhr)?)?$/u,
  /^(Kommentare|Kommentieren|Comments|Teilen|Share|Drucken|Print|Merken|Vorlesen)$/i,
  /^(Schlagw(ö|oe)rter|Schlagworte|Tags?|Keywords|Themen)\s*:?\s+[^.!?]{0,160}$/i,
  /^(?:table\s+of\s+contents|inhaltsverzeichnis|目次)\s*[:：]?$/i,
  /^Audio\s+will\s+be\s+available\s+later\s+today\.?$/i,
  /^[\p{Lu}][\p{L}\p{N}/+-]*(?:\s+[\p{L}\p{N}/+-]+){0,2}(?:\s*,\s*[\p{Lu}][\p{L}\p{N}/+-]*(?:\s+[\p{L}\p{N}/+-]+){0,2}){1,5}$/u,
  /^[^\n]{0,40}バックナンバー\s+最新号を読む/,
  /^\d{1,3}分で読める$/,
  /^\d{1,3}分で読め(?:る|ます)\s+(?:公開日時|更新日時|投稿日時|配信日時)\s*[:：]\s*\d{4}/u,
  /^\[[A-Za-z0-9 ._-]{2,24}\]$/,
];
const AD_PATTERNS: RegExp[] = [
  /^(Anzeige|Werbung|Advertisement|Advertorial|Sponsored|Gesponsert|Promoted)\s*:?$/i,
  /\b(affiliate|partner)[- ]?links?\b/i,
  /\bwe (may|might) (receive|earn) a commission\b/i,
  /^FTC:/i,
  /\bClick Here to Buy\b/i,
  /^Hurry,/i,
  /^Worth checking out on Amazon/i,
  /\bProvision\b.{0,60}\b(Links?|Einkäufe|Käufe)\b/i,
];
const SOCIAL_NETWORKS = ["Facebook", "Instagram", "Reddit", "Threads", "Twitter", "Mastodon", "YouTube", "TikTok", "Google News", "Flipboard", "WhatsApp", "LinkedIn"];
const CALL_TO_ACTION_PATTERNS: RegExp[] = [
  /\b(bevorzugte[nr]?\s+(Google-)?Quelle|bei Google bevorzugen|preferred source)\b/i,
  /\bWo du uns folgen kannst\b/i,
  /^Folge[nt]? uns\b/i,
  /\bFolge uns auch auf\b/i,
  /\bUns auf Google folgen\b/i,
  /\bfollow us\b/i,
  /\bFügt uns doch bei Google\b/i,
  /\bAuf dem Laufenden bleiben\?/i,
  /\bNewsletter\b.{0,240}\b(Anmeldung|anmelden|abonnier\w*|subscribe)\b/i,
  /\b(subscribe|abonnier\w+)\b.{0,60}\b(newsletter|YouTube|channel|Kanal)\b/i,
  /\bBy subscribing\b/i,
  /^SUBSCRIBE NOW$/i,
  /^Hier geht'?s zur Anmeldung!?$/i,
  /^★.+★$/,
];
const COMMENT_PATTERNS: RegExp[] = [
  /\b(let us know|tell us) .{0,40}in the comments\b/i,
  /\bNur angemeldete Benutzer können kommentieren\b/i,
];
const AD_LABEL = /^(Anzeige|Werbung|Advertisement|Advertising|Advertorial|Ads?|Sponsored( content| post)?|Paid (content|post)|Buy\s+PR|Special\s*PR|Gesponsert|Promoted|広告|広告掲載|スポンサー(?:記事|コンテンツ)?|宣伝|PR)\s*[:：]?$/i;
const AD_SLOT_LABEL = /^(Anzeige|Werbung|Advertisement|Advertising|Ads?|広告|広告掲載|宣伝)\s*[:：]?$/i;
const PRODUCT_LABEL = /^(Produkthinweis|Produktempfehlung|Product (notice|recommendation)|商品紹介|商品案内|製品紹介)\s*[:：]?$/i;
const COMMENT_RULES_HEADING = /^(Regeln für Kommentare|Kommentarregeln|Kommentar-Richtlinien|Community[- ]Richtlinien|(Comment(ing)?|Community|Discussion|House) (rules|guidelines|policy|policies)|Rules for comments|Commenting rules)\s*:?$/i;
const CONSENT_WALL_HEADING = /^(?:Weiter mit Werbung|Mit Werbung weitersurfen|Weiterlesen mit Werbung|Zustimmen und weiter(?:lesen)?|Zustimmung erforderlich|Willkommen bei [^.!?]{2,40}!?|Einwilligung zu (?:Cookies|Tracking|Datenverarbeitung)|Cookie[- ]Einstellungen|Datenschutzoptionen|Continue with (?:ads|advertising|personalized advertising)|(?:Accept|Agree) and continue|Welcome to [^.!?]{2,40}!?|Cookie (?:and|&) (?:privacy|tracking) settings|Privacy (?:and|&) cookie policy|広告(?:付き|に同意して)で?続ける|同意して(?:続ける|進む)|.+へようこそ!?|Cookie(?:と|および)プライバシーの?設定)\s*:?$/i;
const TAG_LABEL = /^(Schlagw(ö|oe)rter|Schlagworte|Tags?|Keywords|Themen|Topics)\s*:?$/i;
const VIDEO_CARD = /^\d{1,2}:\d{2}(:\d{2})?(?=\D)\s*\S/;
const SECTION_LABEL = /^(Auch interessant|Das könnte (dich|Sie|euch) (auch )?interessieren|Mehr zum Thema|Lesen Sie auch|Lies auch|Lest auch|Aktuelle News|Top-Artikel|Weitere (Artikel|Meldungen|News)|Popular Stories|Related (Stories|Articles|Posts|Reading)|More (Stories|from)|Top Stories|Meistgelesen|Topaktuell|Regeln für Kommentare|Kommentare|Comments?|下に関連記事が続きます|あなたにおすすめ)\b\s*:?/i;

const MIN_KEPT_CHARACTERS = 150;
const HEAD_BLOCKS = 6;
const TAIL_CHARACTERS = 1500;
const TAIL_CUT_FROM = 0.6;

function matchesAny(text: string, patterns: RegExp[]): boolean {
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
  const LEADING_KICKER_ONLY = /^(?:Hintergrund|Marktbericht|Analyse|Kommentar|Interview|Gastbeitrag|Einordnung|Faktencheck|Presseschau|science|politics|economy|tech|opinion|analysis|review|news|offbeat|解説|分析|特集|速報)$/iu;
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

const SNIPPET_LINE_PATTERNS: RegExp[] = [
  /^(Der|Die|Das) Beitrag .+ (erschien|wurde) zuerst\b.*$/i,
  /^(?:The|This) (?:post|article) .+ (?:first appeared|appeared first) on\b.*$/i,
  /^This article, ".+" first appeared on\b.*$/i,
  /^.{3,200}\s+was originally published in\s+.{2,80}\s+on Medium(?:, where people are continuing the conversation[^\n]*)?\.?$/i,
  /^Discuss this article in our forums\.?$/i,
  /^Read (the )?full story( here| at .+)?\.?$/i,
  /^Zum Beitrag:.*$/i,
  /^(more…|more\.\.\.|Mehr|Weiterlesen|Read more)$/i,
  /^(Related Roundup|Related Forum|Tags?|Buyer's Guide):.*$/i,
  /^★.+★$/,
  /^Wo du uns folgen kannst:.*$/i,
  /^Auf dem Laufenden bleiben\?$/i,
  /^Fügt uns doch bei Google.*$/i,
  PLACEHOLDER,
  // The date a content system prints under the title: "Wed, 10/28/2026 - 15:00".
  /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun),?\s+\d{1,2}\/\d{1,2}\/\d{4}\s*[-–]\s*\d{1,2}:\d{2}$/i,
  ...DISCLOSURE_PATTERNS,
];
const SNIPPET_INLINE_PATTERNS: RegExp[] = [
  /\s*(Der|Die|Das) Beitrag [^\n]+? (erschien|wurde) zuerst (auf|bei|beim) [^\n]*?\.(?=\s|$)(\s*(Folge uns auch auf|Über unseren Newsletter)[^\n]*?\.(?=\s|$))*/gi,
  /\s*Über unseren Newsletter [^\n]*?\.(?=\s|$)/gi,
  /\s*(?:The|This) (?:post|article) [^\n]+? (?:first appeared|appeared first) on [^\n.]+(?:\.(?=\s|$)|(?=\n|$))/gi,
  /\s*[^\n]{3,200}\s+was originally published in\s+[^\n]{2,80}\s+on Medium(?:, where people are continuing the conversation[^\n.]*)?(?:\.(?=\s|$)|(?=\n|$))/gi,
  /^[–—-]\s*:\s*[^\n]{2,80}?(?:Unsplash|Pixabay|Pexels|Wikimedia|CC[- ]?BY[^\n]{0,20})\s*(?=\p{Lu})/iu,
  // Raw or escaped iframe embed blocks and trailing "Download Embed" leftovers from audio players.
  /\s*(?:Download\s+)?(?:Embed\s*)?(?:<iframe\b[^>]*>(?:[\s\S]*?<\/iframe>)?|&lt;iframe\b[\s\S]*?&lt;\/iframe&gt;)/gi,
  /\s*Download\s+Embed(?=\s|$)/gi,
  // Newsletter intros at the start of a summary or lead (EN/DE).
  /^(?:Good\s+(?:morning|afternoon|evening)\.\s+)?You['’]re\s+reading\s+(?:the\s+)?[^.!?\n]{2,60}\s+newsletter\.\s*(?:[^.!?\n]{0,200}\b(?:inbox|podcast|subscribe|sign\s+up|start\s+your\s+day)[^.!?\n]*\.\s*)*/i,
  /^Stay\s+up\s+to\s+date\s+with\s+our\s+[^.!?\n]{2,60}\s+newsletter(?:,\s*[^.!?\n]{2,80})?\.\s*/i,
  /^(?:Guten\s+(?:Morgen|Tag|Abend)\.\s+)?(?:Du\s+liest|Sie\s+lesen)\s+(?:gerade\s+)?(?:den|unseren)\s+[^.!?\n]{2,60}[- ]?Newsletter\.\s*/i,
  /^Bleib(?:e|en\s+Sie)?\s+mit\s+unserem\s+[^.!?\n]{2,60}[- ]?Newsletter\s+auf\s+dem\s+Laufenden\.\s*/i,
  // Generic login/account prompts at the start or inline inside a summary or lead (EN/DE/JA).
  /\s*(?:Sign|Log)\s+in\s+to\s+your\s+[\w.-]+\s+account\.?(?=\s|$)/gi,
  /\s*Melde\s+dich\s+in\s+deinem\s+[\w.-]+[- ]?Konto\s+an\.?(?=\s|$)/gi,
  /\s*[\w.-]+アカウントにログイン(?:してください)?[。.]?/gu,
  // Leading standalone German section/kicker word before prose.
  /^(?:Hintergrund|Marktbericht|Analyse|Kommentar|Interview|Gastbeitrag|Einordnung|Faktencheck|Presseschau)\s+(?=\p{Lu}[\p{L}]+(?:\s+\p{Ll}|\s+\p{Lu}))/u,
  // Leading standalone media prefix ("Video", "Audio", "Liveticker") before prose.
  /^(?:Video|Audio|Liveticker)\s+(?=\p{Lu}[\p{L}]+(?:\s+[\p{L}\p{N}]))/u,
  // Leading section/kicker tag separated by a dash (e.g. "offbeat — ").
  /^(?:science|politics|economy|tech|opinion|analysis|review|news|offbeat)\s+[—–-]\s+(?=\S)/i,
  // Leading photo caption ending with an agency credit (incl. duplicated Getty credit) before " — ".
  /^(?!.*?\b(?:hide|toggle)\s+caption\b)[^\n]{15,280}\s*\|\s*(?:AFP-JIJI|AFP|AP|Reuters|Kyodo|Jiji(?: Press)?|Getty Images|dpa)[^\n—]{0,40}\s+(?:(?:Reuters|AP|AFP|dpa)\s+[—–-]\s+)?(?=\S)/i,
  /^(?!.*?\b(?:hide|toggle)\s+caption\b)[^\n]{15,260}\/(?:Getty Images(?:\s+North America)?|AP|Reuters|AFP|AFP-JIJI|Kyodo|Jiji(?: Press)?|dpa|Shutterstock|Imago|Alamy)[^\n—]{0,80}\s+[—–-]\s+(?=\S)/i,
  // Leading sponsor disclosure on video descriptions (kept visible in the full description).
  /^#(?:ad|sponsored|werbung|anzeige)\b[^\n]{5,240}?(?:\.\s*(?:(?:Get|Use|Save|Try|Visit|Check out)\b[^\n]{5,200}?(?:\([^)]*(?:commission|affiliate|provision)[^)]*\)\s*|\.\s+))?|\)\s+)(?=\S)/i,
  // Leading broadcaster follow-station promo sentence (e.g. NPR member stations).
  /^(?:[—–-]\s+)?For\s+all\s+the\s+latest\s+news,\s+follow\s+[^.\n]{5,120}\.\s+(?=\S)/i,
  // Inline byline + English month date + reading time (e.g. "thomai tsimpou December 30, 2026 11 min — ").
  /(?<=^|\s)[\p{L}'’-]+(?:\s+[\p{L}'’-]+){1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+\d{1,2},\s+\d{4}\s+\d{1,2}\s+min(?:\s+read)?\s*(?:[—–-]\s*)?/giu,
  // Inline Japanese related-article marker.
  /\s*[（(]関連記事[）)]\s*/gu,
  // Japanese book-excerpt / reprint notice and English "posted at" dateline.
  /^この記事は[^\n。]{5,180}(?:編集を加えて転載したものです|再編集したものです)[^。\n]*。\s*(?:なお、[^\n。]{0,80}(?:出版当時|公開当時)のものです。\s*)*/u,
  /^\d{4}\.\d{1,2}\.\d{1,2}\s+(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+posted\s+at\s+\d{1,2}:\d{2}(?:\s+[A-Z]{2,5})?\s*(?:[—–-]\s*)?(?=\S)/i,
  // Audio placeholder notices and raw table-of-contents labels at the start.
  /^Audio\s+will\s+be\s+available\s+later\s+today\.?\s+(?=\S)/i,
  /^(?:table\s+of\s+contents|inhaltsverzeichnis|目次)\s*[:：]?\s+(?=\S)/i,
  // Image notices such as "Symbolbild - KI-generiert" before the first sentence.
  /^(?:Symbolbild|Archivbild)(?:\s*[-–—:]\s*(?:KI-generiert|AI-generated|dpa|imago|Getty))?\s+(?=\S)/i,
  // Short photo/illustration credits before the lead when prose follows.
  /^(?:by|By)\s+[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){1,3}\s+Illustration\s+by\s+[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){0,3}\s*\/\s*(?:The\s+)?[\p{Lu}][\p{L}\p{N}.'&-]{1,20}(?:\s+(?!(?:The|A|An|In|On|At|For)\s+\p{Ll})[\p{Lu}][\p{L}\p{N}.'&-]{1,20})?\s+(?=\S)/u,
  /^[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){1,2}\s+for\s+[\p{Lu}][\p{L}\p{N}.'’-]{2,25}\s+(?=\S)/u,
  /^[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){0,3}\s*\/\s*(?:Getty Images|Shutterstock|Reuters|AP|AFP|dpa|Imago|Alamy|Unsplash|iStock)\s+(?=\S)/iu,
  /^[^|\n]{10,220}\s*\|\s*(?:Photo|Image|Illustration|Credit)\s*:\s*(?:Getty Images|Shutterstock|Reuters|AP|AFP|dpa|Imago|Alamy|Unsplash|iStock|[\p{Lu}][\p{L}'’.-]+(?:\s+(?:\/|by|for|[\p{Lu}][\p{L}'’.-]+)){0,3})\s+(?=\S)/u,
  // Leading caption + agency credit + "hide caption" toggle (e.g. NPR).
  /^[^\n]{0,260}\/(?:AP|Reuters|Getty Images|AFP|NPR|dpa|Shutterstock|Imago)\s+(?:hide|toggle)\s+caption\s+(?=\S)/i,
  /\s*\b(?:hide|toggle)\s+caption\b\s*/gi,
  // Leading press/contract release header and APOD boilerplate.
  /^(?:[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){1,3}\s+)?(?:CONTRACT\s+RELEASE|PRESS\s+RELEASE|MEDIA\s+ADVISORY|NEWS\s+RELEASE)\s*[A-Z]?\d{1,3}[-–]\d{2,4}\s+(?=\S)/u,
  /^(?:APOD\s+)?(?:Astronomy Picture of the Day\s+)?Discover the cosmos!\s+Each day a different image or photograph of our fascinating universe is featured,\s+along with a brief explanation written by a professional astronomer\.\s*(?:[^\n]{0,120}?\bExplanation:\s*)?(?=\S)/i,
  // Leading kicker + byline + date/time (e.g. "Auch für das Familienabo Von Nicolas 29. Dez. 2026 um 19:56 Uhr ...").
  /^(?:[^.!?\n]{2,50}\s+)?(?:Von|By)\s+[\p{Lu}][\p{L}'’.-]+(?:\s+[\p{Lu}][\p{L}'’.-]+){0,3}\s+(?:\d{1,2}\.\s*(?:Jan|Feb|Mrz|Mär|Apr|Mai|Jun|Jul|Aug|Sep|Okt|Nov|Dez|Januar|Februar|März|April|Juni|Juli|August|September|Oktober|November|Dezember)\.?\s*\d{4}(?:\s+(?:um\s+)?\d{1,2}[:.]\d{2}(?:\s*Uhr)?)?)\s+(?=\S)/iu,
  // Leading caption ending in Bildquelle:/Bildnachweis:/Fotoquelle: before prose.
  /^[^\n]{0,160}\b(?:Bildquelle|Bildnachweis|Fotoquelle)\s*:\s*[\p{L}\p{N}.'’/&-]+(?:\s+(?!(?:Seit|Der|Die|Das|Ein|Eine|Im|In|Nach|Bei|Vor|Am|Mit|Auf|Für|Über|Von|Auch|The|A|An)\s+\p{Ll})[\p{Lu}\p{N}][\p{L}\p{N}.'’/&-]*){0,3}\s+(?=\S)/u,
  // Leading duplicate "Buy PR" badges.
  /^(?:Buy\s+PR\s+){1,3}(?=\S)/i,
  // Inline trailing RSS links and ethics disclaimers.
  /\s*weiterlesen\s+auf\s+[\w.-]+\s*$/i,
  /\s+more(?:…|\.\.\.)\s*$/i,
  /\s*(?:[A-Z]{2,10}\s+)?does not offer or accept money for coverage or interviews\.[^\n]*$/i,
  // Short author bio sentence at the very start when actual article text follows.
  /^[\p{Lu}][\p{L}'’.-]+\s+[\p{Lu}][\p{L}'’.-]+\s+(?:is\s+a\s+|writes\s+about\s+|covers\s+|reports\s+on\s+)[^.!?\n]{10,160}\.\s+(?=\S)/u,
  /^[\p{Lu}][\p{L}'’.-]+\s+[\p{Lu}][\p{L}'’.-]+\s+(?:schreibt\s+über\s+|berichtet\s+über\s+|ist\s+Redakteur(?:in)?\s+)[^.!?\n]{10,160}\.\s+(?=\S)/u,
  // Japanese magazine paywall/navigation boilerplate at head and tail.
  /^[^\n]{0,40}バックナンバー\s+最新号を読む[^)\n）]*[)）]?\s*/u,
  /^[（(]\s*\d{4}年\d{1,2}月\d{1,2}日(?:\s+\d{1,2}:\d{2})?\s*(?:更新|公開|配信)\s*[）)]\s*(?=\S)/u,
  /^\d{4}年\d{1,2}月\d{1,2}日の記事を[^\n。]{0,20}(?:再掲載|再公開)しています[。.]?\s*(?=\S)/u,
  /\s*\d{1,3}分で読める\s*/gu,
  /\s*公開日時\s*[:：]\s*\d{4}[/年-]\d{1,2}[/月-]\d{1,2}(?:\s+\d{1,2}:\d{2})?\s*/gu,
  /\s*(?:\.{2,}|…)?\s*(?:ログインして)?続きを読む[\s\S]*$/u,
  /\s*下に関連記事が続きます[\s\S]*$/u,
  /\s*あなたにおすすめ[\s\S]*$/u,
  // "Titel[mehr]": a feed ends its summary with the words of the link to the article.
  // "Source: Apple. Text …": the credit of the picture ahead of the summary.
  /^(Source|Quelle|Image|Photo|Bild|Foto|Credit)s?( credit)?:\s*[^.\n]{1,40}\.\s+(?=\S)/gim,
  // "Nature, Published online: 28 October 2026; doi:10.1038/…": the reference a journal puts ahead of the abstract.
  /^[^\n]{0,40}Published (online|in print):\s*[^;\n]{4,30};\s*doi:\S+\s*/gim,
  // Medium: "Continue reading on Name »".
  /\s*Continue reading on [^\n»]{2,60}»\s*$/gim,
  // The notice that the page carries affiliate links, as the first sentence of a text.
  /^※?\s*(本ページ|当サイト|この記事|本記事)[^。\n]{0,40}(アフィリエイト|広告|プロモーション)[^。\n]*。\s*/gm,
  /\s*[[(«]\s*(mehr|mehr lesen|weiterlesen|more|read more|continue reading|続きを読む|もっと見る)\s*[\])»]\s*$/gim,
];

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
