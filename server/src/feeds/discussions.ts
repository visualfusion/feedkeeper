import { JSDOM } from "jsdom";
import { assertPublicFeedUrl } from "./blockedHosts.js";
import { fetchFeed } from "./fetcher.js";
import { findItemForUser } from "./repository.js";
import { hackerNewsItemId } from "./articleContent.js";

export { hackerNewsItemId };

export type DiscussionProvider = "hackernews" | "lobsters" | "lemmy";

export interface DiscussionComment {
  id: string;
  author: string | null;
  createdAt: string | null;
  textHtml: string;
  children: DiscussionComment[];
}

export interface DiscussionThread {
  provider: DiscussionProvider;
  url: string;
  title: string | null;
  author: string | null;
  points: number | null;
  commentCount: number;
  createdAt: string | null;
  textHtml: string | null;
  comments: DiscussionComment[];
}

export interface LemmyPostTarget {
  origin: string;
  postId: string;
  canonicalUrl: string;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_LIMIT = 100;
const discussionCache = new Map<string, { expiresAt: number; discussion: DiscussionThread }>();

const ALLOWED_TAGS = new Set(["P", "A", "I", "EM", "B", "STRONG", "CODE", "PRE", "BLOCKQUOTE", "BR", "UL", "OL", "LI"]);
const DROPPED_TAGS = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "FORM", "INPUT", "BUTTON"]);

