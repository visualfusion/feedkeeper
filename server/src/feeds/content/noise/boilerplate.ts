import { BOILERPLATE_ANYWHERE, BOILERPLATE_NEWSLETTER, BOILERPLATE_ORPHAN_HEADINGS, BOILERPLATE_TRAILING } from "../patterns/boilerplate/index.js";
import { type ContentRoot, type ContentRule, type NoiseStats, count, flat, pruneEmpty } from "../shared.js";

const BLOCKS = "p, div, li, h2, h3, h4, h5, h6, span";
const NESTED = "p, div, li, ul, ol, h2, h3, h4, h5, h6";
/** Footers can only sit in the second half of the text: before it, the same words are part of the story. */
const AFTER_SHARE = 0.5;
/** A list after a removed box ("Follow topics and authors …") that holds names, or nothing at all, belongs to the box. */
const LIST_ITEM_LIMIT = 60;
/** Standalone trailing links that only point to a site's comment section (DE/EN/JA). */
const TRAILING_COMMENT_LINK = /^(?:comments?|view comments?|read comments?|leave a comment|kommentare?|zu den kommentaren|kommentar(?:e)? (?:schreiben|lesen)|コメント(?:を見る|する)?)$/i;

function textBefore(root: ContentRoot, node: Node): number {
  const range = root.ownerDocument?.createRange() ?? (root as Document).createRange();
  range.setStart(root, 0);
  range.setEndBefore(node);
  return flat(range.toString()).length;
}

/** The list that directly follows a block, when it only holds short names or empty items. */
function followingNameList(block: Element): Element | null {
  const next = block.nextElementSibling;
  if (!next || !/^(UL|OL)$/.test(next.tagName)) return null;
  const items = [...next.querySelectorAll("li")];
  return items.length > 0 && items.every(item => flat(item.textContent).length <= LIST_ITEM_LIMIT) ? next : null;
}

/** Elements that start a line of their own; a run of text between two `<br>` that holds one of them is not a plain line. */
const LINE_BREAKING = `${NESTED}, img, picture, video, audio, iframe, table, blockquote, figure`;

/** The text nodes and inline elements of a container, cut at every `<br>`. */
function linesOf(container: ParentNode): Node[][] {
  const lines: Node[][] = [[]];
  container.childNodes.forEach(node => {
    if (node.nodeName === "BR") lines.push([]);
    else lines[lines.length - 1]!.push(node);
  });
  return lines;
}

function isPlainLine(nodes: Node[]): boolean {
  return nodes.every(node => node.nodeType === 3 || (node.nodeType === 1 && !(node as Element).matches(LINE_BREAKING) && !(node as Element).querySelector(LINE_BREAKING)));
}

/**
 * Lines that sites add to their own text: "Follow us on Google", the words of a download button, the file name of a picture shown as text,
 * "This article first appeared on …", the related links under a MacRumors story. A block goes when its whole text is one of these lines
 * (footers only in the second half), together with the list of names that follows a "follow topics" box.
 */
