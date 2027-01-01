import { createHash } from "node:crypto";
import { JSDOM } from "jsdom";
import type { Item } from "./repository.js";
import { decodeEntities } from "./text.js";
import { isVideoTeaser } from "./content/noise/videoTeasers.js";
import { isBlueskyPostUrl } from "./bluesky.js";
import { isMastodonPostUrl } from "./mastodon.js";
import { cleanReaderHtml, cleanSnippet, derivedText } from "./contentNoise.js";
import { effectiveTextLength } from "./extractorParser.js";
import { cleanReaderHtmlInWorker, type ReaderHtmlTaskItem } from "./extractorPool.js";

/**
 * Plain publisher content, shared by readers, search consumers and MCP. Deliberately not cleaned: length decisions
 * (which text is the better copy, what retention keeps) must not depend on which phrases the rules know.
 */
export function articleText(html: string | null | undefined): string {
  if (!html) return "";
  const fragment = JSDOM.fragment(html);
  fragment.querySelectorAll("script, style, noscript, nav, footer").forEach(node => node.remove());
  fragment.querySelectorAll("p, div, br, li, h1, h2, h3, h4, blockquote").forEach(node => node.append(" "));
  return (fragment.textContent ?? "").replace(/\s+/g, " ").trim();
}

const READER_CACHE_LIMIT = 2000;
const READER_CACHE_MAX_BYTES = 32 * 1024 * 1024;
export const MAX_CLEAN_READER_HTML_CHARS = 512_000;
const WORKER_READER_HTML_THRESHOLD_CHARS = 32_768;
const WORKER_READER_HTML_CHUNK_ITEMS = 12;
const WORKER_READER_HTML_CHUNK_CHARS = 250_000;

const readerCache = new Map<string, string>();
let readerCacheBytes = 0;

function readerCacheKey(html: string, title?: string | null, author?: string | null, url?: string | null): string {
  return createHash("sha1").update(title ?? "").update("\0").update(author ?? "").update("\0").update(url ?? "").update("\0").update(html).digest("base64");
}

function setReaderCache(key: string, value: string): void {
  const previous = readerCache.get(key);
  if (previous !== undefined) {
    readerCacheBytes -= previous.length * 2;
    readerCache.delete(key);
  }
  const valueBytes = value.length * 2;
  if (valueBytes > READER_CACHE_MAX_BYTES) return;
  while (readerCache.size >= READER_CACHE_LIMIT || (readerCacheBytes + valueBytes > READER_CACHE_MAX_BYTES && readerCache.size > 0)) {
    const oldestKey = readerCache.keys().next().value as string;
    const oldestValue = readerCache.get(oldestKey)!;
    readerCacheBytes -= oldestValue.length * 2;
    readerCache.delete(oldestKey);
  }
  readerCache.set(key, value);
  readerCacheBytes += valueBytes;
}

/**
 * Article HTML as a reader shows it, without breadcrumbs, repeated headline and similar page chrome. Computed when
 * served and never stored, so the publisher's original stays intact and rule changes apply to old articles too.
 */
export function readerHtml(html: string | null | undefined, title?: string | null, author?: string | null, url?: string | null): string | null {
  if (!html) return html ?? null;
  if (html.length > MAX_CLEAN_READER_HTML_CHARS) return html;
  const key = readerCacheKey(html, title, author, url);
  const cached = readerCache.get(key);
  if (cached !== undefined) {
    readerCache.delete(key);
    readerCache.set(key, cached);
    return cached;
  }
  const cleaned = cleanReaderHtml(html, title, {}, author, url);
  setReaderCache(key, cleaned);
  return cleaned;
}

