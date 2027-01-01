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

// GitLab uses the same paths for nested groups and projects. Exclude site and repository routes.
const GITLAB_RESERVED = new Set([
  "admin", "api", "assets", "dashboard", "explore", "files", "groups", "health_check", "help", "import", "jwt",
  "login", "oauth", "profile", "projects", "public", "s", "search", "sitemap", "snippets", "unsubscribes", "uploads", "users", "v2",
]);
const GITLAB_PROJECT_RESERVED = new Set([
  "badges", "blame", "blob", "builds", "commits", "create", "create_dir", "edit", "files", "find_file", "new", "preview",
  "raw", "refs", "tree", "update", "wikis",
]);
const DEV_RESERVED = new Set([
  "about", "admin", "api", "calendar", "challenge", "challenges", "checkin", "code-of-conduct", "community",
  "community-moderation", "conferences", "connect", "contact", "curation", "dashboard", "enter", "events", "faq",
  "feed", "help", "latest", "leaderboard", "leadership", "listings", "manifest", "meetups", "menu", "mod", "new",
  "notifications", "orgs", "page", "pod", "podcasts", "privacy", "readinglist", "report-abuse", "rss", "search",
  "security", "serviceworker", "settings", "signout_confirm", "survey", "tag-moderation", "tags", "terms", "top",
  "trends", "users", "videos", "welcome",
]);
const ZENN_RESERVED = new Set([
  "about", "articles", "books", "dashboard", "enter", "explore", "faq", "feed", "guide", "guides", "login", "logout",
  "notifications", "organizations", "privacy", "publications", "scraps", "search", "settings", "signup", "terms",
  "topics", "trending",
]);
const NOTE_RESERVED = new Set([
  "about", "api", "categories", "contests", "explore", "faq", "featured", "hashtag", "hashtags", "help", "interests",
  "login", "magazines", "membership", "memberships", "n", "notes", "notifications", "privacy", "ranking", "rss",
  "search", "settings", "signup", "terms", "topics", "trending",
]);
const QIITA_RESERVED = new Set([
  "about", "advent-calendar", "api", "calendar", "drafts", "explore", "feed", "guidelines", "help", "items", "login",
  "logout", "milestones", "notifications", "official-columns", "official-events", "organizations", "popular-items",
  "privacy", "question-trend", "questions", "search", "settings", "signup", "stock", "stocks", "tags", "terms",
  "timeline", "trend", "users",
]);
const VIMEO_RESERVED = new Set([
  "about", "blog", "categories", "channels", "create", "enterprise", "features", "groups", "help", "home", "join",
  "live", "log_in", "login", "manage", "ondemand", "ott", "pricing", "privacy", "search", "settings", "showcase",
  "showcases", "solutions", "stock", "terms", "upgrade", "upload", "user", "videos", "watch",
]);
const LETTERBOXD_RESERVED = new Set([
  "about", "activity", "actor", "api", "contact", "director", "film", "films", "gift-guide", "help", "invitations",
  "journal", "legal", "list", "lists", "members", "patron", "pro", "search", "settings", "sign-in", "studio", "tags",
  "welcome", "year",
]);
const FORGEJO_RESERVED = new Set([
  "admin", "api", "assets", "explore", "help", "issues", "login", "milestones", "notifications", "org", "pulls",
  "repo", "search", "user", "users",
]);

const YOUTUBE_CHANNEL_ID = /^UC[A-Za-z0-9_-]{10,64}$/;
const SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/;

function hasMetaTag(html: string, attrName: "property" | "name", attrValue: string, contentPattern: RegExp): boolean {
  const head = html.slice(0, 32 * 1024);
  const attrRegex = new RegExp(`\\s${attrName}\\s*=\\s*(?:["']${attrValue}["']|${attrValue}(?=[\\s/>]))`, "i");
  for (const [tag] of head.matchAll(/<meta\s[^>]{1,512}>/gi)) {
    if (!attrRegex.test(tag)) continue;
    const content = /\scontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'/>]+))/i.exec(tag);
    const value = content?.[1] ?? content?.[2] ?? content?.[3];
    if (value !== undefined && contentPattern.test(value.trim())) return true;
  }
  return false;
}

function extractGitLabProjectPath(pathname: string): string | null {
  const project = pathname.replace(/\/$/, "").replace(/\/-\/releases$/, "");
  const parts = project.slice(1).split("/");
  if (parts.length < 2 || GITLAB_RESERVED.has(parts[0].toLowerCase())) return null;
  if (parts.some((part) => !/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/i.test(part) || /\.(git|atom)$/i.test(part))) return null;
  if (parts.slice(1).some((part) => GITLAB_PROJECT_RESERVED.has(part.toLowerCase()))) return null;
  return project;
}

export type UnsupportedPlatform = "x" | "reddit" | "feedly" | "social";

