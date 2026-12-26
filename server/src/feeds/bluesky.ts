import type { RequestPriority } from "./requestGate.js";
import type { ParsedFeed, ParsedFeedItem } from "./feedParser.js";
import { fetchFeed } from "./fetcher.js";
import { deriveTitleFromText } from "./text.js";

const BSKY_API = "https://public.api.bsky.app/xrpc";
const ACTOR_PATTERN = /^[A-Za-z0-9._:-]{1,253}$/;
const RKEY_PATTERN = /^[A-Za-z0-9._~:-]{1,128}$/;

export type BlueskyTarget =
  | { kind: "profile"; actor: string; isRssAlias: boolean }
  | { kind: "feed"; actor: string; rkey: string }
  | { kind: "list"; actor: string; rkey: string };

export interface BskyAuthor {
  did: string;
  handle: string;
  displayName?: string;
  avatar?: string;
}

export interface BskyProfile extends BskyAuthor {
  description?: string;
  banner?: string;
}

export interface BskyFacetFeature {
  $type?: string;
  uri?: string;
  did?: string;
  tag?: string;
}

export interface BskyFacet {
  index?: { byteStart?: number; byteEnd?: number };
  features?: BskyFacetFeature[];
}

export interface BskyImage {
  thumb?: string;
  fullsize?: string;
  alt?: string;
}

export interface BskyExternal {
  uri?: string;
  title?: string;
  description?: string;
  thumb?: string;
}

export interface BskyRecordEmbed {
  $type?: string;
  video?: { ref?: { $link?: string }; mimeType?: string };
  media?: { video?: { ref?: { $link?: string }; mimeType?: string } };
}

export interface BskyRecordValue {
  $type?: string;
  text?: string;
  facets?: BskyFacet[];
  createdAt?: string;
  embed?: BskyRecordEmbed;
  reply?: {
    root?: { uri?: string };
    parent?: { uri?: string };
  };
}

export interface BskyViewRecord {
  $type?: string;
  uri?: string;
  author?: BskyAuthor;
  value?: BskyRecordValue;
  indexedAt?: string;
  embeds?: BskyEmbed[];
}

export interface BskyEmbed {
  $type?: string;
  cid?: string;
  images?: BskyImage[];
  external?: BskyExternal;
  playlist?: string;
  thumbnail?: string;
  alt?: string;
  record?: BskyViewRecord & { record?: BskyViewRecord };
  media?: BskyEmbed;
}

export interface BskyPostView {
  uri: string;
  cid?: string;
  author: BskyAuthor;
  record?: BskyRecordValue;
  embed?: BskyEmbed;
  indexedAt?: string;
}

export interface BskyFeedViewPost {
  post: BskyPostView;
  reply?: {
    root?: { uri?: string; author?: BskyAuthor };
    parent?: { uri?: string; author?: BskyAuthor };
  };
  reason?: {
    $type?: string;
    by?: BskyAuthor;
    indexedAt?: string;
  };
}

export interface BskyFeedMeta {
  title: string;
  description?: string;
  link: string;
  avatar?: string;
  banner?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function safeHttpUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Resolves `cdn.bsky.app` image URLs to ATProto PDS `getBlob` URLs so server-side fetches
 * (icons, proxy images, offline archives) bypass BunnyCDN datacenter-IP 403 blocks.
 */
export function bskyBlobUrlFromCdn(raw: string | undefined): string | null {
  const safe = safeHttpUrl(raw);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    if (parsed.hostname.toLowerCase() !== "cdn.bsky.app") return safe;
    const match = /^\/img\/(?:avatar|feed_fullsize|feed_thumbnail)\/plain\/(did:[^/]+)\/([^/@?]+)/i.exec(parsed.pathname);
    if (!match) return safe;
    return `https://bsky.social/xrpc/com.atproto.sync.getBlob?did=${encodeURIComponent(match[1])}&cid=${encodeURIComponent(match[2])}`;
  } catch {
    return safe;
  }
}

