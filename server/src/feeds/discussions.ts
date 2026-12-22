import { JSDOM } from "jsdom";
import { fetchFeed } from "./fetcher.js";
import { findItemForUser } from "./repository.js";

export interface DiscussionComment {
  id: string;
  author: string | null;
  createdAt: string | null;
  textHtml: string;
  children: DiscussionComment[];
}

export interface DiscussionThread {
  provider: "hackernews";
  url: string;
  title: string | null;
  author: string | null;
  points: number | null;
  commentCount: number;
  createdAt: string | null;
  textHtml: string | null;
  comments: DiscussionComment[];
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_LIMIT = 100;
const discussionCache = new Map<string, { expiresAt: number; discussion: DiscussionThread }>();

const ALLOWED_TAGS = new Set(["P", "A", "I", "EM", "B", "STRONG", "CODE", "PRE", "BLOCKQUOTE", "BR", "UL", "OL", "LI"]);
const DROPPED_TAGS = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "FORM", "INPUT", "BUTTON"]);

export function hackerNewsItemId(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.hostname.toLowerCase() !== "news.ycombinator.com") return null;
    if (parsed.pathname !== "/item") return null;
    const id = parsed.searchParams.get("id");
    return id && /^\d+$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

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

export type DiscussionResult =
  | { status: "ok"; discussion: DiscussionThread }
  | { status: "not_found" }
  | { status: "unsupported"; url: string | null }
  | { status: "unavailable" };

export async function loadItemDiscussion(userId: number, itemId: number): Promise<DiscussionResult> {
  const item = findItemForUser(userId, itemId);
  if (!item) return { status: "not_found" };

  const hnId = hackerNewsItemId(item.comments_url) ?? hackerNewsItemId(item.link);
  if (!hnId) return { status: "unsupported", url: item.comments_url ?? null };

  const cacheKey = `hn:${hnId}`;
  const cached = discussionCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { status: "ok", discussion: cached.discussion };
  }

  const canonicalUrl = `https://news.ycombinator.com/item?id=${hnId}`;
  const apiUrl = `https://hn.algolia.com/api/v1/items/${hnId}`;

  try {
    const fetched = await fetchFeed(apiUrl, { priority: "interactive" });
    const discussion = parseAlgoliaHackerNewsDiscussion(fetched.body, canonicalUrl);
    if (discussionCache.size >= CACHE_LIMIT) {
      const oldest = discussionCache.keys().next().value;
      if (oldest) discussionCache.delete(oldest);
    }
    discussionCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, discussion });
    return { status: "ok", discussion };
  } catch {
    return { status: "unavailable" };
  }
}