function sanitizeHref(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function sanitizeNode(node: Node, doc: Document): Node | null {
  if (node.nodeType === 3) return doc.createTextNode(node.textContent ?? "");
  if (node.nodeType !== 1) return null;

  const element = node as Element;
  const tag = element.tagName.toUpperCase();
  if (DROPPED_TAGS.has(tag)) return null;

  if (!ALLOWED_TAGS.has(tag)) {
    const fragment = doc.createDocumentFragment();
    for (const child of element.childNodes) {
      const cleaned = sanitizeNode(child, doc);
      if (cleaned) fragment.appendChild(cleaned);
    }
    return fragment;
  }

  const clean = doc.createElement(tag.toLowerCase());
  if (tag === "A") {
    const href = sanitizeHref(element.getAttribute("href"));
    if (href) {
      clean.setAttribute("href", href);
      clean.setAttribute("rel", "nofollow noreferrer");
    }
  }
  for (const child of element.childNodes) {
    const cleaned = sanitizeNode(child, doc);
    if (cleaned) clean.appendChild(cleaned);
  }
  return clean;
}

export function sanitizeDiscussionHtml(rawHtml: string | null | undefined): string {
  if (!rawHtml || !rawHtml.trim()) return "";
  const dom = new JSDOM(`<!doctype html><body>${rawHtml}</body>`);
  const doc = dom.window.document;
  const container = doc.createElement("div");
  for (const child of [...doc.body.childNodes]) {
    const cleaned = sanitizeNode(child, doc);
    if (cleaned) container.appendChild(cleaned);
  }
  return container.innerHTML.trim();
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatInlineMarkdown(escapedText: string): string {
  const codeTokens: string[] = [];
  let text = escapedText.replace(/`([^`\n]+)`/g, (_, code: string) => {
    const index = codeTokens.length;
    codeTokens.push(`<code>${code}</code>`);
    return `\u0000CODE${index}\u0000`;
  });

  const linkTokens: string[] = [];
  text = text.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label: string, rawUrl: string) => {
    const unescaped = rawUrl.replace(/&amp;/g, "&");
    const safe = sanitizeHref(unescaped);
    if (!safe) return `${label} (${rawUrl})`;
    const index = linkTokens.length;
    linkTokens.push(`<a href="${escapeHtml(safe)}" rel="nofollow noreferrer">${label}</a>`);
    return `\u0000LINK${index}\u0000`;
  });

  text = text.replace(/https?:\/\/[^\s<>"')]+/g, (rawUrl: string) => {
    const trimmed = rawUrl.replace(/[.,;:!?]+$/, "");
    const suffix = rawUrl.slice(trimmed.length);
    const unescaped = trimmed.replace(/&amp;/g, "&");
    const safe = sanitizeHref(unescaped);
    if (!safe) return rawUrl;
    const index = linkTokens.length;
    linkTokens.push(`<a href="${escapeHtml(safe)}" rel="nofollow noreferrer">${trimmed}</a>`);
    return `\u0000LINK${index}\u0000${suffix}`;
  });

  text = text.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, "$1<em>$2</em>");

  text = text.replace(/\u0000LINK(\d+)\u0000/g, (_, idx: string) => linkTokens[Number(idx)] ?? "");
  text = text.replace(/\u0000CODE(\d+)\u0000/g, (_, idx: string) => codeTokens[Number(idx)] ?? "");
  return text;
}

/** Converts Lemmy Markdown comments into sanitized reader-safe discussion HTML without extra dependencies. */
export function markdownToDiscussionHtml(markdown: string | null | undefined): string {
  if (!markdown || !markdown.trim()) return "";
  const normalized = markdown.replace(/\r\n?/g, "\n").trim();
  const blocks: string[] = [];
  const fenceRegex = /```(?:[^\n]*)\n([\s\S]*?)```/g;
  let lastIndex = 0;

  const pushProse = (segment: string) => {
    const trimmed = segment.trim();
    if (!trimmed) return;
    for (const rawBlock of trimmed.split(/\n{2,}/)) {
      const lines = rawBlock.split("\n");
      if (lines.every((line) => /^\s*>/.test(line))) {
        const inner = lines.map((line) => line.replace(/^\s*>\s?/, "")).join("\n");
        const rendered = formatInlineMarkdown(escapeHtml(inner)).replace(/\n/g, "<br>");
        blocks.push(`<blockquote><p>${rendered}</p></blockquote>`);
      } else {
        const rendered = formatInlineMarkdown(escapeHtml(rawBlock)).replace(/\n/g, "<br>");
        blocks.push(`<p>${rendered}</p>`);
      }
    }
  };

  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(normalized)) !== null) {
    pushProse(normalized.slice(lastIndex, match.index));
    blocks.push(`<pre><code>${escapeHtml(match[1].replace(/\n$/, ""))}</code></pre>`);
    lastIndex = fenceRegex.lastIndex;
  }
  pushProse(normalized.slice(lastIndex));

  return sanitizeDiscussionHtml(blocks.join(""));
}

/** Extracts a Lobsters story short ID from URLs such as `https://lobste.rs/s/y8xygr` or with a slug. */
export function lobstersItemId(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.hostname.toLowerCase() !== "lobste.rs") return null;
    const match = /^\/s\/([a-z0-9]{4,16})(?:\/[^/]+)?\/?$/i.exec(parsed.pathname);
    return match ? match[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

/** Extracts a Lemmy post target only when the item belongs to a matching Lemmy RSS feed on the same origin. */
export function lemmyPostTarget(rawUrl: string | null | undefined, feedUrl?: string | null): LemmyPostTarget | null {
  if (!rawUrl || !feedUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    const parsedFeed = new URL(feedUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.origin !== parsedFeed.origin) return null;
    if (!/^\/feeds\/(?:c\/[^/]+|u\/[^/]+|all|local)\.xml$/i.test(parsedFeed.pathname)) return null;
    const match = /^\/post\/(\d{1,12})\/?$/.exec(parsed.pathname);
    if (!match) return null;
    const postId = match[1];
    return { origin: parsed.origin, postId, canonicalUrl: `${parsed.origin}/post/${postId}` };
  } catch {
    return null;
  }
}

/** Determines whether an item supports a native discussion thread and which provider serves it. */
export function discussionProviderForItem(item: {
  comments_url?: string | null;
  link?: string | null;
  feed_url?: string | null;
}): DiscussionProvider | null {
  if (hackerNewsItemId(item.comments_url) ?? hackerNewsItemId(item.link)) return "hackernews";
  if (lobstersItemId(item.comments_url) ?? lobstersItemId(item.link)) return "lobsters";
  if (lemmyPostTarget(item.comments_url ?? item.link, item.feed_url)) return "lemmy";
  return null;
}

interface AlgoliaItem {
  id?: number | string;
  title?: string | null;
  author?: string | null;
  points?: number | null;
  created_at?: string | null;
  text?: string | null;
  deleted?: boolean;
  dead?: boolean;
  children?: unknown[];
}

function parseCommentNodes(rawChildren: unknown): { comments: DiscussionComment[]; count: number } {
  if (!Array.isArray(rawChildren)) return { comments: [], count: 0 };

  const comments: DiscussionComment[] = [];
  let totalCount = 0;

  for (const entry of rawChildren) {
    if (typeof entry !== "object" || entry === null) continue;
    const node = entry as AlgoliaItem;
    const nested = parseCommentNodes(node.children);

    const id = node.id !== undefined && node.id !== null ? String(node.id) : "";
    const isDeleted = Boolean(node.deleted || node.dead);
    const textHtml = isDeleted ? "" : sanitizeDiscussionHtml(typeof node.text === "string" ? node.text : null);

    if (!id || (!textHtml && nested.comments.length === 0)) continue;

    if (!textHtml && nested.comments.length > 0) {
      comments.push(...nested.comments);
      totalCount += nested.count;
      continue;
    }

    comments.push({
      id,
      author: typeof node.author === "string" && node.author.trim() ? node.author.trim() : null,
      createdAt: typeof node.created_at === "string" && node.created_at.trim() ? node.created_at.trim() : null,
      textHtml,
      children: nested.comments,
    });
    totalCount += 1 + nested.count;
  }

  return { comments, count: totalCount };
}

export function parseAlgoliaHackerNewsDiscussion(body: string, canonicalUrl: string): DiscussionThread {
  const parsed: unknown = JSON.parse(body);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Invalid Hacker News discussion payload");
  }
  const root = parsed as AlgoliaItem;
  const { comments, count } = parseCommentNodes(root.children);
  const textHtml = sanitizeDiscussionHtml(typeof root.text === "string" ? root.text : null);

  return {
    provider: "hackernews",
    url: canonicalUrl,
    title: typeof root.title === "string" && root.title.trim() ? root.title.trim() : null,
    author: typeof root.author === "string" && root.author.trim() ? root.author.trim() : null,
    points: typeof root.points === "number" && Number.isFinite(root.points) ? Math.max(0, Math.round(root.points)) : null,
    commentCount: count,
    createdAt: typeof root.created_at === "string" && root.created_at.trim() ? root.created_at.trim() : null,
    textHtml: textHtml || null,
    comments,
  };
}

interface LobstersCommentNode {
  short_id?: string | null;
  parent_comment?: string | null;
  commenting_user?: string | null;
  created_at?: string | null;
  comment?: string | null;
  is_deleted?: boolean;
  is_moderated?: boolean;
}

interface LobstersStoryPayload {
  title?: string | null;
  submitter_user?: string | null;
  score?: number | null;
  created_at?: string | null;
  description?: string | null;
  comments?: unknown[];
}

export function parseLobstersDiscussion(body: string, canonicalUrl: string): DiscussionThread {
  const parsed: unknown = JSON.parse(body);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Invalid Lobsters discussion payload");
  }
  const story = parsed as LobstersStoryPayload;
  const rawComments = Array.isArray(story.comments) ? story.comments : [];

  const childrenByParent = new Map<string | null, LobstersCommentNode[]>();
  const validIds = new Set<string>();
  for (const entry of rawComments) {
    if (typeof entry !== "object" || entry === null) continue;
    const node = entry as LobstersCommentNode;
    if (typeof node.short_id === "string" && node.short_id.trim()) {
      validIds.add(node.short_id.trim());
    }
  }
  for (const entry of rawComments) {
    if (typeof entry !== "object" || entry === null) continue;
    const node = entry as LobstersCommentNode;
    if (typeof node.short_id !== "string" || !node.short_id.trim()) continue;
    const rawParent = typeof node.parent_comment === "string" && node.parent_comment.trim() ? node.parent_comment.trim() : null;
    const parentKey = rawParent && validIds.has(rawParent) ? rawParent : null;
    const bucket = childrenByParent.get(parentKey);
    if (bucket) bucket.push(node);
    else childrenByParent.set(parentKey, [node]);
  }

  const buildTree = (parentKey: string | null, visited: Set<string>): { comments: DiscussionComment[]; count: number } => {
    const entries = childrenByParent.get(parentKey) ?? [];
    const comments: DiscussionComment[] = [];
    let totalCount = 0;

    for (const node of entries) {
      const id = node.short_id!.trim();
      if (visited.has(id)) continue;
      visited.add(id);

      const nested = buildTree(id, visited);
      const isHidden = Boolean(node.is_deleted || node.is_moderated);
      const textHtml = isHidden ? "" : sanitizeDiscussionHtml(typeof node.comment === "string" ? node.comment : null);

      if (!textHtml && nested.comments.length === 0) continue;
      if (!textHtml && nested.comments.length > 0) {
        comments.push(...nested.comments);
        totalCount += nested.count;
        continue;
      }

      comments.push({
        id,
        author: typeof node.commenting_user === "string" && node.commenting_user.trim() ? node.commenting_user.trim() : null,
        createdAt: typeof node.created_at === "string" && node.created_at.trim() ? node.created_at.trim() : null,
        textHtml,
        children: nested.comments,
      });
      totalCount += 1 + nested.count;
    }

    return { comments, count: totalCount };
  };

  const { comments, count } = buildTree(null, new Set<string>());
  const textHtml = sanitizeDiscussionHtml(typeof story.description === "string" ? story.description : null);

  return {
    provider: "lobsters",
    url: canonicalUrl,
    title: typeof story.title === "string" && story.title.trim() ? story.title.trim() : null,
    author: typeof story.submitter_user === "string" && story.submitter_user.trim() ? story.submitter_user.trim() : null,
    points: typeof story.score === "number" && Number.isFinite(story.score) ? Math.max(0, Math.round(story.score)) : null,
    commentCount: count,
    createdAt: typeof story.created_at === "string" && story.created_at.trim() ? story.created_at.trim() : null,
    textHtml: textHtml || null,
    comments,
  };
}

interface LemmyPostView {
  post?: {
    name?: string | null;
    body?: string | null;
    published?: string | null;
  };
  creator?: {
    name?: string | null;
  };
  counts?: {
    score?: number | null;
  };
}

interface LemmyCommentEntry {
  comment?: {
    id?: number | string;
    path?: string | null;
    content?: string | null;
    published?: string | null;
    deleted?: boolean;
    removed?: boolean;
  };
  creator?: {
    name?: string | null;
  };
}

export function parseLemmyDiscussion(postBody: string, commentsBody: string, canonicalUrl: string): DiscussionThread {
  const parsedPost: unknown = JSON.parse(postBody);
  const parsedComments: unknown = JSON.parse(commentsBody);
  if (typeof parsedPost !== "object" || parsedPost === null || Array.isArray(parsedPost)) {
    throw new Error("Invalid Lemmy post payload");
  }
  if (typeof parsedComments !== "object" || parsedComments === null || Array.isArray(parsedComments)) {
    throw new Error("Invalid Lemmy comments payload");
  }

  const postView = (parsedPost as { post_view?: LemmyPostView }).post_view;
  const rawComments = Array.isArray((parsedComments as { comments?: unknown[] }).comments)
    ? ((parsedComments as { comments: unknown[] }).comments)
    : [];

  const childrenByParent = new Map<string | null, LemmyCommentEntry[]>();
  const validIds = new Set<string>();
  for (const raw of rawComments) {
    if (typeof raw !== "object" || raw === null) continue;
    const entry = raw as LemmyCommentEntry;
    const id = entry.comment?.id;
    if (id !== undefined && id !== null && String(id).trim()) validIds.add(String(id).trim());
  }

  for (const raw of rawComments) {
    if (typeof raw !== "object" || raw === null) continue;
    const entry = raw as LemmyCommentEntry;
    const idRaw = entry.comment?.id;
    if (idRaw === undefined || idRaw === null || !String(idRaw).trim()) continue;
    const pathParts = typeof entry.comment?.path === "string"
      ? entry.comment.path.split(".").filter((part) => part && part !== "0")
      : [];
    const candidateParent = pathParts.length >= 2 ? pathParts[pathParts.length - 2] : null;
    const parentKey = candidateParent && validIds.has(candidateParent) ? candidateParent : null;
    const bucket = childrenByParent.get(parentKey);
    if (bucket) bucket.push(entry);
    else childrenByParent.set(parentKey, [entry]);
  }

  const buildTree = (parentKey: string | null, visited: Set<string>): { comments: DiscussionComment[]; count: number } => {
    const entries = childrenByParent.get(parentKey) ?? [];
    const comments: DiscussionComment[] = [];
    let totalCount = 0;

    for (const entry of entries) {
      const id = String(entry.comment!.id!).trim();
      if (visited.has(id)) continue;
      visited.add(id);

      const nested = buildTree(id, visited);
      const isHidden = Boolean(entry.comment?.deleted || entry.comment?.removed);
      const textHtml = isHidden ? "" : markdownToDiscussionHtml(typeof entry.comment?.content === "string" ? entry.comment.content : null);

      if (!textHtml && nested.comments.length === 0) continue;
      if (!textHtml && nested.comments.length > 0) {
        comments.push(...nested.comments);
        totalCount += nested.count;
        continue;
      }

      comments.push({
        id,
        author: typeof entry.creator?.name === "string" && entry.creator.name.trim() ? entry.creator.name.trim() : null,
        createdAt: typeof entry.comment?.published === "string" && entry.comment.published.trim() ? entry.comment.published.trim() : null,
        textHtml,
        children: nested.comments,
      });
      totalCount += 1 + nested.count;
    }

    return { comments, count: totalCount };
  };

  const { comments, count } = buildTree(null, new Set<string>());
  const textHtml = markdownToDiscussionHtml(typeof postView?.post?.body === "string" ? postView.post.body : null);
  const score = postView?.counts?.score;

  return {
    provider: "lemmy",
    url: canonicalUrl,
    title: typeof postView?.post?.name === "string" && postView.post.name.trim() ? postView.post.name.trim() : null,
    author: typeof postView?.creator?.name === "string" && postView.creator.name.trim() ? postView.creator.name.trim() : null,
    points: typeof score === "number" && Number.isFinite(score) ? Math.max(0, Math.round(score)) : null,
    commentCount: count,
    createdAt: typeof postView?.post?.published === "string" && postView.post.published.trim() ? postView.post.published.trim() : null,
    textHtml: textHtml || null,
    comments,
  };
}

function storeCachedDiscussion(cacheKey: string, discussion: DiscussionThread): void {
  if (discussionCache.size >= CACHE_LIMIT) {
    const oldest = discussionCache.keys().next().value;
    if (oldest) discussionCache.delete(oldest);
  }
  discussionCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, discussion });
}