function pdsBlobUrl(did: string | undefined, cid: string | undefined): string | null {
  if (!did || !cid) return null;
  return `https://bsky.social/xrpc/com.atproto.sync.getBlob?did=${encodeURIComponent(did)}&cid=${encodeURIComponent(cid)}`;
}

/** Recognizes Bluesky profile, RSS-alias, custom-feed, and list URLs. */
export function parseBlueskyTarget(rawUrl: string | URL): BlueskyTarget | null {
  let url: URL;
  try {
    url = rawUrl instanceof URL ? rawUrl : new URL(rawUrl);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
  if (host !== "bsky.app") return null;
  const segments = url.pathname.split("/").filter(Boolean);
  if (segments[0] !== "profile" || !segments[1] || !ACTOR_PATTERN.test(segments[1])) return null;
  const actor = segments[1];
  if (segments.length === 2 || (segments.length === 3 && segments[2] === "rss")) {
    return { kind: "profile", actor, isRssAlias: segments[2] === "rss" };
  }
  if (segments.length === 4 && segments[2] === "feed" && RKEY_PATTERN.test(segments[3])) {
    return { kind: "feed", actor, rkey: segments[3] };
  }
  if (segments.length === 4 && segments[2] === "lists" && RKEY_PATTERN.test(segments[3])) {
    return { kind: "list", actor, rkey: segments[3] };
  }
  return null;
}

export function isBlueskyFeedUrl(rawUrl: string | URL): boolean {
  return parseBlueskyTarget(rawUrl) !== null;
}

export function isBlueskyPostUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
    return host === "bsky.app" && /^\/profile\/[^/]+\/post\/[^/]+\/?$/i.test(url.pathname);
  } catch {
    return false;
  }
}

/** Converts an AT URI (`at://did/app.bsky.feed.post/rkey`) to a canonical `bsky.app` post URL. */
export function atUriToPostUrl(uri: string | undefined, handleOrDid: string | undefined): string | undefined {
  if (!uri) return undefined;
  const match = /^at:\/\/([^/]+)\/app\.bsky\.feed\.post\/([^/]+)$/.exec(uri);
  if (!match) return undefined;
  const actor = handleOrDid || match[1];
  return `https://bsky.app/profile/${encodeURIComponent(actor)}/post/${encodeURIComponent(match[2])}`;
}

function formatParagraphsHtml(inlineHtml: string): string {
  return inlineHtml
    .split(/\n{2,}/)
    .map((block) => `<p>${block.trim().replace(/\n/g, "<br>")}</p>`)
    .filter((block) => block !== "<p></p>")
    .join("");
}

/**
 * Applies ATProto UTF-8 byte-offset facets (links, mentions, hashtags) to plain post text and formats paragraphs.
 */
export function renderBlueskyTextHtml(text: string, facets?: BskyFacet[]): string {
  if (!text.trim()) return "";
  const buf = Buffer.from(text, "utf8");
  const sorted = (facets ?? [])
    .filter((f) =>
      typeof f.index?.byteStart === "number" &&
      typeof f.index?.byteEnd === "number" &&
      f.index.byteStart >= 0 &&
      f.index.byteEnd > f.index.byteStart &&
      f.index.byteEnd <= buf.length,
    )
    .sort((a, b) => a.index!.byteStart! - b.index!.byteStart!);

  let cursor = 0;
  let inline = "";
  for (const facet of sorted) {
    const start = facet.index!.byteStart!;
    const end = facet.index!.byteEnd!;
    if (start < cursor) continue;
    if (start > cursor) {
      inline += escapeHtml(buf.subarray(cursor, start).toString("utf8"));
    }
    const label = escapeHtml(buf.subarray(start, end).toString("utf8"));
    const feature = facet.features?.[0];
    let href: string | null = null;
    if (feature?.$type === "app.bsky.richtext.facet#link") {
      href = safeHttpUrl(feature.uri);
    } else if (feature?.$type === "app.bsky.richtext.facet#mention" && feature.did) {
      href = `https://bsky.app/profile/${encodeURIComponent(feature.did)}`;
    } else if (feature?.$type === "app.bsky.richtext.facet#tag" && feature.tag) {
      href = `https://bsky.app/hashtag/${encodeURIComponent(feature.tag)}`;
    }
    inline += href ? `<a href="${escapeHtml(href)}">${label}</a>` : label;
    cursor = end;
  }
  if (cursor < buf.length) {
    inline += escapeHtml(buf.subarray(cursor).toString("utf8"));
  }
  return formatParagraphsHtml(inline);
}

