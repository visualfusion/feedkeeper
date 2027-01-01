import { flat, pruneEmpty } from "../shared.js";
import { PLACEHOLDER, TAIL_CHARACTERS, leafBlocks } from "../dom.js";
import type { ReaderContext } from "./context.js";

/** JSON-LD and similar: an object with a schema context or type, standing as text. */
function isStructuredData(text: string): boolean {
  if (text.length < 20 || !text.startsWith("{") || !/"@(context|type)"/.test(text)) return false;
  try { return typeof JSON.parse(text) === "object"; } catch { return false; }
}

export function cleanInitialDomHygiene(root: DocumentFragment, ctx: ReaderContext): void {
  const { drop, chars, stats } = ctx;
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
      ctx.markChanged();
    }
  }
}

export function cleanEmptyLists(root: DocumentFragment, ctx: ReaderContext): void {
  const { drop, chars, stats } = ctx;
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
      ctx.markChanged();
    }
    if (removedEmpty === items.length || (removedEmpty > 0 && flat(list.textContent) === "")) {
      drop(list, "empty-list");
    }
  }
}

export function cleanStructuredData(root: DocumentFragment, ctx: ReaderContext): void {
  const { drop } = ctx;
  // Structured data is for machines. Frameworks render it as an element of any name (`<component type="application/ld+json">`),
  // and a stray block may hold nothing else: neither is text for a reader.
  for (const element of [...root.querySelectorAll("[type]")]) {
    if (/^application\/([\w.+-]*\+)?json(;.*)?$/i.test(element.getAttribute("type") ?? "")) drop(element, "structured-data");
  }
  for (const block of leafBlocks(root)) {
    if (block.parentNode && isStructuredData(flat(block.textContent))) drop(block, "structured-data");
  }
}

export function cleanEmptyDetails(root: DocumentFragment, ctx: ReaderContext): void {
  const { drop } = ctx;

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
}

export function cleanTrailingDomHygiene(root: DocumentFragment, ctx: ReaderContext): void {
  const { drop, total, chars } = ctx;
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
  for (const anchor of [...root.querySelectorAll("a[href]")]) {
    if (!root.contains(anchor)) continue;
    if (flat(anchor.textContent) === "" && !anchor.querySelector("img, picture, svg, video, audio, iframe")) {
      const parent = anchor.parentNode;
      anchor.remove();
      pruneEmpty(parent);
      ctx.markChanged();
    }
  }
  for (const paragraph of [...root.querySelectorAll("p")]) {
    if (!root.contains(paragraph)) continue;
    if (flat(paragraph.textContent) === "" && !paragraph.querySelector("img, picture, svg, video, audio, iframe, a[href], hr")) {
      const parent = paragraph.parentNode;
      paragraph.remove();
      pruneEmpty(parent);
      ctx.markChanged();
    }
  }
}
