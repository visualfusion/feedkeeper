import { fetchFeed } from "./fetcher.js";
import { assertPublicFeedUrl } from "./blockedHosts.js";
import { decodeEntities, stripHtmlTags } from "./text.js";
import { applePodcastCountry, applePodcastId, fediverseFeedCandidate, feedUrlFromAppleLookup, htmlPlatformFeedCandidates, platformFeedCandidates, unsupportedPlatformReason, youtubeChannelFeedFromHtml } from "./platformFeeds.js";
import { parseFeedBodyAdaptive } from "./extractorPool.js";
import { fetchBlueskyFeed, isBlueskyFeedUrl } from "./bluesky.js";
import { fetchMastodonFeed, isMastodonFeedUrl } from "./mastodon.js";

export interface DiscoveredFeed {
  url: string;
  title: string | null;
  type: string;
}

// Common alternate feed types found in HTML <head>
const FEED_MIME_TYPES = [
  "application/rss+xml",
  "application/atom+xml",
  "application/feed+json",
  "application/json",
  "text/xml",
  "application/xml",
];

export interface DiscoverOptions {
  signal?: AbortSignal;
  priority?: "interactive" | "background";
}

const MAX_PROBES = 15;
const MAX_HTML_SCAN_CHARS = 512 * 1024;
const COMMON_PATHS = [
  "/feed/", "/feed", "/rss.xml", "/atom.xml", "/feed.xml", "/feed.json",
  "/index.xml", "/index.json", "/rss/", "/rss", "/rss.php?feed=RSS2.0", "/rss.php?feed=ATOM1.0",
];
// Two-step linear URL scan prevents quadratic backtracking on pathological inputs.
const URL_TOKEN_IN_TEXT = /https?:\/\/[^\s"'<>\\]{1,2048}/gi;
const FEED_URL_SUFFIX = /(?:\.rss|\.atom|\/feed\/?|\/(?:rss|atom|feed)\.xml|\/feed\.json)$/i;

function sameUrl(a: string, b: string): boolean {
  const normalize = (value: string) => {
    try {
      const url = new URL(value);
      url.hash = "";
      return url.toString().replace(/\/$/, "");
    } catch {
      return value;
    }
  };
  return normalize(a) === normalize(b);
}

async function parseFeedAt(url: string, options: DiscoverOptions = {}): Promise<{ feed: DiscoveredFeed | null; html: string | null; finalUrl: string }> {
  const { signal, priority = "interactive" } = options;
  if (signal?.aborted) return { feed: null, html: null, finalUrl: url };
  if (isBlueskyFeedUrl(url)) {
    try {
      const parsed = await fetchBlueskyFeed(url, { priority, signal });
      return { feed: { url, title: parsed.title ?? null, type: parsed.mimeType }, html: null, finalUrl: url };
    } catch {
      // Fall back to standard feed discovery (e.g. /rss) if the public API is unavailable.
    }
  }
  if (isMastodonFeedUrl(url)) {
    try {
      const parsed = await fetchMastodonFeed(url, { priority, signal });
      if (parsed) {
        return { feed: { url, title: parsed.title ?? null, type: parsed.mimeType }, html: null, finalUrl: url };
      }
    } catch {
      // Fall back to standard feed discovery if the instance API is unavailable.
    }
  }
  try {
    const fetched = await fetchFeed(url, { priority, signal });
    const finalUrl = fetched.finalUrl || url;
    try {
      const parsed = await parseFeedBodyAdaptive(fetched.body, signal);
      if (parsed.title || parsed.description || parsed.items.length > 0) {
        return { feed: { url: finalUrl, title: parsed.title ?? null, type: parsed.mimeType }, html: null, finalUrl };
      }
    } catch {
      // Not a feed; the caller may look for feed links in the HTML instead.
    }
    return { feed: null, html: fetched.body, finalUrl };
  } catch {
    return { feed: null, html: null, finalUrl: url };
  }
}

/**
 * Keep only candidates that really are feeds. Sites sometimes announce their own
 * homepage as RSS, so self-references are dropped and every candidate is fetched.
 */
async function keepRealFeeds(candidates: DiscoveredFeed[], pageUrl: string, options: DiscoverOptions = {}): Promise<DiscoveredFeed[]> {
  if (options.signal?.aborted) return [];
  const toProbe = candidates.filter((candidate) => !sameUrl(candidate.url, pageUrl)).slice(0, MAX_PROBES);
  const probed = await Promise.all(
    toProbe.map(async (candidate) => {
      if (options.signal?.aborted) return null;
      try {
        const { feed } = await parseFeedAt(candidate.url, options);
        return feed ? { ...feed, title: candidate.title ?? feed.title } : null;
      } catch {
        return null;
      }
    }),
  );
  const seen = new Set<string>();
  return probed.filter((feed): feed is DiscoveredFeed => {
    if (!feed || seen.has(feed.url)) return false;
    seen.add(feed.url);
    return true;
  });
}

/** Feeds that a platform's page address implies, for the platforms that do not announce them on the page. */
async function platformFeed(url: URL, options: DiscoverOptions = {}): Promise<DiscoveredFeed | null> {
  const { signal, priority = "interactive" } = options;
  if (signal?.aborted) return null;
  const candidates = platformFeedCandidates(url);
  const podcastId = applePodcastId(url);
  if (podcastId) {
    try {
      const country = applePodcastCountry(url);
      const query = country ? `id=${podcastId}&country=${country}&entity=podcast` : `id=${podcastId}&entity=podcast`;
      const lookup = await fetchFeed(`https://itunes.apple.com/lookup?${query}`, { priority, signal });
      const feedUrl = feedUrlFromAppleLookup(lookup.body);
      if (feedUrl) candidates.push((await assertPublicFeedUrl(feedUrl)).toString());
    } catch {
      // The lookup is a convenience; the page itself is tried next.
    }
  }
  for (const candidate of candidates) {
    if (signal?.aborted) return null;
    const { feed } = await parseFeedAt(candidate, options);
    if (feed) return feed;
  }
  return null;
}

/**
 * Given a URL, determines if it is already a direct RSS/Atom feed
 * or if it is an HTML page that links to one or more feeds (auto-discovery).
 */
export async function discoverFeeds(inputUrl: string, options: DiscoverOptions = {}): Promise<DiscoveredFeed[]> {
  const { signal } = options;
  if (signal?.aborted) return [];
  const validated = await assertPublicFeedUrl(inputUrl);
  if (signal?.aborted || unsupportedPlatformReason(validated)) return [];
  const targetUrl = validated.toString();

  // 0. Platforms whose feed address follows from the page address (and which often hide the page from us).
  const fromPlatform = await platformFeed(validated, options);
  if (fromPlatform) return [fromPlatform];
  if (signal?.aborted) return [];

  // 1. The URL is already a feed.
  const page = await parseFeedAt(targetUrl, options);
  if (page.feed) return [page.feed];
  if (signal?.aborted) return [];

  // 1b. If the URL did not end in a slash, try with a trailing slash (e.g. /feed -> /feed/)
  if (!targetUrl.endsWith("/")) {
    const slashCandidate = await parseFeedAt(targetUrl + "/", options);
    if (slashCandidate.feed) return [slashCandidate.feed];
    if (signal?.aborted) return [];
  }

  // 2. Feeds announced or linked on the page.
  if (page.html) {
    // Scoped or release feeds implied by platform HTML markers take priority over generic instance or activity feeds.
    const htmlPlatformCandidates = htmlPlatformFeedCandidates(page.html.slice(0, MAX_HTML_SCAN_CHARS), new URL(page.finalUrl));
    for (const platformCandidate of htmlPlatformCandidates) {
      const candidate = await parseFeedAt(platformCandidate, options);
      if (candidate.feed) return [candidate.feed];
      if (signal?.aborted) return [];
    }

    const fromPage = await keepRealFeeds(extractFeedsFromHtml(page.html, page.finalUrl), page.finalUrl, options);
    if (fromPage.length > 0) return fromPage;
    if (signal?.aborted) return [];

    const ytChannelFeed = youtubeChannelFeedFromHtml(page.html, validated);
    if (ytChannelFeed) {
      const candidate = await parseFeedAt(ytChannelFeed, options);
      if (candidate.feed) return [candidate.feed];
    }
  }
  if (signal?.aborted) return [];

  // 2b. Fediverse / Mastodon profile handles (`/@user` -> `/@user.rss`).
  const fediverse = fediverseFeedCandidate(validated);
  if (fediverse && !sameUrl(fediverse, targetUrl)) {
    const candidate = await parseFeedAt(fediverse, options);
    if (candidate.feed) return [candidate.feed];
  }

  // 3. Common feed paths; some lead to an overview page that lists the site's feeds.
  const probeBase = page.finalUrl || targetUrl;
  for (const path of COMMON_PATHS) {
    if (signal?.aborted) return [];
    try {
      const candidateUrl = new URL(path, probeBase).toString();
      if (sameUrl(candidateUrl, targetUrl)) continue;
      const candidate = await parseFeedAt(candidateUrl, options);
      if (candidate.feed) return [candidate.feed];
      if (candidate.html && !sameUrl(candidate.finalUrl, probeBase)) {
        const listed = await keepRealFeeds(extractFeedsFromHtml(candidate.html, candidate.finalUrl), candidate.finalUrl, options);
        if (listed.length > 0) return listed;
      }
    } catch {
      // Try the next path.
    }
  }

  return [];
}

/**
 * Collect feed candidates from an HTML page: `<link rel="alternate">` tags first,
 * then feed-like links, then feed URLs mentioned in the page text. Candidates are
 * unverified; discoverFeeds checks them before use.
 */
export function extractFeedsFromHtml(html: string, baseUrl: string): DiscoveredFeed[] {
  const sample = html.length > MAX_HTML_SCAN_CHARS ? html.slice(0, MAX_HTML_SCAN_CHARS) : html;
  const results: DiscoveredFeed[] = [];
  const seenUrls = new Set<string>();
  const add = (href: string, title: string | null, type: string) => {
    try {
      const resolved = new URL(href, baseUrl).toString();
      if (!/^https?:/i.test(resolved) || seenUrls.has(resolved)) return;
      seenUrls.add(resolved);
      results.push({ url: resolved, title, type });
    } catch {
      // Invalid URL, skip.
    }
  };

  for (const match of sample.matchAll(/<link\b([^>]{1,2000})\/?>/gi)) {
    const attrs = match[1];
    const rel = getAttr(attrs, "rel")?.toLowerCase();
    const type = getAttr(attrs, "type")?.toLowerCase();
    const href = getAttr(attrs, "href");
    const title = getAttr(attrs, "title");
    if (href && type && rel?.split(/\s+/).includes("alternate") && FEED_MIME_TYPES.includes(type)) {
      add(href, title ? decodeEntities(title.trim()) : null, type);
    }
  }

  const anchorOpen = /<a\b([^>]{1,2000})>/gi;
  let anchorMatch: RegExpExecArray | null;
  while ((anchorMatch = anchorOpen.exec(sample)) !== null) {
    const href = getAttr(anchorMatch[1], "href");
    if (!href) continue;
    const isRss = href.endsWith("/feed") || href.endsWith(".rss") || href.endsWith(".xml") || href.includes("/rss/");
    const isJson = !isRss && (href.endsWith("/feed.json") || href.endsWith("/index.json"));
    if (!isRss && !isJson) continue;
    const bodyStart = anchorOpen.lastIndex;
    const closeIdx = sample.indexOf("</a>", bodyStart);
    const rawBody = closeIdx !== -1 && closeIdx - bodyStart <= 1000 ? sample.slice(bodyStart, closeIdx) : "";
    add(href, decodeEntities(stripHtmlTags(rawBody).trim()) || null, isJson ? "application/feed+json" : "application/rss+xml");
  }

  for (const match of decodeEntities(sample).matchAll(URL_TOKEN_IN_TEXT)) {
    if (FEED_URL_SUFFIX.test(match[0])) {
      add(match[0], null, "application/rss+xml");
    }
  }

  return results;
}

function getAttr(attrsStr: string, attrName: string): string | null {
  const regex = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const match = regex.exec(attrsStr);
  if (!match) return null;
  return match[1] ?? match[2] ?? match[3] ?? null;
}