function renderEmbedHtml(
  embed: BskyEmbed | undefined,
  postUrl: string | undefined,
  mediaOut: { imageUrl: string | null; enclosureUrl: string | null; enclosureType: string | null },
  authorDid?: string,
  recordEmbed?: BskyRecordEmbed,
  depth = 0,
): string {
  if (!embed || depth > 2) return "";
  const type = embed.$type ?? "";

  if (type.startsWith("app.bsky.embed.images") && Array.isArray(embed.images)) {
    return embed.images
      .map((img) => {
        const src = bskyBlobUrlFromCdn(img.fullsize) ?? bskyBlobUrlFromCdn(img.thumb);
        if (!src) return "";
        if (!mediaOut.imageUrl) mediaOut.imageUrl = src;
        const alt = img.alt?.trim() ?? "";
        const caption = alt ? `<figcaption>${escapeHtml(alt)}</figcaption>` : "";
        return `<figure><img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}">${caption}</figure>`;
      })
      .join("");
  }

  if (type.startsWith("app.bsky.embed.external") && embed.external) {
    const ext = embed.external;
    const href = safeHttpUrl(ext.uri);
    if (!href) return "";
    const thumb = bskyBlobUrlFromCdn(ext.thumb);
    if (!mediaOut.imageUrl && thumb) mediaOut.imageUrl = thumb;
    let host = "";
    try { host = new URL(href).hostname.replace(/^www\./, ""); } catch { /* ignore */ }
    const title = ext.title?.trim() || host || href;
    const desc = ext.description?.trim() ? `<p>${escapeHtml(ext.description.trim())}</p>` : "";
    const imgHtml = thumb ? `<img src="${escapeHtml(thumb)}" alt="">` : "";
    const meta = host ? `<br><small>${escapeHtml(host)}</small>` : "";
    return `<blockquote>${imgHtml}<p><a href="${escapeHtml(href)}"><strong>${escapeHtml(title)}</strong></a>${meta}</p>${desc}</blockquote>`;
  }

  if (type.startsWith("app.bsky.embed.video")) {
    const thumb = safeHttpUrl(embed.thumbnail);
    const videoCid = recordEmbed?.video?.ref?.$link ?? recordEmbed?.media?.video?.ref?.$link ?? embed.cid;
    const mp4 = pdsBlobUrl(authorDid, videoCid);
    const playlist = safeHttpUrl(embed.playlist);
    if (!mediaOut.imageUrl && thumb) mediaOut.imageUrl = thumb;
    if (!mediaOut.enclosureUrl) {
      if (mp4) {
        mediaOut.enclosureUrl = mp4;
        mediaOut.enclosureType = recordEmbed?.video?.mimeType || recordEmbed?.media?.video?.mimeType || "video/mp4";
      } else if (playlist) {
        mediaOut.enclosureUrl = playlist;
        mediaOut.enclosureType = "application/x-mpegURL";
      }
    }
    if (!mediaOut.enclosureUrl && postUrl) {
      return `<p><a href="${escapeHtml(postUrl)}">Watch video on Bluesky</a></p>`;
    }
    return "";
  }

  if (type.startsWith("app.bsky.embed.recordWithMedia")) {
    const mediaHtml = renderEmbedHtml(embed.media, postUrl, mediaOut, authorDid, recordEmbed, depth + 1);
    const recordHtml = embed.record ? renderEmbedHtml({ $type: "app.bsky.embed.record#view", record: embed.record }, postUrl, mediaOut, undefined, undefined, depth + 1) : "";
    return `${mediaHtml}${recordHtml}`;
  }

  if (type.startsWith("app.bsky.embed.record") && embed.record) {
    const rec = embed.record.record ?? embed.record;
    if (!rec.author && !rec.value?.text) return "";
    const authorName = rec.author?.displayName?.trim() || (rec.author?.handle ? `@${rec.author.handle}` : "Bluesky user");
    const authorHandle = rec.author?.handle ? ` (@${rec.author.handle})` : "";
    const quoteUrl = atUriToPostUrl(rec.uri, rec.author?.handle);
    const quoteText = rec.value?.text ? renderBlueskyTextHtml(rec.value.text, rec.value.facets) : "";
    const quoteEmbeds = (rec.embeds ?? [])
      .map((nested) => renderEmbedHtml(nested, quoteUrl, mediaOut, rec.author?.did, rec.value?.embed, depth + 1))
      .join("");
    const linkLine = quoteUrl ? `<p><a href="${escapeHtml(quoteUrl)}">View quoted post</a></p>` : "";
    return `<blockquote><p><strong>${escapeHtml(authorName)}</strong>${escapeHtml(authorHandle)}</p>${quoteText}${quoteEmbeds}${linkLine}</blockquote>`;
  }

  return "";
}

