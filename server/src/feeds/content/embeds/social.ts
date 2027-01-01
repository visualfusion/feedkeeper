import { MASTODON_EMBED_PATH, SOCIAL_PLATFORMS, SOCIAL_QUOTE, type SocialPlatform } from "../patterns/social-platforms.js";
import { type ContentRoot, type ContentRule, type NoiseStats, flat, linkParagraph, parseAddress, pruneEmpty } from "../shared.js";

/** The platform and the address of the single post an address points at, without tracking parameters. */
export function socialPost(source: string): { platform: SocialPlatform; url: string } | null {
  const address = parseAddress(source.trim());
  if (!address || !/^https?:$/.test(address.protocol)) return null;
  const platform = SOCIAL_PLATFORMS.find(candidate => candidate.host.test(address.hostname) && candidate.post.test(address.href));
  if (!platform) return null;
  const keepsQuery = platform.name === "Facebook" || platform.name === "YouTube";
  return {
    platform,
    url: `${address.origin}${address.pathname.replace(/\/embed\/?$/, "/")}${keepsQuery ? address.search : ""}`,
  };
}

/** The post behind an embed iframe, which usually names it in the path or in a parameter. */
export function socialFrameTarget(source: string): { platform: SocialPlatform; url: string } | null {
  const address = parseAddress(source.trim());
  if (!address) return null;
  const host = address.hostname.replace(/^www\./, "");
  const find = (name: string) => SOCIAL_PLATFORMS.find(platform => platform.name === name) as SocialPlatform;
  if (host === "platform.twitter.com" && address.searchParams.get("id")) {
    return { platform: find("X"), url: `https://x.com/i/status/${address.searchParams.get("id")}` };
  }
  if (host === "tiktok.com" && /^\/embed\/(?:v\d\/)?(\d+)/.test(address.pathname)) {
    return { platform: find("TikTok"), url: `https://www.tiktok.com/video/${/(\d+)/.exec(address.pathname)?.[1]}` };
  }
  if (host === "open.spotify.com") {
    const normalized = source.replace("/embed/", "/").replace(/\/video(?=[/?#]|$)/, "");
    return socialPost(normalized);
  }
  if (host === "embed.podcasts.apple.com" && /^https?:$/.test(address.protocol) && address.pathname.includes("/podcast/")) {
    const episodeId = address.searchParams.get("i");
    const query = episodeId && /^\d+$/.test(episodeId) ? `?i=${episodeId}` : "";
    return {
      platform: { name: "Apple Podcasts", host: /podcasts\.apple\.com$/i, post: /.*/, kind: "audio" },
      url: `https://podcasts.apple.com${address.pathname}${query}`,
    };
  }
  if (host === "w.soundcloud.com") {
    const inner = address.searchParams.get("url");
    return inner ? socialPost(inner) : null;
  }
  if (host === "widget.deezer.com") {
    const match = /^\/widget\/(?:dark|light|auto)\/(playlist|album|track|artist|episode|podcast)\/(\d+)(?:\/|$)/i.exec(address.pathname);
    if (!match) return null;
    const kind = match[1]!.toLowerCase();
    const id = match[2]!;
    return {
      platform: { name: "Deezer", host: /(?:^|\.)deezer\.com$/i, post: /.*/, kind: "audio" },
      url: `https://www.deezer.com/${kind}/${id}`,
    };
  }
  if (host === "facebook.com" && /\/plugins\/(?:post|video)\.php$/.test(address.pathname)) {
    const inner = address.searchParams.get("href");
    return inner ? socialPost(inner) : null;
  }
  if (MASTODON_EMBED_PATH.test(address.pathname) && /^https?:$/.test(address.protocol)) {
    return {
      platform: { name: "Mastodon", host: /.*/, post: MASTODON_EMBED_PATH, kind: "social" },
      url: `${address.origin}${address.pathname.replace(/\/embed\/?$/, "")}`,
    };
  }
  return socialPost(source);
}

function excerpt(element: Element): string {
  const text = flat(element.querySelector("p")?.textContent ?? "");
  return text.length > 160 ? `${text.slice(0, 157).trimEnd()}…` : text;
}

/**
 * Posts of social platforms arrive as a placeholder (`<blockquote class="instagram-media">`, `twitter-tweet`, …) that the
 * platform's script fills in, or as an iframe. Without the script the placeholder shows its scaffolding: the platform's
 * logo as a large picture, empty frames and the bar of a quotation. What can be reached stays as one plain link to the
 * post (`data-media="social"`, or `"audio"` for music and podcast players, with `data-source` naming the platform) and
 * what cannot is left out. The post itself is never embedded here: that is for the client to decide.
 */
function resolveSocialEmbeds(root: ContentRoot, stats: NoiseStats): { changed: boolean; links: { link: Element; kind: string; source: string }[] } {
  const links: { link: Element; kind: string; source: string }[] = [];
  let changed = false;
  const count = () => { stats["social"] = (stats["social"] ?? 0) + 1; changed = true; };

  for (const quote of [...root.querySelectorAll(SOCIAL_QUOTE)]) {
    if (!root.contains(quote)) continue;
    const candidates = [quote.getAttribute("cite") ?? "", ...[...quote.querySelectorAll("a[href]")].map(anchor => anchor.getAttribute("href") ?? "")];
    // A tweet names its author's profile before the post: the last address that is a post wins.
    const target = candidates.map(socialPost).filter((found): found is NonNullable<typeof found> => found !== null).pop();
    const parent = quote.parentNode;
    if (!target) {
      quote.remove();
      pruneEmpty(parent);
      count();
      continue;
    }
    const replacement = linkParagraph(quote.ownerDocument, target.url, excerpt(quote) || target.platform.name);
    quote.replaceWith(replacement);
    pruneEmpty(parent);
    links.push({ link: replacement.querySelector("a") as Element, kind: target.platform.kind, source: target.platform.name });
    count();
  }

  for (const frame of [...root.querySelectorAll("iframe")]) {
    const target = socialFrameTarget(frame.getAttribute("src") ?? frame.getAttribute("data-src") ?? "");
    if (!target) continue;
    const parent = frame.parentNode;
    const rawTitle = flat(frame.getAttribute("title"));
    const isGenericWidgetTitle = !rawTitle || /^(?:deezer|spotify|soundcloud|apple podcasts?)[- ]?widget$/i.test(rawTitle) || /^widget$/i.test(rawTitle);
    const replacement = linkParagraph(frame.ownerDocument, target.url, isGenericWidgetTitle ? target.platform.name : rawTitle);
    frame.replaceWith(replacement);
    pruneEmpty(parent);
    links.push({ link: replacement.querySelector("a") as Element, kind: target.platform.kind, source: target.platform.name });
    count();
  }
  return { changed, links };
}

/** Posts of social platforms and audio players become one link to the post. */
export const socialEmbeds: ContentRule = {
  name: "social-embeds",
  description: "Supported social posts and audio players become one marked link.",
  apply(root, stats) {
    const { changed, links } = resolveSocialEmbeds(root, stats);
    links.forEach(({ link, kind, source }) => {
      link.setAttribute("data-media", kind);
      link.setAttribute("data-source", source);
    });
    return changed;
  },
};