/** Pre-cleans uncached reader HTML in worker threads so API serialization does not stall the main event loop. */
export async function warmReaderHtml(
  items: Array<{ content_html?: string | null; full_content_html?: string | null; title?: string | null; author?: string | null; link?: string | null }>,
  signal?: AbortSignal,
): Promise<void> {
  const pending: Array<{ key: string; task: ReaderHtmlTaskItem }> = [];
  const seen = new Set<string>();
  let totalChars = 0;

  for (const item of items) {
    for (const html of [item.content_html, item.full_content_html]) {
      if (!html || html.length > MAX_CLEAN_READER_HTML_CHARS) continue;
      const key = readerCacheKey(html, item.title, item.author, item.link);
      if (readerCache.has(key) || seen.has(key)) continue;
      seen.add(key);
      pending.push({ key, task: { html, title: item.title, author: item.author, url: item.link } });
      totalChars += html.length;
    }
  }

  if (pending.length === 0) return;
  if (totalChars < WORKER_READER_HTML_THRESHOLD_CHARS) {
    for (const entry of pending) {
      if (!readerCache.has(entry.key)) {
        setReaderCache(entry.key, cleanReaderHtml(entry.task.html, entry.task.title, {}, entry.task.author, entry.task.url));
      }
    }
    return;
  }

  let index = 0;
  while (index < pending.length) {
    signal?.throwIfAborted();
    const chunk: typeof pending = [];
    let chunkChars = 0;
    while (index < pending.length && chunk.length < WORKER_READER_HTML_CHUNK_ITEMS) {
      const next = pending[index];
      if (chunk.length > 0 && chunkChars + next.task.html.length > WORKER_READER_HTML_CHUNK_CHARS) break;
      chunk.push(next);
      chunkChars += next.task.html.length;
      index++;
    }
    try {
      const cleaned = await cleanReaderHtmlInWorker(chunk.map((entry) => entry.task), signal);
      for (let i = 0; i < chunk.length; i++) {
        setReaderCache(chunk[i].key, cleaned[i] ?? chunk[i].task.html);
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      console.warn("[readerHtml] worker cleaning failed, serving stored HTML:", error instanceof Error ? error.message : String(error));
      for (const entry of chunk) {
        setReaderCache(entry.key, entry.task.html);
      }
    }
  }
}

/** Pre-cleans reader HTML for an HTTP response, aborting queued or running worker tasks if the client disconnects. */
export async function warmReaderHtmlForResponse(
  items: Parameters<typeof warmReaderHtml>[0],
  res: { once(event: "close", listener: () => void): unknown; off?(event: "close", listener: () => void): unknown; writableFinished: boolean },
): Promise<boolean> {
  const controller = new AbortController();
  const onClose = () => { if (!res.writableFinished) controller.abort(); };
  res.once("close", onClose);
  try {
    await warmReaderHtml(items, controller.signal);
    return !controller.signal.aborted;
  } catch (error) {
    if (controller.signal.aborted && error instanceof Error && error.name === "AbortError") return false;
    throw error;
  } finally {
    res.off?.("close", onClose);
  }
}

function isYouTubeVideoUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase().replace(/^(?:www|m|mobile)\./, "");
    if (host === "youtu.be") return parsed.pathname.length > 1;
    if (host !== "youtube.com") return false;
    return (
      (parsed.pathname === "/watch" && Boolean(parsed.searchParams.get("v"))) ||
      /^\/(?:shorts|live)\/[\w-]{6,}/.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

function isVimeoVideoUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "vimeo.com") return false;
    return /^\/\d+$/.test(parsed.pathname) || /^\/channels\/[^/]+\/\d+$/.test(parsed.pathname);
  } catch {
    return false;
  }
}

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

function isGoogleNewsUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    return parsed.hostname.toLowerCase() === "news.google.com";
  } catch {
    return false;
  }
}

export function isFeedOnlyItem(item: { link?: string | null; enclosure_url?: string | null }): boolean {
  return Boolean(item.enclosure_url) || isBlueskyPostUrl(item.link) || isMastodonPostUrl(item.link) || isYouTubeVideoUrl(item.link) || isVimeoVideoUrl(item.link) || isGoogleNewsUrl(item.link) || hackerNewsItemId(item.link) !== null;
}

export function contentMetadata(item: Item) {
  const source = item.full_content_html ? "reader" : item.content_html ? "feed" : "snippet";
  // A video's page or a social post has no separate full text to fetch: its feed content is complete.
  const videoCard = !item.full_content_html && isVideoTeaser(item.content_html, item.title);
  const feedOnly = videoCard || (!item.full_content_html && isFeedOnlyItem(item));
  return { revision: item.content_revision, source, status: feedOnly ? "feed_only" : item.extraction_status,
    attemptedAt: item.extraction_attempted_at, retryAt: feedOnly ? null : item.extraction_retry_at, isEmptyGallery: Boolean(item.is_empty_gallery), ...(videoCard ? { isVideo: true } : {}) };
}

export function sourceText(item: Item) {
  return `${decodeEntities(item.title) ?? ""}\n${derivedText(item.full_content_html || item.content_html, item.title) || cleanSnippet(decodeEntities(item.content_snippet), item.title) || ""}`.trim();
}

/** Prefer existing substantive publisher text over a shorter extracted teaser. */
export function improvesContent(item: Item, extracted: string, extractedTextLength?: number): boolean {
  const candidate = effectiveTextLength(articleText(extracted));
  const existing = effectiveTextLength(articleText(item.full_content_html || item.content_html));
  const effectiveCandidate = extractedTextLength !== undefined ? Math.max(candidate, extractedTextLength) : candidate;
  return effectiveCandidate >= 200 && effectiveCandidate >= existing * 0.9;
}