function fallbackTitleFromPost(post: BskyPostView): string | undefined {
  const textTitle = deriveTitleFromText(post.record?.text);
  if (textTitle) return textTitle;
  const embed = post.embed;
  if (embed?.external?.title?.trim()) return deriveTitleFromText(embed.external.title);
  if (embed?.images?.[0]?.alt?.trim()) return deriveTitleFromText(embed.images[0].alt);
  if (embed?.alt?.trim()) return deriveTitleFromText(embed.alt);
  if (embed?.$type?.startsWith("app.bsky.embed.video")) {
    return `Video by @${post.author.handle}`;
  }
  if (embed?.$type?.startsWith("app.bsky.embed.images")) {
    return `Photo by @${post.author.handle}`;
  }
  return `Post by @${post.author.handle}`;
}

interface ThreadGroup {
  rootEntry: BskyFeedViewPost;
  entries: BskyFeedViewPost[];
}

/**
 * Merges consecutive self-replies by the same author within a feed batch into one chronological thread article.
 */
function groupSelfThreads(feed: BskyFeedViewPost[]): ThreadGroup[] {
  const byUri = new Map<string, BskyFeedViewPost>();
  for (const entry of feed) {
    if (!entry.reason) byUri.set(entry.post.uri, entry);
  }

  const rootForUri = new Map<string, string>();
  const resolveSelfRoot = (entry: BskyFeedViewPost, visiting = new Set<string>()): string => {
    const cached = rootForUri.get(entry.post.uri);
    if (cached) return cached;
    if (entry.reason || visiting.has(entry.post.uri)) {
      rootForUri.set(entry.post.uri, entry.post.uri);
      return entry.post.uri;
    }
    visiting.add(entry.post.uri);
    const parentUri = entry.reply?.parent?.uri ?? entry.post.record?.reply?.parent?.uri;
    const parent = parentUri ? byUri.get(parentUri) : undefined;
    if (parent && parent.post.author.did === entry.post.author.did && parent.post.uri !== entry.post.uri && !visiting.has(parent.post.uri)) {
      const root = resolveSelfRoot(parent, visiting);
      rootForUri.set(entry.post.uri, root);
      return root;
    }
    rootForUri.set(entry.post.uri, entry.post.uri);
    return entry.post.uri;
  };

  const groups = new Map<string, ThreadGroup>();
  const orderedRoots: string[] = [];

  for (const entry of feed) {
    const rootUri = resolveSelfRoot(entry);
    let group = groups.get(rootUri);
    if (!group) {
      const rootEntry = byUri.get(rootUri) ?? entry;
      group = { rootEntry, entries: [] };
      groups.set(rootUri, group);
      orderedRoots.push(rootUri);
    }
    group.entries.push(entry);
  }

  return orderedRoots.map((uri) => {
    const group = groups.get(uri)!;
    group.entries.sort((a, b) => {
      const ta = Date.parse(a.post.record?.createdAt ?? a.post.indexedAt ?? "") || 0;
      const tb = Date.parse(b.post.record?.createdAt ?? b.post.indexedAt ?? "") || 0;
      return ta - tb;
    });
    return group;
  });
}

