import { flat } from "../shared.js";
import { AD_LABEL, AD_SLOT_LABEL, PRICE, PRODUCT_CARD_CHARACTERS, PRODUCT_LABEL, leafBlocks } from "../dom.js";
import type { ReaderContext } from "./context.js";

export function cleanProductCards(root: DocumentFragment, ctx: ReaderContext): void {
  const { drop } = ctx;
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
}

export function cleanEmptyAdSlots(root: DocumentFragment, ctx: ReaderContext): void {
  const { drop } = ctx;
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
}

export function cleanAdCustomElements(root: DocumentFragment, ctx: ReaderContext): void {
  const { drop } = ctx;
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
}

export function cleanStandaloneAdLabels(root: DocumentFragment, ctx: ReaderContext): void {
  const { drop } = ctx;
  // An ad label whose ad is not there (a script fills it): sponsored content itself stays, the label above nothing goes.
  const labelled = leafBlocks(root);
  labelled.forEach((block, index) => {
    if (!block.parentNode || !AD_LABEL.test(flat(block.textContent)) || block.querySelector("img, iframe, a")) return;
    const sibling = block.nextElementSibling;
    if (sibling && (sibling.matches("img, iframe, video, picture, figure, a") || sibling.querySelector("img, iframe, video, picture, a"))) return;
    const next = labelled.slice(index + 1).find(other => other.parentNode && flat(other.textContent));
    if (!next || /^H[1-6]$/.test(next.tagName) || AD_LABEL.test(flat(next.textContent))) drop(block, "empty-ad-label");
  });
}