export type DiscussionResult =
  | { status: "ok"; discussion: DiscussionThread }
  | { status: "not_found" }
  | { status: "unsupported"; url: string | null }
  | { status: "unavailable" };

export async function loadItemDiscussion(userId: number, itemId: number): Promise<DiscussionResult> {
  const item = findItemForUser(userId, itemId);
  if (!item) return { status: "not_found" };

  const hnId = hackerNewsItemId(item.comments_url) ?? hackerNewsItemId(item.link);
  if (hnId) {
    const cacheKey = `hn:${hnId}`;
    const cached = discussionCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { status: "ok", discussion: cached.discussion };
    }
    const canonicalUrl = `https://news.ycombinator.com/item?id=${hnId}`;
    try {
      const fetched = await fetchFeed(`https://hn.algolia.com/api/v1/items/${hnId}`, { priority: "interactive" });
      const discussion = parseAlgoliaHackerNewsDiscussion(fetched.body, canonicalUrl);
      storeCachedDiscussion(cacheKey, discussion);
      return { status: "ok", discussion };
    } catch {
      return { status: "unavailable" };
    }
  }

  const lobstersId = lobstersItemId(item.comments_url) ?? lobstersItemId(item.link);
  if (lobstersId) {
    const cacheKey = `lobsters:${lobstersId}`;
    const cached = discussionCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { status: "ok", discussion: cached.discussion };
    }
    const canonicalUrl = `https://lobste.rs/s/${lobstersId}`;
    try {
      const fetched = await fetchFeed(`https://lobste.rs/s/${lobstersId}.json`, { priority: "interactive" });
      const discussion = parseLobstersDiscussion(fetched.body, canonicalUrl);
      storeCachedDiscussion(cacheKey, discussion);
      return { status: "ok", discussion };
    } catch {
      return { status: "unavailable" };
    }
  }

  const lemmy = lemmyPostTarget(item.comments_url ?? item.link, item.feed_url);
  if (lemmy) {
    const cacheKey = `lemmy:${lemmy.origin}:${lemmy.postId}`;
    const cached = discussionCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { status: "ok", discussion: cached.discussion };
    }
    try {
      const postUrl = (await assertPublicFeedUrl(`${lemmy.origin}/api/v3/post?id=${lemmy.postId}`)).toString();
      const commentsUrl = (
        await assertPublicFeedUrl(`${lemmy.origin}/api/v3/comment/list?post_id=${lemmy.postId}&type_=All&sort=Top&limit=300`)
      ).toString();
      const [postFetched, commentsFetched] = await Promise.all([
        fetchFeed(postUrl, { priority: "interactive" }),
        fetchFeed(commentsUrl, { priority: "interactive" }),
      ]);
      const discussion = parseLemmyDiscussion(postFetched.body, commentsFetched.body, lemmy.canonicalUrl);
      storeCachedDiscussion(cacheKey, discussion);
      return { status: "ok", discussion };
    } catch {
      return { status: "unavailable" };
    }
  }

  return { status: "unsupported", url: item.comments_url ?? null };
}