/** Converts an ATProto feed response + metadata into FeedKeeper's `ParsedFeed` format. */
export function parseBlueskyFeedPayload(meta: BskyFeedMeta, feedEntries: BskyFeedViewPost[]): ParsedFeed {
  const groups = groupSelfThreads(feedEntries);
  const items: ParsedFeedItem[] = groups.map((group) => {
    const primary = group.rootEntry;
    const post = primary.post;
    const postUrl = atUriToPostUrl(post.uri, post.author.handle);
    const mediaOut = {
      imageUrl: null as string | null,
      enclosureUrl: null as string | null,
      enclosureType: null as string | null,
    };

    const partsHtml: string[] = [];
    if (primary.reason?.$type === "app.bsky.feed.defs#reasonRepost" && primary.reason.by) {
      const byName = primary.reason.by.displayName?.trim() || `@${primary.reason.by.handle}`;
      partsHtml.push(`<p><em>Reposted by ${escapeHtml(byName)}</em></p>`);
    }

    for (const entry of group.entries) {
      const partUrl = atUriToPostUrl(entry.post.uri, entry.post.author.handle);
      const textHtml = renderBlueskyTextHtml(entry.post.record?.text ?? "", entry.post.record?.facets);
      const embedHtml = renderEmbedHtml(entry.post.embed, partUrl, mediaOut, entry.post.author.did, entry.post.record?.embed);
      const combined = `${textHtml}${embedHtml}`;
      if (combined) partsHtml.push(combined);
    }

    const snippetParts = group.entries
      .map((e) => e.post.record?.text?.trim())
      .filter((t): t is string => Boolean(t));
    const contentSnippet = snippetParts.join("\n\n") || post.embed?.external?.title?.trim() || undefined;
    const authorDisplay = post.author.displayName?.trim()
      ? `${post.author.displayName.trim()} (@${post.author.handle})`
      : `@${post.author.handle}`;

    return {
      guid: post.uri,
      title: fallbackTitleFromPost(post),
      link: postUrl,
      contentSnippet,
      contentHtml: partsHtml.join("<hr>") || null,
      publishedAt: post.record?.createdAt ?? post.indexedAt,
      imageUrl: mediaOut.imageUrl,
      authors: [authorDisplay],
      enclosureUrl: mediaOut.enclosureUrl,
      enclosureType: mediaOut.enclosureType,
      enclosureDurationSeconds: null,
      chaptersUrl: null,
      commentsUrl: null,
    };
  });

  const resolvedAvatar = bskyBlobUrlFromCdn(meta.avatar);
  const icons = resolvedAvatar ? [resolvedAvatar] : [];
  const resolvedBanner = bskyBlobUrlFromCdn(meta.banner);

  return {
    mimeType: "application/rss+xml",
    title: meta.title,
    description: meta.description,
    link: meta.link,
    icons,
    logos: resolvedBanner ? [resolvedBanner] : [],
    items,
  };
}

async function fetchJson<T>(url: string, opts: { signal?: AbortSignal; priority?: RequestPriority }): Promise<T> {
  const fetched = await fetchFeed(url, { signal: opts.signal, priority: opts.priority });
  return JSON.parse(fetched.body) as T;
}

async function resolveActorDid(actor: string, opts: { signal?: AbortSignal; priority?: RequestPriority }): Promise<string> {
  if (actor.startsWith("did:")) return actor;
  const resolved = await fetchJson<{ did?: string }>(
    `${BSKY_API}/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(actor)}`,
    opts,
  );
  if (!resolved.did) throw new Error(`Could not resolve Bluesky handle: ${actor}`);
  return resolved.did;
}

