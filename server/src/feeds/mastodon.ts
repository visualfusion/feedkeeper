import type { RequestPriority } from "./requestGate.js";
import type { ParsedFeed, ParsedFeedItem } from "./feedParser.js";
import { FeedHttpError, fetchFeed } from "./fetcher.js";
import { decodeEntities, deriveTitleFromText, stripHtmlTags } from "./text.js";

const NON_MASTODON_HOSTS = new Set([
  "medium.com",
  "youtube.com",
  "youtu.be",
  "substack.com",
  "tiktok.com",
  "bsky.app",
  "github.com",
  "codeberg.org",
  "reddit.com",
  "threads.net",
  "threads.com",
  "instagram.com",
  "x.com",
  "twitter.com",
]);

const ACCT_PATTERN = /^@([A-Za-z0-9_.-]{1,100}(?:@[A-Za-z0-9.-]{1,253})?)$/;
const TAG_PATTERN = /^([A-Za-z0-9_.-]{1,100})$/;

export type MastodonTarget =
  | { kind: "profile"; origin: string; host: string; acct: string; feedUrl: string }
  | { kind: "tag"; origin: string; host: string; tag: string; feedUrl: string };

export interface MastodonAccount {
  id: string;
  username: string;
  acct: string;
  display_name?: string;
  note?: string;
  url?: string;
  avatar?: string;
  avatar_static?: string;
  header?: string;
  header_static?: string;
}

export interface MastodonMediaAttachment {
  id?: string;
  type: "image" | "video" | "gifv" | "audio" | "unknown" | string;
  url?: string;
  preview_url?: string | null;
  remote_url?: string | null;
  description?: string | null;
  meta?: {
    original?: {
      duration?: number | null;
      width?: number | null;
      height?: number | null;
    };
  } | null;
}

export interface MastodonPreviewCard {
  url?: string;
  title?: string;
  description?: string;
  image?: string | null;
  type?: string;
}

export interface MastodonPoll {
  id?: string;
  expired?: boolean;
  votes_count?: number;
  options?: Array<{ title?: string; votes_count?: number | null }>;
}

export interface MastodonStatus {
  id: string;
  uri?: string;
  url?: string | null;
  created_at?: string;
  account: MastodonAccount;
  content?: string;
  spoiler_text?: string;
  in_reply_to_id?: string | null;
  in_reply_to_account_id?: string | null;
  reblog?: MastodonStatus | null;
  quote?: { quoted_status?: MastodonStatus | null } | null;
  media_attachments?: MastodonMediaAttachment[];
  card?: MastodonPreviewCard | null;
  poll?: MastodonPoll | null;
}

