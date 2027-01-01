import { decodeEntities } from "./text.js";

/** The widest picture a hero needs; a still larger variant is not worth the bytes. */
const MAX_HERO_WIDTH = 2000;
/** A larger variant must be clearly larger than the feed's picture, so a small difference does not change anything. */
const MIN_GAIN = 1.5;
const IGNORED_VARIANT_PARAMS = ["w", "width", "h", "height", "q", "quality", "fit", "dpr", "s", "sig", "signature", "auto", "format", "fm"];

interface Variant { key: string; width: number }

/**
 * Splits an image address into what identifies the picture and the width of this size. Publishers name sizes in the
 * file name (`…__wide__148`, `-300x200.jpg`, `_300x200.jpg`) or in the query (`?w=300`); two addresses with the same
 * key are the same picture in different sizes. Addresses without a recognised size have no variant.
 */
export function imageVariant(raw: string): Variant | null {
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  const path = url.pathname;
  const named = /^(.*__[a-z]+__)(\d{2,4})(?:x\d{2,4})?$/i.exec(path) ?? /^(.*[-_])(\d{2,4})x\d{2,4}(\.[a-z0-9]{2,5})?$/i.exec(path);
  if (named) {
    // The query of such addresses is a cache version (`?v=…`), not part of the picture.
    return { key: `${url.origin}${named[1]}#${named[3] ?? ""}`, width: Number(named[2]) };
  }
  const widthSuffix = /^(.*)[-_]w(\d{2,4})(?:[-_][a-z]+[0-9.-]+)*(\.[a-z0-9]{2,5})?$/i.exec(path);
  if (widthSuffix) {
    const ext = (widthSuffix[3] ?? "").toLowerCase().replace(/^\.(?:webp|jpeg)$/, ".jpg");
    return { key: `${url.origin}${widthSuffix[1]}#${ext}`, width: Number(widthSuffix[2]) };
  }
  const widthParam = ["w", "width"].find((name) => /^\d{2,4}$/.test(url.searchParams.get(name) ?? ""));
  if (widthParam) {
    const rest = new URLSearchParams(url.searchParams);
    for (const name of IGNORED_VARIANT_PARAMS) rest.delete(name);
    const normalizedPath = path
      .replace(/(?:\/[^/]+)?\/\d{1,4}x\d{1,4}(?:-[a-z0-9]+)?(?=\/[^/]+$)/i, "/_")
      .replace(/\.(?:webp|jpeg)$/i, ".jpg");
    return { key: `${url.origin}${normalizedPath}?${rest.toString()}`, width: Number(url.searchParams.get(widthParam)) };
  }
  const pathWidth = /^(.*)\/(\d{2,4})\/([^/]+(?:\/[^/]+){1,6})$/.exec(path);
  if (pathWidth) {
    const width = Number(pathWidth[2]);
    const rest = pathWidth[3]!;
    const looksLikeYear = width >= 1990 && width <= 2099 && width !== 2000 && width !== 2048;
    if (width >= 60 && width <= 2400 && !looksLikeYear) {
      const normalizedRest = rest
        .replace(/\.(?:png|jpe?g)\.webp$/i, (match) => match.slice(0, -5))
        .replace(/\.(?:webp|jpeg)$/i, ".jpg");
      return { key: `${url.origin}${pathWidth[1]}/_/${normalizedRest}`, width };
    }
  }
  return null;
}

function embeddedOriginalUrl(url: URL): string | null {
  for (const [name, value] of url.searchParams) {
    if (!["url", "src", "image", "source"].includes(name.toLowerCase())) continue;
    try {
      const inner = new URL(value);
      if ((inner.protocol === "https:" || inner.protocol === "http:") && inner.host && inner.toString() !== url.toString()) {
        return inner.toString();
      }
    } catch { /* Not a valid embedded URL. */ }
  }
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(url.pathname);
  } catch {
    decodedPath = url.pathname;
  }
  for (const marker of ["/https://", "/http://", "/https:/", "/http:/"]) {
    const idx = decodedPath.indexOf(marker);
    if (idx === -1) continue;
    const tail = decodedPath.slice(idx + 1).replace(/^(https?):\/(?!\/)/i, "$1://");
    try {
      const inner = new URL(tail);
      if ((inner.protocol === "https:" || inner.protocol === "http:") && inner.host && inner.toString() !== url.toString()) {
        return inner.toString();
      }
    } catch { /* Not a valid embedded path URL. */ }
  }
  return null;
}

/**
 * Canonical identity of an image across CDN size presets, aspect-ratio crop directories, format extensions and width
 * query parameters, while keeping origin, non-size directories and picture-identifying query parameters intact.
 */
