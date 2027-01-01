import { BOILERPLATE_NEWSLETTER, BOILERPLATE_ORPHAN_HEADINGS } from "../patterns/boilerplate/index.js";
import { CONSENT_ANCHORS, CONSENT_COMPANIONS } from "../patterns/consent/index.js";
import { SIDEBAR_HEADINGS } from "../patterns/sidebars/index.js";
import { NUMERIC_DATELINE, RELATIVE_AGES, SECTION_KICKERS } from "../patterns/datelines/index.js";
import { TAG_HEADINGS } from "../patterns/tag-headings/index.js";
import { embedTarget } from "../embeds/video.js";
import { socialFrameTarget } from "../embeds/social.js";
import { loadingPlaceholders } from "../noise/loading.js";
import { trackingPixels } from "../noise/pixels.js";
import { emptyContents } from "../noise/emptyContents.js";
import { pageChrome } from "../noise/pageChrome.js";
import { boilerplate } from "../noise/boilerplate.js";
import { isDurationOnlyList, sidebars } from "../noise/sidebars.js";
import { permalinkGlyphs } from "../noise/permalinkGlyphs.js";
import { stateHidden } from "../noise/stateHidden.js";
import { teaserLinks } from "../noise/teaserLinks.js";
import { markVideoTeasers } from "../noise/videoTeasers.js";
import { type NoiseStats, flat, linkParagraph, pruneEmpty } from "../shared.js";
import {
  AD_LABEL,
  AD_SLOT_LABEL,
  BLOCKS,
  BYLINE,
  BYLINE_DATE_TAIL,
  COMMENT_RULES_HEADING,
  CONSENT_WALL_HEADING,
  DATE_AND_READING_TIME,
  DATE_ONLY,
  JA_PUBLISH_DATELINE,
  PLACEHOLDER,
  PRICE,
  PRODUCT_CARD_CHARACTERS,
  PRODUCT_LABEL,
  READING_TIME_ONLY,
  TAIL_CHARACTERS,
  createCharOffsetIndex,
  isEmptyBylineMetadata,
  leafBlocks,
  normalized,
} from "../dom.js";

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

export function removeReaderNoise(root: DocumentFragment, title: string | null | undefined, stats: NoiseStats, author?: string | null, url?: string | null): boolean {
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