export const boilerplate: ContentRule = {
  name: "boilerplate",
  description: "Blocks that only hold a follow-us call, a download button text, an image file name or an \"appeared first on\" footer are removed.",
  apply(root, stats) {
    let changed = false;
    const total = flat(root.textContent).length;
    if (googlePreferredSourceBoxes(root, stats)) changed = true;
    for (const block of [...root.querySelectorAll(BLOCKS)]) {
      if (!root.contains(block) || block.querySelector("video, audio, iframe") || block.querySelector(NESTED)) continue;
      const images = block.querySelectorAll("img");
      if (images.length > 1) continue;
      if (images.length === 1) {
        if (flat(block.textContent) !== "") continue;
        const alt = flat(images[0]!.getAttribute("alt"));
        if (!alt || alt.length > 200 || !BOILERPLATE_ANYWHERE.some(pattern => pattern.test(alt))) continue;
        const parent = block.parentNode;
        block.remove();
        pruneEmpty(parent);
        count(stats, "boilerplate");
        changed = true;
        continue;
      }
      const text = flat(block.textContent);
      if (text === "" || text.length > 400) continue;
      const anywhere = BOILERPLATE_ANYWHERE.some(pattern => pattern.test(text));
      const inSecondHalf = total > 0 && textBefore(root, block) / total >= AFTER_SHARE;
      const links = block.querySelectorAll("a[href]");
      const isShareActionLink = links.length === 1 && text.length <= 80 && flat(links[0]!.textContent) === text && (() => {
        try {
          return new URL(links[0]!.getAttribute("href") ?? "").searchParams.get("action")?.toLowerCase() === "share";
        } catch {
          return false;
        }
      })();
      const trailingCommentLink = !anywhere && inSecondHalf && links.length === 1 && flat(links[0]!.textContent) === text && TRAILING_COMMENT_LINK.test(text);
      const trailing = !anywhere && inSecondHalf && (trailingCommentLink || BOILERPLATE_TRAILING.some(pattern => pattern.test(text)));
      const trailingNewsletter = !anywhere && !trailing && inSecondHalf && text.length <= 180 &&
        /\b(?:sign up|subscribe|anmelden|abonnieren)\b|(?:登録|購読)/i.test(text) &&
        BOILERPLATE_NEWSLETTER.some(pattern => pattern.test(text));
      if (!anywhere && !isShareActionLink && !trailing && !trailingNewsletter) continue;
      // An orphan heading is only dropped when it has no list following it; headings with a list belong to the story/sidebar pass.
      const isOrphanHeading = trailing && !trailingCommentLink && BOILERPLATE_ORPHAN_HEADINGS.some(pattern => pattern.test(text));
      if (isOrphanHeading && followingNameList(block)) continue;
      const parent = block.parentNode;
      const prev = block.previousElementSibling;
      if (!isOrphanHeading) followingNameList(block)?.remove();
      block.remove();
      if (trailing && prev && (prev.tagName === "HR" || prev.tagName === "BR") && prev.parentNode) {
        let hasAfter = false;
        for (let sib = prev.nextSibling; sib; sib = sib.nextSibling) {
          if (sib.nodeType === 1 && (sib as Element).tagName !== "BR") { hasAfter = true; break; }
          if (sib.nodeType === 3 && flat(sib.textContent) !== "") { hasAfter = true; break; }
        }
        if (!hasAfter) {
          while (prev.nextSibling) prev.nextSibling.remove();
          prev.remove();
        }
      }
      pruneEmpty(parent);
      count(stats, "boilerplate");
      changed = true;
    }
    if (inlineCalls(root, stats)) changed = true;
    if (newsletterBoxes(root, stats)) changed = true;
    if (trailingBareNodes(root, stats, total)) changed = true;
    return lineFooters(root, stats, total) || changed;
  },
};

const GOOGLE_PREFERRED_CUE = /bevorzugt|preferred source|優先ソース|google[- ]suche|google news|google[- ]konto|häkchen/i;