export function comparableImageKey(raw: string | null | undefined, baseUrl?: string | null, depth = 0): string | null {
  if (!raw) return null;
  let url: URL;
  try { url = new URL(decodeEntities(raw.trim()), baseUrl ?? undefined); } catch { return null; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (depth < 3) {
    const inner = embeddedOriginalUrl(url);
    if (inner) return comparableImageKey(inner, undefined, depth + 1);
  }
  url.hash = "";
  url.pathname = url.pathname
    .replace(/[-_]\d{2,4}x\d{2,4}(?=\.\w+$)/, "")
    .replace(/[-_]w\d{2,4}(?:[-_][a-z]+[0-9.-]+)*(?=\.\w+$)/i, "")
    .replace(/\/\d{1,4}(?=\/[^/]{12,}$)/, "/_")
    .replace(/(?:\/[^/]+)?\/\d{1,4}x\d{1,4}(?:-[a-z0-9]+)?(?=\/[^/]+$)/i, "/_")
    .replace(/\.(?:webp|jpeg)$/i, ".jpg");
  for (const name of IGNORED_VARIANT_PARAMS) url.searchParams.delete(name);
  return url.toString();
}

/** Every image address in the HTML: `src` of images and each entry of a `srcset`. */
function imageAddresses(html: string, baseUrl: string | null): string[] {
  const found = new Set<string>();
  const add = (raw: string): void => {
    const value = decodeEntities(raw.trim());
    if (!value || value.startsWith("data:")) return;
    try {
      const url = new URL(value, baseUrl ?? undefined);
      if (url.protocol === "https:" || url.protocol === "http:") found.add(url.toString());
    } catch { /* A broken address is not a candidate. */ }
  };
  for (const [tag] of html.matchAll(/<(?:img|source)\b[^>]*>/gi)) {
    const src = /\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    if (src) add(src[1] ?? src[2] ?? "");
    const srcset = /\ssrcset\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    if (srcset) for (const entry of (srcset[1] ?? srcset[2] ?? "").split(/,\s+/)) add(entry.trim().split(/\s+/)[0] ?? "");
  }
  return [...found];
}

const GENERIC_PLACEHOLDER_IMAGE_RE =
  /(?:(?:^|[/._-])(?:npr[_-]generic[_-]image|generic[_-]?image|vimeo[_-]logo(?:[_-][a-z]+)?|(?:twitter|facebook|social)[_-]icon[_-](?:large|default|og)|(?:social|og|share|wide)[_-]card|default[_-]?(?:(?:og|share|social|thumb|thumbnail|hero|article|news|feed)(?:[_-]?image)?|image)|placeholder[_-]?(?:image|hero|thumb)|no[-_]?image|fallback[-_]?image)(?:[_-]\d+)?\.(?:jpe?g|png|webp|gif|avif)|[-_]default(?:[_-]\d+)?\.(?:jpe?g|png|webp|gif|avif)|\/wp-content\/themes\/[^/]+\/(?:site[-_]?)?logo(?:[-_][a-z0-9]+)?\.(?:jpe?g|png|webp|gif|avif|svg))$/i;

/** Returns true when an image URL clearly points to a generic publisher fallback/placeholder asset. */
export function isGenericPlaceholderImageUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  try {
    const pathname = new URL(decodeEntities(raw.trim())).pathname.toLowerCase();
    return GENERIC_PLACEHOLDER_IMAGE_RE.test(pathname);
  } catch {
    return false;
  }
}

/**
 * Keeps the previous image unless the new candidate is a clearly larger variant of the same picture.
 */
export function preferLargerImage(previousUrl: string | null | undefined, candidateUrl: string | null | undefined): string | null {
  if (!previousUrl) return candidateUrl ?? null;
  if (!candidateUrl) return previousUrl;
  const prev = imageVariant(previousUrl);
  const cand = imageVariant(candidateUrl);
  if (prev && cand && prev.key === cand.key && cand.width >= prev.width * MIN_GAIN && cand.width <= MAX_HERO_WIDTH) {
    return candidateUrl;
  }
  return previousUrl;
}

/**
 * A feed often offers a thumbnail (`…__wide__148`) of the picture that its article shows in full size. When the
 * article carries the same picture in a clearly larger size, that size is the better hero; otherwise there is none.
 */
export function largerHeroImage(
  imageUrl: string | null | undefined,
  html: string | null | undefined,
  baseUrl: string | null,
  extraCandidates?: readonly (string | null | undefined)[],
): string | null {
  if (!imageUrl) return null;
  const current = imageVariant(imageUrl);
  if (!current) return null;
  const candidates = html && html.includes("<") ? imageAddresses(html, baseUrl) : [];
  if (extraCandidates?.length) {
    const seen = new Set(candidates);
    for (const raw of extraCandidates) {
      if (!raw) continue;
      try {
        const resolved = new URL(decodeEntities(raw.trim()), baseUrl ?? undefined);
        if ((resolved.protocol === "https:" || resolved.protocol === "http:") && !seen.has(resolved.toString())) {
          seen.add(resolved.toString());
          candidates.push(resolved.toString());
        }
      } catch { /* ignore invalid candidate URL */ }
    }
  }
  let best: { url: string; width: number } | null = null;
  for (const address of candidates) {
    const variant = imageVariant(address);
    if (!variant || variant.key !== current.key) continue;
    if (variant.width < current.width * MIN_GAIN || variant.width > MAX_HERO_WIDTH) continue;
    if (!best || variant.width > best.width) best = { url: address, width: variant.width };
  }
  return best?.url ?? null;
}
