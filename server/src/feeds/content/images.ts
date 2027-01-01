import { type NoiseStats, flat, pruneEmpty } from "./shared.js";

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

export function resolveCustomImages(root: DocumentFragment, stats: NoiseStats): boolean {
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
export function collapseImageVariants(root: DocumentFragment, stats: NoiseStats): boolean {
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
export function collapseAdjacentImages(root: DocumentFragment, stats: NoiseStats): boolean {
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