function isSmallIconImage(img: Element): boolean {
  const src = img.getAttribute("src") ?? "";
  if (/\.svg(?:[?#]|$)/i.test(src)) return true;
  const w = Number(img.getAttribute("width") ?? 0);
  const h = Number(img.getAttribute("height") ?? 0);
  return w > 0 && w <= 96 && (h === 0 || h <= 96);
}

function isGooglePreferredLink(anchor: Element): { isMatch: boolean; hasQuery: boolean } {
  const href = anchor.getAttribute("href") ?? "";
  try {
    const parsed = new URL(href);
    if (!/^(?:www\.)?google\.com$/i.test(parsed.hostname)) return { isMatch: false, hasQuery: false };
    if (!/^\/preferences\/source\/?$/i.test(parsed.pathname)) return { isMatch: false, hasQuery: false };
    return { isMatch: true, hasQuery: Boolean(parsed.searchParams.get("q")) };
  } catch {
    return { isMatch: false, hasQuery: false };
  }
}

function canRemovePreferredBox(box: Element, hasQuery: boolean): boolean {
  if (box.querySelector("article, main, video, audio, iframe, table")) return false;
  const text = flat(box.textContent);
  if (text.length === 0 || text.length > 450) return false;
  if ([...box.querySelectorAll("p")].some(p => flat(p.textContent).length >= 220)) return false;
  const images = [...box.querySelectorAll("img")];
  if (images.length > 1 || (images.length === 1 && !isSmallIconImage(images[0]!))) return false;
  return hasQuery || GOOGLE_PREFERRED_CUE.test(text);
}

/**
 * Publisher callouts asking readers to add the site as a preferred source in Google Search/News
 * link directly to `google.com/preferences/source?q=...`. Remove the compact enclosing block or wrapper box.
 */
function googlePreferredSourceBoxes(root: ContentRoot, stats: NoiseStats): boolean {
  let changed = false;
  for (const link of [...root.querySelectorAll("a[href]")]) {
    if (!root.contains(link)) continue;
    const { isMatch, hasQuery } = isGooglePreferredLink(link);
    if (!isMatch) continue;
    const initial: Element | null = link.closest("p, li, div, section, aside");
    if (!initial || !root.contains(initial) || !canRemovePreferredBox(initial, hasQuery)) continue;
    let target: Element = initial;
    // Climb dedicated compact wrapper boxes (e.g. Google G icon + heading + blurb + button) while there are no unrelated links.
    while (target.parentElement && root.contains(target.parentElement) && target.parentElement.matches("div, section, aside")) {
      const parent: Element = target.parentElement;
      const allLinks = [...parent.querySelectorAll("a[href]")];
      const onlyGooglePreferredLinks = allLinks.every(a => isGooglePreferredLink(a).isMatch);
      if (!onlyGooglePreferredLinks || !canRemovePreferredBox(parent, hasQuery)) break;
      target = parent;
    }
    const parent = target.parentNode;
    target.remove();
    pruneEmpty(parent);
    count(stats, "boilerplate");
    changed = true;
  }
  return changed;
}

/**
 * Signup boxes ("Subscribe to our newsletter") hold a `<form>` or email field that Readability later strips,
 * leaving only the promotional copy behind. Removing the whole short container before Readability keeps the copy out too.
 */
function newsletterBoxes(root: ContentRoot, stats: NoiseStats): boolean {
  let changed = false;
  for (const box of [...root.querySelectorAll("section, aside, div")]) {
    if (!root.contains(box) || box.querySelector("article, main")) continue;
    if (!box.querySelector("form, input[type='email']")) continue;
    const text = flat(box.textContent);
    if (text === "" || text.length > 500 || !BOILERPLATE_NEWSLETTER.some(pattern => pattern.test(text))) continue;
    const parent = box.parentNode;
    box.remove();
    pruneEmpty(parent);
    count(stats, "boilerplate");
    changed = true;
  }
  return changed;
}

/** A short line holds more than the call ("November 12, 2026 · Add as a preferred source on Google"): longer text is prose and is left alone. */
const SHORT_LINE = 200;

/**
 * The same calls as a link inside a short line of other words, or in front of a picture in the same paragraph: the link goes, the rest stays.
 * A block that holds nothing else was dealt with above.
 */
function inlineCalls(root: ContentRoot, stats: NoiseStats): boolean {
  let changed = false;
  for (const link of [...root.querySelectorAll("a[href]")]) {
    const parent = link.parentElement;
    if (!root.contains(link) || link.querySelector("img, picture, video, audio, iframe")) continue;
    const text = flat(link.textContent);
    if (text === "" || text.length > 120 || !BOILERPLATE_ANYWHERE.some(pattern => pattern.test(text))) continue;
    if (parent && flat(parent.textContent).length > SHORT_LINE) continue;
    const siblings = parent ? [...parent.childNodes] : [];
    const index = siblings.indexOf(link);
    const beforeText = index > 0 ? flat(siblings.slice(0, index).map(node => node.textContent ?? "").join("")) : "";
    const afterText = index >= 0 ? flat(siblings.slice(index + 1).map(node => node.textContent ?? "").join("")) : "";
    if (beforeText && /[\p{L},;]$/u.test(beforeText)) continue;
    if (afterText && /^\p{Ll}/u.test(afterText)) continue;
    link.remove();
    count(stats, "boilerplate");
    changed = true;
  }
  return changed;
}

/**
 * Bare trailing footer nodes (text and inline links) appended directly after the last block element without a `<p>` or `<br>`
 * wrapper, e.g. WordPress/Yoast "The post <a>Title</a> first appeared on <a>Site</a>.".
 */
function trailingBareNodes(root: ContentRoot, stats: NoiseStats, total: number): boolean {
  if (total <= 0) return false;
  let changed = false;
  const containers: ParentNode[] = [root];
  const children = [...root.childNodes].filter(n => n.nodeType === 1 || (n.nodeType === 3 && flat(n.textContent) !== ""));
  if (children.length === 1 && children[0]!.nodeType === 1 && (children[0] as Element).matches("div, article, section")) {
    containers.push(children[0] as Element);
  }
  const BLOCK_STOP = /^(?:P|DIV|UL|OL|H[1-6]|TABLE|BLOCKQUOTE|FIGURE|SECTION|ARTICLE|HR)$/;
  for (const container of containers) {
    const tail: Node[] = [];
    for (let node = container.lastChild; node; node = node.previousSibling) {
      if (node.nodeType === 1 && BLOCK_STOP.test((node as Element).tagName)) break;
      tail.unshift(node);
    }
    if (tail.length === 0) continue;
    const hasMedia = tail.some(n => n.nodeType === 1 && Boolean((n as Element).matches("img, picture, video, audio, iframe") || (n as Element).querySelector("img, picture, video, audio, iframe")));
    if (hasMedia) continue;
    const text = flat(tail.map(n => n.textContent ?? "").join(""));
    if (!text || text.length > 400) continue;
    if (textBefore(root, tail[0]!) / total < AFTER_SHARE) continue;
    if (!BOILERPLATE_TRAILING.some(pattern => pattern.test(text))) continue;
    tail.forEach(n => n.parentNode?.removeChild(n));
    count(stats, "boilerplate");
    changed = true;
  }
  return changed;
}

/**
 * Footers that stand as bare text between `<br>` ("This article … first appeared on …", "Discuss this article in our forums"), not in a block of
 * their own. Each such line is checked like a block; the breaks left at the end of the container go with them.
 */
function lineFooters(root: ContentRoot, stats: Record<string, number>, total: number): boolean {
  let changed = false;
  const containers: ParentNode[] = [root, ...root.querySelectorAll("div, p, li, td, section, article, main, blockquote")];
  for (const container of containers) {
    if (![...container.childNodes].some(node => node.nodeName === "BR")) continue;
    let removed = false;
    for (const line of linesOf(container)) {
      if (line.length === 0 || !isPlainLine(line)) continue;
      const text = flat(line.map(node => node.textContent ?? "").join(""));
      if (text === "" || text.length > 400) continue;
      const anywhere = BOILERPLATE_ANYWHERE.some(pattern => pattern.test(text));
      const trailing = !anywhere && total > 0 && textBefore(root, line[0]!) / total >= AFTER_SHARE && BOILERPLATE_TRAILING.some(pattern => pattern.test(text));
      if (!anywhere && !trailing) continue;
      const after = line[line.length - 1]!.nextSibling;
      line.forEach(node => node.parentNode?.removeChild(node));
      if (after?.nodeName === "BR") after.parentNode?.removeChild(after);
      count(stats, "boilerplate");
      removed = true;
    }
    if (!removed) continue;
    while (container.lastChild && (container.lastChild.nodeName === "BR" || (container.lastChild.nodeType === 3 && flat(container.lastChild.textContent) === ""))) container.removeChild(container.lastChild);
    changed = true;
  }
  return changed;
}