export interface MastodonFeedMeta {
  title: string;
  description?: string;
  link: string;
  avatar?: string;
  header?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function safeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function normalizedHost(url: URL): string {
  return url.hostname.toLowerCase().replace(/^(www|m)\./, "");
}

function isExcludedMastodonHost(url: URL): boolean {
  const host = normalizedHost(url);
  if (NON_MASTODON_HOSTS.has(host)) return true;
  return host.endsWith(".substack.com");
}

/** Recognizes Mastodon/Fediverse profile (`/@user`, `/@user.rss`, `/users/name`) and tag (`/tags/foo`, `/tags/foo.rss`) URLs. */
export function parseMastodonTarget(rawUrl: string | URL): MastodonTarget | null {
  let url: URL;
  try {
    url = rawUrl instanceof URL ? rawUrl : new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (isExcludedMastodonHost(url)) return null;
  const segments = url.pathname.split("/").filter(Boolean);
  if (segments.length === 1) {
    const seg = segments[0]!.replace(/\.rss$/i, "");
    const acctMatch = ACCT_PATTERN.exec(seg);
    if (acctMatch) {
      return {
        kind: "profile",
        origin: url.origin,
        host: url.hostname.toLowerCase(),
        acct: acctMatch[1]!,
        feedUrl: `${url.origin}/@${acctMatch[1]!}.rss`,
      };
    }
  }
  if (segments.length === 2 && segments[0] === "users") {
    const user = segments[1]!.replace(/\.rss$/i, "");
    if (/^[A-Za-z0-9_.-]{1,100}$/.test(user)) {
      return {
        kind: "profile",
        origin: url.origin,
        host: url.hostname.toLowerCase(),
        acct: user,
        feedUrl: `${url.origin}/@${user}.rss`,
      };
    }
  }
  if (segments.length === 2 && segments[0] === "tags") {
    const tag = segments[1]!.replace(/\.rss$/i, "");
    const tagMatch = TAG_PATTERN.exec(tag);
    if (tagMatch) {
      return {
        kind: "tag",
        origin: url.origin,
        host: url.hostname.toLowerCase(),
        tag: tagMatch[1]!,
        feedUrl: `${url.origin}/tags/${encodeURIComponent(tagMatch[1]!)}.rss`,
      };
    }
  }
  return null;
}

export function isMastodonFeedUrl(rawUrl: string | URL): boolean {
  return parseMastodonTarget(rawUrl) !== null;
}

/** Recognizes individual Mastodon status URLs (`/@user/<id>` or `/users/<user>/statuses/<id>`). */
export function isMastodonPostUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false;
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  if (isExcludedMastodonHost(url)) return false;
  return /^\/@[^/]+\/\d{6,}\/?$/i.test(url.pathname) || /^\/users\/[^/]+\/statuses\/\d{6,}\/?$/i.test(url.pathname);
}

/** Unwraps Mastodon's `.invisible` and `.ellipsis` link spans so links read cleanly in RSS readers and plain text. */
export function cleanMastodonHtml(html: string | undefined): string {
  if (!html) return "";
  return html
    .replace(/<span\s+class="(?:invisible|ellipsis)"[^>]*>([\s\S]*?)<\/span>/gi, "$1")
    .trim();
}

function htmlToPlainText(html: string): string {
  const withoutBreaks = html.replace(/<(?:br|\/p|\/div|\/li|\/blockquote)\b[^>]*>/gi, "\n");
  const stripped = stripHtmlTags(withoutBreaks);
  const decoded = decodeEntities(stripped) ?? "";
  return decoded
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");
}

function audioMimeFromUrl(url: string): string {
  const lower = url.toLowerCase();
  if (/\.m4a(?:\?|$)/.test(lower)) return "audio/mp4";
  if (/\.ogg(?:\?|$)|\.oga(?:\?|$)/.test(lower)) return "audio/ogg";
  if (/\.opus(?:\?|$)/.test(lower)) return "audio/opus";
  if (/\.flac(?:\?|$)/.test(lower)) return "audio/flac";
  if (/\.wav(?:\?|$)/.test(lower)) return "audio/wav";
  return "audio/mpeg";
}

function formatMastodonAuthor(account: MastodonAccount, fallbackHost: string): string {
  const display = account.display_name?.trim();
  const handle = account.acct.includes("@") ? account.acct : `${account.acct}@${fallbackHost}`;
  return display ? `${display} (@${handle})` : `@${handle}`;
}

function renderPollHtml(poll: MastodonPoll | null | undefined): string {
  if (!poll?.options?.length) return "";
  const total = typeof poll.votes_count === "number" && poll.votes_count > 0 ? poll.votes_count : 0;
  const rows = poll.options
    .map((option) => {
      const title = escapeHtml(option.title?.trim() || "Option");
      const votes = typeof option.votes_count === "number" ? option.votes_count : null;
      if (votes === null || total === 0) return `<li>${title}</li>`;
      const pct = Math.round((votes / total) * 100);
      return `<li>${title} — ${pct}%</li>`;
    })
    .join("");
  const summary = total > 0 ? `<p><small>${total} votes${poll.expired ? " · Closed" : ""}</small></p>` : "";
  return `<ul>${rows}</ul>${summary}`;
}

function renderMediaHtml(
  attachments: MastodonMediaAttachment[] | undefined,
  mediaOut: { imageUrl: string | null; enclosureUrl: string | null; enclosureType: string | null; enclosureDurationSeconds: number | null },
): string {
  if (!attachments?.length) return "";
  const parts: string[] = [];
  for (const item of attachments) {
    const src = safeHttpUrl(item.url) ?? safeHttpUrl(item.remote_url);
    const preview = safeHttpUrl(item.preview_url);
    const alt = item.description?.trim() ?? "";

    if (item.type === "image" && src) {
      if (!mediaOut.imageUrl) mediaOut.imageUrl = src;
      const caption = alt ? `<figcaption>${escapeHtml(alt)}</figcaption>` : "";
      parts.push(`<figure><img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}">${caption}</figure>`);
      continue;
    }

    if ((item.type === "video" || item.type === "gifv") && src) {
      if (!mediaOut.imageUrl && preview) mediaOut.imageUrl = preview;
      if (!mediaOut.enclosureUrl) {
        mediaOut.enclosureUrl = src;
        mediaOut.enclosureType = "video/mp4";
        const dur = item.meta?.original?.duration;
        if (typeof dur === "number" && Number.isFinite(dur) && dur > 0) {
          mediaOut.enclosureDurationSeconds = Math.round(dur);
        }
      }
      if (alt) parts.push(`<p><small>${escapeHtml(alt)}</small></p>`);
      continue;
    }

    if (item.type === "audio" && src) {
      if (!mediaOut.imageUrl && preview) mediaOut.imageUrl = preview;
      if (!mediaOut.enclosureUrl) {
        mediaOut.enclosureUrl = src;
        mediaOut.enclosureType = audioMimeFromUrl(src);
        const dur = item.meta?.original?.duration;
        if (typeof dur === "number" && Number.isFinite(dur) && dur > 0) {
          mediaOut.enclosureDurationSeconds = Math.round(dur);
        }
      }
      if (alt) parts.push(`<p><small>${escapeHtml(alt)}</small></p>`);
    }
  }
  return parts.join("");
}

function renderCardHtml(
  card: MastodonPreviewCard | null | undefined,
  mediaOut: { imageUrl: string | null },
): string {
  if (!card?.url) return "";
  const href = safeHttpUrl(card.url);
  if (!href) return "";
  const thumb = safeHttpUrl(card.image);
  if (!mediaOut.imageUrl && thumb) mediaOut.imageUrl = thumb;
  let host = "";
  try { host = new URL(href).hostname.replace(/^www\./, ""); } catch { /* ignore */ }
  const title = card.title?.trim() || host || href;
  const desc = card.description?.trim() ? `<p>${escapeHtml(card.description.trim())}</p>` : "";
  const imgHtml = thumb ? `<img src="${escapeHtml(thumb)}" alt="">` : "";
  const meta = host ? `<br><small>${escapeHtml(host)}</small>` : "";
  return `<blockquote>${imgHtml}<p><a href="${escapeHtml(href)}"><strong>${escapeHtml(title)}</strong></a>${meta}</p>${desc}</blockquote>`;
}

function renderStatusHtml(
  status: MastodonStatus,
  fallbackHost: string,
  mediaOut: { imageUrl: string | null; enclosureUrl: string | null; enclosureType: string | null; enclosureDurationSeconds: number | null },
  depth = 0,
): string {
  const parts: string[] = [];
  if (status.spoiler_text?.trim()) {
    parts.push(`<p><strong>CW: ${escapeHtml(status.spoiler_text.trim())}</strong></p>`);
  }
  const bodyHtml = cleanMastodonHtml(status.content);
  if (bodyHtml) parts.push(bodyHtml);
  const mediaHtml = renderMediaHtml(status.media_attachments, mediaOut);
  if (mediaHtml) parts.push(mediaHtml);
  const pollHtml = renderPollHtml(status.poll);
  if (pollHtml) parts.push(pollHtml);
  const cardHtml = renderCardHtml(status.card, mediaOut);
  if (cardHtml) parts.push(cardHtml);

  const quoted = status.quote?.quoted_status;
  if (quoted && depth < 1) {
    const qMedia = { imageUrl: null as string | null, enclosureUrl: null as string | null, enclosureType: null as string | null, enclosureDurationSeconds: null as number | null };
    const qBody = renderStatusHtml(quoted, fallbackHost, qMedia, depth + 1);
    if (!mediaOut.imageUrl && qMedia.imageUrl) mediaOut.imageUrl = qMedia.imageUrl;
    const qAuthor = formatMastodonAuthor(quoted.account, fallbackHost);
    const qUrl = safeHttpUrl(quoted.url ?? quoted.uri);
    const linkLine = qUrl ? `<p><a href="${escapeHtml(qUrl)}">View quoted post</a></p>` : "";
    parts.push(`<blockquote><p><strong>${escapeHtml(qAuthor)}</strong></p>${qBody}${linkLine}</blockquote>`);
  }

  return parts.join("");
}

function fallbackTitleFromStatus(status: MastodonStatus, fallbackHost: string): string | undefined {
  const target = status.reblog ?? status;
  if (target.spoiler_text?.trim()) {
    return deriveTitleFromText(target.spoiler_text);
  }
  const plain = htmlToPlainText(cleanMastodonHtml(target.content));
  const textTitle = deriveTitleFromText(plain);
  if (textTitle) return textTitle;
  if (target.card?.title?.trim()) return deriveTitleFromText(target.card.title);
  const firstAlt = target.media_attachments?.find((m) => m.description?.trim())?.description;
  if (firstAlt) return deriveTitleFromText(firstAlt);
  const firstMedia = target.media_attachments?.[0];
  const handle = target.account.acct.includes("@") ? target.account.acct : `${target.account.acct}@${fallbackHost}`;
  if (firstMedia?.type === "video" || firstMedia?.type === "gifv") return `Video by @${handle}`;
  if (firstMedia?.type === "image") return `Photo by @${handle}`;
  if (firstMedia?.type === "audio") return `Audio by @${handle}`;
  return `Post by @${handle}`;
}

interface ThreadGroup {
  root: MastodonStatus;
  entries: MastodonStatus[];
}

function groupSelfThreads(statuses: MastodonStatus[], profileAccountId?: string): ThreadGroup[] {
  const filtered = profileAccountId
    ? statuses.filter((s) => s.reblog || !s.in_reply_to_id || s.in_reply_to_account_id === profileAccountId)
    : statuses;

  const byId = new Map<string, MastodonStatus>();
  for (const status of filtered) {
    if (!status.reblog) byId.set(status.id, status);
  }

  const rootForId = new Map<string, string>();
  const resolveRoot = (status: MastodonStatus, visiting = new Set<string>()): string => {
    const cached = rootForId.get(status.id);
    if (cached) return cached;
    if (status.reblog || !status.in_reply_to_id || visiting.has(status.id)) {
      rootForId.set(status.id, status.id);
      return status.id;
    }
    visiting.add(status.id);
    const parent = byId.get(status.in_reply_to_id);
    if (parent && parent.account.id === status.account.id && parent.id !== status.id && !visiting.has(parent.id)) {
      const root = resolveRoot(parent, visiting);
      rootForId.set(status.id, root);
      return root;
    }
    rootForId.set(status.id, status.id);
    return status.id;
  };

  const groups = new Map<string, ThreadGroup>();
  const orderedRoots: string[] = [];

  for (const status of filtered) {
    const rootId = resolveRoot(status);
    let group = groups.get(rootId);
    if (!group) {
      group = { root: byId.get(rootId) ?? status, entries: [] };
      groups.set(rootId, group);
      orderedRoots.push(rootId);
    }
    group.entries.push(status);
  }

  return orderedRoots.map((id) => {
    const group = groups.get(id)!;
    group.entries.sort((a, b) => (Date.parse(a.created_at ?? "") || 0) - (Date.parse(b.created_at ?? "") || 0));
    return group;
  });
}

/** Converts a Mastodon REST API account/timeline payload into FeedKeeper's `ParsedFeed` format. */
export function parseMastodonFeedPayload(
  meta: MastodonFeedMeta,
  statuses: MastodonStatus[],
  opts: { host: string; profileAccountId?: string },
): ParsedFeed {
  const groups = groupSelfThreads(statuses, opts.profileAccountId);
  const items: ParsedFeedItem[] = groups.map((group) => {
    const primary = group.root;
    const target = primary.reblog ?? primary;
    const mediaOut = {
      imageUrl: null as string | null,
      enclosureUrl: null as string | null,
      enclosureType: null as string | null,
      enclosureDurationSeconds: null as number | null,
    };

    const htmlParts: string[] = [];
    if (primary.reblog) {
      const booster = primary.account.display_name?.trim() || `@${primary.account.acct}`;
      htmlParts.push(`<p><em>Boosted by ${escapeHtml(booster)}</em></p>`);
    }

    const snippetParts: string[] = [];
    for (const entry of group.entries) {
      const itemTarget = entry.reblog ?? entry;
      const rendered = renderStatusHtml(itemTarget, opts.host, mediaOut);
      if (rendered) htmlParts.push(rendered);
      const plain = htmlToPlainText(cleanMastodonHtml(itemTarget.content));
      if (plain) snippetParts.push(plain);
    }

    const link = safeHttpUrl(primary.url ?? primary.uri ?? target.url ?? target.uri) ?? undefined;
    const guid = link || primary.uri || `${meta.link}/${primary.id}`;
    const contentSnippet = snippetParts.join("\n\n") || target.card?.title?.trim() || undefined;

    return {
      guid,
      title: fallbackTitleFromStatus(primary, opts.host),
      link,
      contentSnippet,
      contentHtml: htmlParts.join("<hr>") || null,
      publishedAt: primary.created_at,
      imageUrl: mediaOut.imageUrl,
      authors: [formatMastodonAuthor(target.account, opts.host)],
      enclosureUrl: mediaOut.enclosureUrl,
      enclosureType: mediaOut.enclosureType,
      enclosureDurationSeconds: mediaOut.enclosureDurationSeconds,
      chaptersUrl: null,
      commentsUrl: null,
    };
  });

  const avatar = safeHttpUrl(meta.avatar);
  const header = safeHttpUrl(meta.header);

  return {
    mimeType: "application/rss+xml",
    title: meta.title,
    description: meta.description,
    link: meta.link,
    icons: avatar ? [avatar] : [],
    logos: header ? [header] : [],
    items,
  };
}

async function fetchJsonOrNull<T>(url: string, opts: { signal?: AbortSignal; priority?: RequestPriority }): Promise<T | null> {
  try {
    const fetched = await fetchFeed(url, { signal: opts.signal, priority: opts.priority });
    if (!fetched.body.trimStart().startsWith("{") && !fetched.body.trimStart().startsWith("[")) return null;
    return JSON.parse(fetched.body) as T;
  } catch (error) {
    // Missing/private Mastodon API endpoints (401/403/404/410) fall back cleanly to RSS/Atom discovery.
    if (error instanceof FeedHttpError && error.status >= 400 && error.status < 500 && error.status !== 429) {
      return null;
    }
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

/**
 * Fetches a Mastodon profile or tag timeline via its public `/api/v1` REST API.
 * Returns `null` when the host does not expose Mastodon API JSON so callers can fall back to standard RSS/Atom.
 */
export async function fetchMastodonFeed(
  rawUrl: string,
  opts: { signal?: AbortSignal; priority?: RequestPriority } = {},
): Promise<ParsedFeed | null> {
  const target = parseMastodonTarget(rawUrl);
  if (!target) return null;

  if (target.kind === "profile") {
    const account = await fetchJsonOrNull<MastodonAccount>(
      `${target.origin}/api/v1/accounts/lookup?acct=${encodeURIComponent(target.acct)}`,
      opts,
    );
    if (!account?.id || !account.username) return null;

    const statuses = await fetchJsonOrNull<MastodonStatus[]>(
      `${target.origin}/api/v1/accounts/${encodeURIComponent(account.id)}/statuses?limit=30`,
      opts,
    );
    if (!Array.isArray(statuses)) return null;

    const fullAcct = account.acct.includes("@") ? account.acct : `${account.acct}@${target.host}`;
    const displayName = account.display_name?.trim();
    const title = displayName ? `${displayName} (@${fullAcct})` : `@${fullAcct}`;
    const description = account.note ? htmlToPlainText(cleanMastodonHtml(account.note)) || undefined : undefined;

    return parseMastodonFeedPayload(
      {
        title,
        description,
        link: safeHttpUrl(account.url) ?? `${target.origin}/@${account.username}`,
        avatar: account.avatar_static || account.avatar,
        header: account.header_static || account.header,
      },
      statuses,
      { host: target.host, profileAccountId: account.id },
    );
  }

  const statuses = await fetchJsonOrNull<MastodonStatus[]>(
    `${target.origin}/api/v1/timelines/tag/${encodeURIComponent(target.tag)}?limit=30`,
    opts,
  );
  if (!Array.isArray(statuses)) return null;

  return parseMastodonFeedPayload(
    {
      title: `#${target.tag} (${target.host})`,
      description: `Public posts tagged #${target.tag} on ${target.host}`,
      link: `${target.origin}/tags/${encodeURIComponent(target.tag)}`,
    },
    statuses,
    { host: target.host },
  );
}
