import { flat } from "../shared.js";
import { TAIL_CHARACTERS, leafBlocks } from "../dom.js";
import type { ReaderContext } from "./context.js";


const BREADCRUMB_MARKERS = [
  "[aria-label*='breadcrumb' i]",
  "[itemtype*='BreadcrumbList' i]",
  "[class~='breadcrumb']",
  "[class~='breadcrumbs']",
  "[id='breadcrumb' i]",
  "[id='breadcrumbs' i]",
];
const BREADCRUMB_PREFIX = /^(?:you are here\s*:|du bist hier\s*:|sie sind hier\s*:|現在の?位置\s*[：:])/i;

export function cleanBreadcrumbsAndLists(root: DocumentFragment, ctx: ReaderContext): void {
  const { drop, total, chars } = ctx;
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
}

export function cleanInlineBreadcrumbs(root: DocumentFragment, ctx: ReaderContext): void {
  const { drop, chars } = ctx;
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
}

export function cleanTrailingTaxonomyRows(root: DocumentFragment, ctx: ReaderContext): void {
  const { drop, total, chars } = ctx;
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
}