/** Fetches a Bluesky profile, custom feed, or list via the public AppView API and returns a `ParsedFeed`. */
export async function fetchBlueskyFeed(
  rawUrl: string,
  opts: { signal?: AbortSignal; priority?: RequestPriority } = {},
): Promise<ParsedFeed> {
  const target = parseBlueskyTarget(rawUrl);
  if (!target) throw new Error(`Unsupported Bluesky feed URL: ${rawUrl}`);

  if (target.kind === "profile") {
    const actor = encodeURIComponent(target.actor);
    const [profile, feedRes] = await Promise.all([
      fetchJson<BskyProfile>(`${BSKY_API}/app.bsky.actor.getProfile?actor=${actor}`, opts),
      fetchJson<{ feed?: BskyFeedViewPost[] }>(
        `${BSKY_API}/app.bsky.feed.getAuthorFeed?actor=${actor}&limit=30&filter=posts_and_author_threads`,
        opts,
      ),
    ]);
    const displayName = profile.displayName?.trim();
    const title = displayName ? `${displayName} (@${profile.handle})` : `@${profile.handle}`;
    return parseBlueskyFeedPayload(
      {
        title,
        description: profile.description?.trim() || undefined,
        link: `https://bsky.app/profile/${encodeURIComponent(profile.handle)}`,
        avatar: bskyBlobUrlFromCdn(profile.avatar) ?? undefined,
        banner: bskyBlobUrlFromCdn(profile.banner) ?? undefined,
      },
      feedRes.feed ?? [],
    );
  }

  const did = await resolveActorDid(target.actor, opts);

  if (target.kind === "feed") {
    const atUri = `at://${did}/app.bsky.feed.generator/${target.rkey}`;
    const encoded = encodeURIComponent(atUri);
    const [genRes, feedRes] = await Promise.all([
      fetchJson<{ view?: { displayName?: string; description?: string; avatar?: string; creator?: BskyAuthor } }>(
        `${BSKY_API}/app.bsky.feed.getFeedGenerator?feed=${encoded}`,
        opts,
      ),
      fetchJson<{ feed?: BskyFeedViewPost[] }>(`${BSKY_API}/app.bsky.feed.getFeed?feed=${encoded}&limit=30`, opts),
    ]);
    const view = genRes.view;
    const creatorHandle = view?.creator?.handle || target.actor;
    const name = view?.displayName?.trim() || target.rkey;
    return parseBlueskyFeedPayload(
      {
        title: `${name} (@${creatorHandle})`,
        description: view?.description?.trim() || undefined,
        link: `https://bsky.app/profile/${encodeURIComponent(creatorHandle)}/feed/${encodeURIComponent(target.rkey)}`,
        avatar: bskyBlobUrlFromCdn(view?.avatar ?? view?.creator?.avatar) ?? undefined,
      },
      feedRes.feed ?? [],
    );
  }

  const atUri = `at://${did}/app.bsky.graph.list/${target.rkey}`;
  const encoded = encodeURIComponent(atUri);
  const [listRes, feedRes] = await Promise.all([
    fetchJson<{ list?: { name?: string; description?: string; avatar?: string; creator?: BskyAuthor } }>(
      `${BSKY_API}/app.bsky.graph.getList?list=${encoded}&limit=1`,
      opts,
    ),
    fetchJson<{ feed?: BskyFeedViewPost[] }>(`${BSKY_API}/app.bsky.graph.getListFeed?list=${encoded}&limit=30`, opts),
  ]);
  const list = listRes.list;
  const creatorHandle = list?.creator?.handle || target.actor;
  const name = list?.name?.trim() || target.rkey;
  return parseBlueskyFeedPayload(
    {
      title: `${name} (@${creatorHandle})`,
      description: list?.description?.trim() || undefined,
      link: `https://bsky.app/profile/${encodeURIComponent(creatorHandle)}/lists/${encodeURIComponent(target.rkey)}`,
      avatar: bskyBlobUrlFromCdn(list?.avatar ?? list?.creator?.avatar) ?? undefined,
    },
    feedRes.feed ?? [],
  );
}
