import { BOILERPLATE_NEWSLETTER, BOILERPLATE_ORPHAN_HEADINGS } from "../patterns/boilerplate/index.js";
import { SIDEBAR_HEADINGS } from "../patterns/sidebars/index.js";
import { TAG_HEADINGS } from "../patterns/tag-headings/index.js";
import { isDurationOnlyList } from "../noise/sidebars.js";
import { flat } from "../shared.js";
import { COMMENT_RULES_HEADING, CONSENT_WALL_HEADING, TAIL_CHARACTERS, leafBlocks } from "../dom.js";
import { MENTIONED_IN_ARTICLE_HEADING, SIGNUP_PROMO_RE, TRAILING_EMPTY_AUTHOR_HEADING } from "../patterns/tail-sections/index.js";
import type { ReaderContext } from "./context.js";

export function cleanTailCutsAndLabels(root: DocumentFragment, ctx: ReaderContext): void {
  const { drop, total, chars } = ctx;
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
      MENTIONED_IN_ARTICLE_HEADING.test(flat(el.textContent)));
    if (hasHeading) drop(section, "empty-section-label");
  }

  // A trailing author heading ("この記事の著者", "About the author", ...) whose sibling holds no text (only an avatar image or nothing).
  for (const heading of [...root.querySelectorAll("h2, h3, h4, p")]) {
    if (!root.contains(heading) || heading.querySelector("a[href], img, picture, video, audio, iframe")) continue;
    const text = flat(heading.textContent);
    if (!TRAILING_EMPTY_AUTHOR_HEADING.test(text)) continue;
    const afterRange = root.ownerDocument.createRange();
    afterRange.setStartAfter(heading);
    afterRange.setEndAfter(root.lastChild ?? heading);
    if (flat(afterRange.toString()) !== "") continue;
    const next = heading.nextElementSibling;
    if (!next) {
      drop(heading, "author-bio");
      continue;
    }
    if (flat(next.textContent) === "" && !next.querySelector("video, audio, iframe, a[href]")) {
      drop(next, "author-bio");
      drop(heading, "author-bio");
    }
  }
}

export function cleanSignupBoxes(root: DocumentFragment, ctx: ReaderContext): void {
  const { drop, total, chars } = ctx;
  // Orphaned newsletter signup boxes and registration promo boxes.
  if (total > 0) {
    for (const box of [...root.querySelectorAll("section, aside, div")]) {
      if (!box.parentNode || box.querySelector("article, main, img, picture, video, audio, iframe")) continue;
      const text = flat(box.textContent);
      if (text === "") continue;
      const paragraphs = [...box.querySelectorAll("p")];
      if (
        !box.querySelector("ul, ol, table, blockquote, div, section, aside") &&
        text.length <= 220 &&
        box.querySelector("h2, h3, h4") &&
        paragraphs.length >= 1 &&
        paragraphs.length <= 2 &&
        paragraphs.every(p => flat(p.textContent).length <= 160) &&
        BOILERPLATE_NEWSLETTER.some(pattern => pattern.test(text))
      ) {
        drop(box, "newsletter-box");
        continue;
      }
      if (chars.before(box) / total < 0.5) continue;
      if (text.length <= 400 && box.querySelectorAll("p, h2, h3, h4").length >= 2 && BOILERPLATE_NEWSLETTER.some(pattern => pattern.test(text))) {
        drop(box, "newsletter-box");
        continue;
      }
      if (text.length <= 360 && (box.querySelector("ul, ol") || box.querySelectorAll("p, h2, h3, h4").length >= 2) && SIGNUP_PROMO_RE.test(text)) {
        drop(box, "signup-promo");
      }
    }
  }
}

export function cleanOrphanHeadingsAndComments(root: DocumentFragment, ctx: ReaderContext): void {
  const { drop, total, chars } = ctx;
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
}
