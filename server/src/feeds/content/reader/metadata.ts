import { flat } from "../shared.js";
import { NUMERIC_DATELINE, RELATIVE_AGES, SECTION_KICKERS } from "../patterns/datelines/index.js";
import {
  BLOCKS,
  BYLINE,
  BYLINE_DATE_TAIL,
  DATE_AND_READING_TIME,
  DATE_ONLY,
  JA_PUBLISH_DATELINE,
  PLACEHOLDER,
  READING_TIME_ONLY,
  TAIL_CHARACTERS,
  isEmptyBylineMetadata,
  leafBlocks,
  normalized,
} from "../dom.js";
import type { ReaderContext } from "./context.js";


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


export function cleanScreenReaderBylineLists(root: DocumentFragment, ctx: ReaderContext): void {
  const { drop, chars } = ctx;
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
}

export function cleanBylinesAndMetadata(root: DocumentFragment, ctx: ReaderContext): void {
  const { drop, title, author, url, total, chars, stats } = ctx;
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
    if (stripBylineDate(block)) { stats["byline-date"] = (stats["byline-date"] ?? 0) + 1; ctx.markChanged(); }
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
        ctx.markChanged();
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
}
