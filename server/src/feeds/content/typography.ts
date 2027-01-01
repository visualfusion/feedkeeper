import { type NoiseStats, flat } from "./shared.js";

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
export function removeTypography(root: DocumentFragment, stats: NoiseStats): boolean {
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

