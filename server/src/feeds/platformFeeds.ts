/**
 * Some platforms never announce their feed on the page people paste, but the feed address follows a fixed pattern.
 * These rules turn such a page address into the candidates worth trying. A candidate is only used when it really is a feed.
 */

// Paths of medium.com that belong to the site, not to a writer or a publication.
const MEDIUM_RESERVED = new Set(["", "feed", "m", "me", "plans", "membership", "search", "tag", "topics", "about", "jobs", "policy", "creators", "new-story", "settings", "library", "notifications"]);

const GITHUB_RESERVED = new Set([
  "settings", "notifications", "explore", "topics", "trending", "collections", "events", "sponsors",
  "login", "signup", "orgs", "users", "search", "marketplace", "features", "enterprise", "pricing",
  "about", "security", "new", "organizations", "apps", "codespaces", "copilot", "pulls", "issues",
  "discussions", "watching", "stars", "dashboard",
]);

const YOUTUBE_CHANNEL_ID = /^UC[A-Za-z0-9_-]{10,64}$/;
const SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/;

export type UnsupportedPlatform = "x" | "reddit" | "feedly";

export function unsupportedPlatformErrorCode(platform: UnsupportedPlatform): string {
  switch (platform) {
    case "x":
      return "x_feeds_unsupported";
    case "reddit":
      return "reddit_feeds_unsupported";
    case "feedly":
      return "feedly_feeds_unsupported";
  }
}

/** Returns why a host cannot be subscribed directly because it blocks public feeds/APIs or is a proprietary reader URL. */
export function unsupportedPlatformReason(url: URL): UnsupportedPlatform | null {
  const host = url.hostname.toLowerCase();
  if (host === "x.com" || host.endsWith(".x.com") || host === "twitter.com" || host.endsWith(".twitter.com")) return "x";
  if (host === "reddit.com" || host.endsWith(".reddit.com")) return "reddit";
  if (
    host === "feedproxy.feedly.com" ||
    ((host === "feedly.com" || host === "www.feedly.com" || host === "cloud.feedly.com") && /^\/(?:web|f|i|v3)(?:\/|$)/i.test(url.pathname))
  ) return "feedly";
  return null;
}

/**
 * Deterministically rewrites known platform page URLs to their canonical feed URL without network I/O.
 * Returns null for URLs that already look like direct feeds or do not match a safe rewrite pattern.
 */
export function canonicalPlatformFeedUrl(url: URL): string | null {
  if (/\.(?:xml|rss|atom|json)$/i.test(url.pathname) || /\/(?:feed|rss)\/?$/i.test(url.pathname) || /\/feeds\/videos\.xml$/i.test(url.pathname)) {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|old|new|m)\./, "");
  const segments = url.pathname.split("/").filter(Boolean);
  if (host.endsWith(".substack.com") && host !== "substack.com" && segments.length > 0) {
    return null;
  }
  if (host === "github.com") {
    const allowed = segments.length <= 2 || (segments.length === 3 && (segments[2] === "releases" || segments[2] === "commits"));
    if (!allowed) return null;
  }
  if (host === "codeberg.org" && segments.length > 2) {
    return null;
  }
  if (host === "medium.com" && segments.length !== 1) {
    return null;
  }
  const candidate = platformFeedCandidates(url)[0];
  return candidate && candidate !== url.toString() ? candidate : null;
}

