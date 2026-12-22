import { count, flat, parseAddress, type ContentRoot, type NoiseStats } from "../shared.js";

const HN_HOST = /^news\.ycombinator\.com$/i;
const HNRSS_META_LINE = /^(?:Article URL|Comments URL|Points|#\s*Comments):/i;

function isHackerNewsItemLink(href: string | null | undefined): boolean {
  if (!href) return false;
  const parsed = parseAddress(href);
  return Boolean(parsed && HN_HOST.test(parsed.hostname) && parsed.pathname === "/item" && /^\d+$/.test(parsed.searchParams.get("id") ?? ""));
}

/**
 * Strips repetitive boilerplate emitted by `news.ycombinator.com/rss` (`<a href=".../item?id=...">Comments</a>`)
 * and `hnrss.org` (`Article URL:`, `Comments URL:`, `Points:`, `# Comments:`) while preserving Ask HN / Show HN body text.
 */
export function cleanHackerNewsPost(root: ContentRoot, stats: NoiseStats): boolean {
  let changed = false;

  // 1. Official HN RSS: standalone "Comments" link to news.ycombinator.com/item?id=...
  for (const link of [...root.querySelectorAll("a[href]")]) {
    if (flat(link.textContent).toLowerCase() !== "comments") continue;
    if (!isHackerNewsItemLink(link.getAttribute("href"))) continue;
    const parent = link.parentElement;
    if (parent && parent.tagName === "P" && flat(parent.textContent).toLowerCase() === "comments") {
      parent.remove();
    } else {
      link.remove();
    }
    count(stats, "hn-comments-link");
    changed = true;
  }

  // 2. hnrss.org metadata block: <p> lines starting with Article URL:, Comments URL:, Points:, # Comments:
  const paragraphs = [...root.querySelectorAll("p")];
  const metaMatches = paragraphs.filter((p) => HNRSS_META_LINE.test(flat(p.textContent)));
  if (metaMatches.length >= 2) {
    const hasCommentsOrPoints = metaMatches.some((p) => /^(?:Comments URL|Points|#\s*Comments):/i.test(flat(p.textContent)));
    if (hasCommentsOrPoints) {
      for (const p of metaMatches) {
        p.remove();
      }
      // Clean up a trailing <hr> left right before the removed metadata block.
      const last = root.lastElementChild;
      if (last && last.tagName === "HR") last.remove();
      count(stats, "hnrss-meta");
      changed = true;
    }
  }

  return changed;
}
