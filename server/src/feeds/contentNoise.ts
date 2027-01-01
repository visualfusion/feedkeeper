import { JSDOM } from "jsdom";
import { cleanVideoPage } from "./content/noise/videoPages.js";
import { cleanHackerNewsPost } from "./content/noise/hackerNewsPosts.js";
import { cleanRedditPost } from "./content/noise/redditPosts.js";
import { lazyImages } from "./content/noise/lazyImages.js";
import { resolveEmbeds } from "./content/embeds/index.js";
import { collapseAdjacentImages, collapseImageVariants, resolveCustomImages } from "./content/images.js";
import { removeTypography } from "./content/typography.js";
import { removeReaderNoise } from "./content/reader/index.js";
import type { NoiseStats } from "./content/shared.js";

export type { NoiseStats };
export { LEAD_VERSION, cleanSnippet, derivedText, leadText } from "./content/derived.js";

function serialize(root: DocumentFragment): string {
  const holder = root.ownerDocument.createElement("div");
  holder.append(root);
  return holder.innerHTML;
}

/** The article HTML as a reader should show it. Unchanged input is returned as is. */
export function cleanReaderHtml(html: string, title?: string | null, stats: NoiseStats = {}, author?: string | null, url?: string | null): string {
  if (!html) return html;
  const root = JSDOM.fragment(html);
  const videoPage = cleanVideoPage(root, url, title, stats);
  const redditPost = cleanRedditPost(root, stats);
  const hackerNewsPost = cleanHackerNewsPost(root, stats);
  const lazy = lazyImages.apply(root, stats);
  const images = resolveCustomImages(root, stats);
  const duplicates = collapseAdjacentImages(root, stats);
  const variants = collapseImageVariants(root, stats);
  const embeds = resolveEmbeds(root, stats);
  const noise = removeReaderNoise(root, title, stats, author, url);
  const typography = removeTypography(root, stats);
  return videoPage || redditPost || hackerNewsPost || lazy || images || duplicates || variants || embeds || noise || typography ? serialize(root) : html;
}