export function platformFeedCandidates(url: URL): string[] {
  const host = url.hostname.toLowerCase().replace(/^(www|old|new|m)\./, "");
  const segments = url.pathname.split("/").filter(Boolean);

  if (host === "medium.com") {
    const first = segments[0];
    if (!first || MEDIUM_RESERVED.has(first)) return [];
    return [`https://medium.com/feed/${first}`];
  }

  if (host === "youtube.com") {
    if (url.pathname === "/playlist") {
      const list = url.searchParams.get("list");
      return list && /^[A-Za-z0-9_-]{10,64}$/.test(list) ? [`https://www.youtube.com/feeds/videos.xml?playlist_id=${list}`] : [];
    }
    if (segments[0] === "channel" && segments[1] && YOUTUBE_CHANNEL_ID.test(segments[1])) {
      return [`https://www.youtube.com/feeds/videos.xml?channel_id=${segments[1]}`];
    }
    return [];
  }

  if (host === "bsky.app") {
    if (segments[0] === "profile" && segments[1] && /^[A-Za-z0-9._:-]{1,253}$/.test(segments[1])) {
      if ((segments[2] === "feed" || segments[2] === "lists") && segments[3] && /^[A-Za-z0-9._~:-]{1,128}$/.test(segments[3])) {
        return [`https://bsky.app/profile/${segments[1]}/${segments[2]}/${segments[3]}`];
      }
      return [`https://bsky.app/profile/${segments[1]}/rss`];
    }
    return [];
  }

  if (host === "github.com") {
    const owner = segments[0];
    if (!owner || GITHUB_RESERVED.has(owner.toLowerCase())) return [];
    if (segments.length >= 2 && SAFE_SEGMENT.test(owner) && SAFE_SEGMENT.test(segments[1])) {
      const feedKind = segments[2] === "commits" ? "commits.atom" : "releases.atom";
      return [`https://github.com/${owner}/${segments[1]}/${feedKind}`];
    }
    if (/^[A-Za-z0-9-]+$/.test(owner)) {
      return [`https://github.com/${owner}.atom`];
    }
    return [];
  }

  if (host === "substack.com") {
    if (segments[0]?.startsWith("@")) {
      const handle = segments[0].slice(1);
      if (/^[A-Za-z0-9_-]{1,64}$/.test(handle)) return [`https://${handle}.substack.com/feed`];
    }
    return [];
  }

  if (host.endsWith(".substack.com") && host !== "substack.com") {
    return [`https://${host}/feed`];
  }

  if (host === "codeberg.org") {
    if (segments.length >= 2 && SAFE_SEGMENT.test(segments[0]) && SAFE_SEGMENT.test(segments[1])) {
      return [`https://codeberg.org/${segments[0]}/${segments[1]}/releases.rss`];
    }
    return [];
  }

  if (host === "news.ycombinator.com") {
    const first = segments[0]?.toLowerCase();
    if (!first || first === "news") return ["https://news.ycombinator.com/rss"];
    if (first === "newest") return ["https://hnrss.org/newest"];
    if (first === "best") return ["https://hnrss.org/best"];
    if (first === "ask") return ["https://hnrss.org/ask"];
    if (first === "show") return ["https://hnrss.org/show"];
    return [];
  }

  return [];
}

/**
 * Mastodon / Fediverse profiles (`https://instance/@handle`) and tags (`https://instance/tags/name`)
 * expose an RSS feed at `/@handle.rss` or `/tags/name.rss`, often without a `<link rel="alternate">`
 * on their SPA shell. Checked as a fallback after HTML discovery.
 */
export function fediverseFeedCandidate(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
  if (host === "medium.com" || host === "youtube.com" || host === "substack.com" || host === "tiktok.com" || host === "bsky.app" || host === "reddit.com" || host === "x.com" || host === "twitter.com") return null;
  const segments = url.pathname.split("/").filter(Boolean);
  if (segments[0]?.startsWith("@") && /^@[A-Za-z0-9_.-]{1,100}$/.test(segments[0])) {
    return `${url.origin}/${segments[0]}.rss`;
  }
  if (segments[0] === "tags" && segments[1] && /^[A-Za-z0-9_.-]{1,100}$/.test(segments[1])) {
    return `${url.origin}/tags/${segments[1]}.rss`;
  }
  return null;
}

/** Extracts a YouTube channel RSS feed URL from channel page HTML (`/@handle`, `/c/...`, `/user/...`). */
export function youtubeChannelFeedFromHtml(html: string, url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
  if (host !== "youtube.com") return null;
  const match = /"(?:externalId|channelId)"\s*:\s*"(UC[A-Za-z0-9_-]{10,64})"/.exec(html);
  return match ? `https://www.youtube.com/feeds/videos.xml?channel_id=${match[1]}` : null;
}

/** The numeric id of a show on Apple Podcasts (`…/podcast/name/id1204393114`), if the address is one. */
export function applePodcastId(url: URL): string | null {
  if (url.hostname.toLowerCase() !== "podcasts.apple.com") return null;
  return /\/id(\d{4,12})(?:[/?]|$)/.exec(url.pathname)?.[1] ?? null;
}

/** Optional two-letter storefront code from an Apple Podcasts URL (`/de/podcast/...`). */
export function applePodcastCountry(url: URL): string | null {
  if (url.hostname.toLowerCase() !== "podcasts.apple.com") return null;
  return /^\/([a-z]{2})\/podcast\//i.exec(url.pathname)?.[1]?.toLowerCase() ?? null;
}

/** The feed address in the answer of Apple's lookup service, if it names one. */
export function feedUrlFromAppleLookup(body: string): string | null {
  try {
    const parsed = JSON.parse(body) as { results?: Array<{ feedUrl?: unknown }> };
    const feedUrl = parsed.results?.find((result) => typeof result.feedUrl === "string")?.feedUrl;
    return typeof feedUrl === "string" ? feedUrl : null;
  } catch {
    return null;
  }
}