const CLOSED_SOCIAL_HOSTS = new Set([
  "tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com",
  "instagram.com", "www.instagram.com", "m.instagram.com",
  "facebook.com", "www.facebook.com", "m.facebook.com", "mbasic.facebook.com",
  "fb.com", "www.fb.com",
  "threads.net", "www.threads.net", "threads.com", "www.threads.com",
  "linkedin.com", "www.linkedin.com", "m.linkedin.com",
]);

export function unsupportedPlatformErrorCode(platform: UnsupportedPlatform): string {
  switch (platform) {
    case "x":
      return "x_feeds_unsupported";
    case "reddit":
      return "reddit_feeds_unsupported";
    case "feedly":
      return "feedly_feeds_unsupported";
    case "social":
      return "social_feeds_unsupported";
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
  if (CLOSED_SOCIAL_HOSTS.has(host)) return "social";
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

  if (url.host === "gitlab.com") {
    const project = extractGitLabProjectPath(url.pathname);
    return project ? [`https://gitlab.com${project}/-/releases.atom`] : [];
  }

  if (url.host === "dev.to") {
    const tag = /^\/t\/([a-z0-9]{1,30})\/?$/i.exec(url.pathname)?.[1];
    if (tag) return [`https://dev.to/feed/tag/${tag.toLowerCase()}`];
    const user = /^\/([a-z0-9_-]{2,30})\/?$/i.exec(url.pathname)?.[1];
    if (!user || DEV_RESERVED.has(user.toLowerCase())) return [];
    return [`https://dev.to/feed/${user}`];
  }

  if (url.pathname === "/" && /^(?!www\.)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.hashnode\.dev$/.test(url.host)) {
    return [`https://${url.host}/rss.xml`];
  }

  if (url.host === "zenn.dev") {
    const topic = /^\/topics\/([a-z0-9][a-z0-9_-]{0,63})\/?$/i.exec(url.pathname)?.[1];
    if (topic) return [`https://zenn.dev/topics/${topic.toLowerCase()}/feed`];
    const pub = /^\/p\/([a-z0-9][a-z0-9_-]{1,39})\/?$/i.exec(url.pathname)?.[1];
    if (pub) return [`https://zenn.dev/p/${pub}/feed`];
    const user = /^\/([a-z0-9_]{2,40})\/?$/i.exec(url.pathname)?.[1];
    if (!user || ZENN_RESERVED.has(user.toLowerCase())) return [];
    return [`https://zenn.dev/${user}/feed`];
  }

  if (url.host === "note.com") {
    const magazine = /^\/([a-z0-9_]{2,40})\/m\/(m[a-z0-9]{4,32})\/?$/i.exec(url.pathname);
    if (magazine && !NOTE_RESERVED.has(magazine[1].toLowerCase())) {
      return [`https://note.com/${magazine[1]}/m/${magazine[2]}/rss`];
    }
    const user = /^\/([a-z0-9_]{2,40})\/?$/i.exec(url.pathname)?.[1];
    if (!user || NOTE_RESERVED.has(user.toLowerCase())) return [];
    return [`https://note.com/${user}/rss`];
  }

  if (url.host === "qiita.com") {
    const tag = /^\/tags\/([a-z0-9][a-z0-9._-]{0,63})\/?$/i.exec(url.pathname)?.[1];
    if (tag && !tag.includes("..")) return [`https://qiita.com/tags/${tag.toLowerCase()}/feed`];
    const org = /^\/organizations\/([a-z0-9][a-z0-9_-]{0,63})\/?$/i.exec(url.pathname)?.[1];
    if (org) return [`https://qiita.com/organizations/${org}/activities.atom`];
    const user = /^\/([a-z0-9][a-z0-9_-]{0,39})\/?$/i.exec(url.pathname)?.[1];
    if (!user || QIITA_RESERVED.has(user.toLowerCase())) return [];
    return [`https://qiita.com/${user}/feed`];
  }

  if (url.host === "lobste.rs") {
    if (url.pathname === "/") return ["https://lobste.rs/rss"];
    if (/^\/newest\/?$/i.test(url.pathname)) return ["https://lobste.rs/newest.rss"];
    const tag = /^\/t\/([a-z0-9][a-z0-9_-]{0,39})\/?$/i.exec(url.pathname)?.[1];
    if (tag) return [`https://lobste.rs/t/${tag.toLowerCase()}.rss`];
    return [];
  }

  if (host === "vimeo.com") {
    const channel = /^\/channels\/([a-z0-9][a-z0-9_-]{0,63})(?:\/videos)?\/?$/i.exec(url.pathname)?.[1];
    if (channel) return [`https://vimeo.com/channels/${channel}/videos/rss`];
    const user = /^\/([a-z0-9][a-z0-9_-]{1,63})(?:\/videos)?\/?$/i.exec(url.pathname)?.[1];
    if (!user || /^\d+$/.test(user) || VIMEO_RESERVED.has(user.toLowerCase())) return [];
    return [`https://vimeo.com/${user}/videos/rss`];
  }

  if (host === "letterboxd.com") {
    const user = /^\/([a-z0-9_]{2,40})\/?$/i.exec(url.pathname)?.[1];
    if (!user || LETTERBOXD_RESERVED.has(user.toLowerCase())) return [];
    return [`https://letterboxd.com/${user}/rss/`];
  }

  if (url.pathname === "/" && /^(?!www\.|assets\.|static\.|api\.|media\.)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.tumblr\.com$/.test(url.host)) {
    return [`https://${url.host}/rss`];
  }

  if (host === "arxiv.org") {
    const category = /^\/list\/([a-z-]+(?:\.[a-z-]+)?)(?:\/(?:recent|new))?\/?$/i.exec(url.pathname)?.[1];
    if (category) return [`https://rss.arxiv.org/rss/${category}`];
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

/** PeerTube's short profile paths are common elsewhere, so check the platform tag on the page first. */
export function peerTubeFeedFromHtml(html: string, url: URL): string | null {
  const match = /^\/(a|accounts|c|video-channels)\/([a-z0-9][a-z0-9._]{0,49})(?:\/(videos|video-channels))?\/?$/.exec(url.pathname);
  if (!match) return null;
  const [, route, name, tab] = match;
  const account = route === "a" || route === "accounts";
  if (account && name === "peertube") return null; // This system account redirects to the instance's videos.
  if (!account && tab === "video-channels") return null;
  if (!hasMetaTag(html, "property", "og:platform", /^peertube$/i)) return null;
  return `${url.origin}/feeds/videos.xml?${account ? "accountName" : "videoChannelName"}=${name}`;
}

/** Lemmy community and user pages (`/c/<name>`, `/u/<name>`) expose RSS feeds when marked with the Lemmy meta tag. */
export function lemmyFeedFromHtml(html: string, url: URL): string | null {
  const match = /^\/(c|u)\/([a-z0-9_]{2,64})\/?$/i.exec(url.pathname);
  if (!match) return null;
  if (!hasMetaTag(html, "name", "description", /^lemmy$/i)) return null;
  const [, kind, name] = match;
  return kind.toLowerCase() === "c"
    ? `${url.origin}/feeds/c/${name}.xml?sort=Active`
    : `${url.origin}/feeds/u/${name}.xml`;
}

/** Self-hosted GitLab project pages expose a releases Atom feed instead of the default activity feed. */
export function gitlabFeedFromHtml(html: string, url: URL): string | null {
  const project = extractGitLabProjectPath(url.pathname);
  if (!project) return null;
  if (
    !hasMetaTag(html, "property", "og:site_name", /\bgitlab\b/i) &&
    !hasMetaTag(html, "name", "apple-mobile-web-app-title", /^gitlab$/i)
  ) return null;
  return `${url.origin}${project}/-/releases.atom`;
}

/** Self-hosted Forgejo and Gitea repositories expose a releases RSS feed alongside their advertised activity feed. */
export function forgejoFeedFromHtml(html: string, url: URL): string | null {
  const match = /^\/([a-z0-9][a-z0-9._-]{0,63})\/([a-z0-9][a-z0-9._-]{0,99})(?:\/releases)?\/?$/i.exec(url.pathname);
  if (!match) return null;
  const [, owner, repo] = match;
  if (FORGEJO_RESERVED.has(owner.toLowerCase()) || /\.(git|rss|atom|xml|json)$/i.test(repo)) return null;
  const head = html.slice(0, 32 * 1024);
  const isForgejoOrGitea =
    /<html\s[^>]{0,256}\bdata-theme\s*=\s*["'](?:forgejo|gitea)-/i.test(head) ||
    /\bwindow\.config\s*=\s*\{[^}]{1,1500}\bappSubUrl\s*:/i.test(head) ||
    /<script\s[^>]{0,120}\bid\s*=\s*["']global-window-config["'][^>]{0,120}>\{[^}]{0,500}"appSubUrl"\s*:/i.test(head) ||
    hasMetaTag(head, "property", "og:site_name", /\b(?:forgejo|gitea)\b/i);
  if (!isForgejoOrGitea) return null;
  return `${url.origin}/${owner}/${repo}/releases.rss`;
}

/** Collects scoped or release feed candidates implied by platform markers in the fetched HTML. */
export function htmlPlatformFeedCandidates(html: string, url: URL): string[] {
  const raw = [
    peerTubeFeedFromHtml(html, url),
    lemmyFeedFromHtml(html, url),
    gitlabFeedFromHtml(html, url),
    forgejoFeedFromHtml(html, url),
  ];
  const current = url.toString();
  const seen = new Set<string>();
  const results: string[] = [];
  for (const candidate of raw) {
    if (!candidate || candidate === current || seen.has(candidate)) continue;
    seen.add(candidate);
    results.push(candidate);
  }
  return results;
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
