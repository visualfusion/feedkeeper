import { fetch as undiciFetch } from "undici";
import { createPublicDispatcher, SsrfBlockedError } from "./ssrfGuard.js";
import { assertPublicFeedUrl } from "./blockedHosts.js";
import type { Agent } from "undici";
import { articleWorkPool, ArticleHostBusyError, ArticleAccessDeniedError } from "./articleWorkPool.js";
import { parseRetryAfter } from "./fetcher.js";
import { sourceHost } from "./requestGate.js";
import { APP_VERSION } from "../version.js";
import { PLAIN_POLL_USER_AGENT } from "./pollSettings.js";
import {
  isConsentContent,
  isCachedConsentSnippet,
  isBotChallengeContent,
  isCachedBotChallenge,
  isCachedCommentLoginGate,
  type ExtractedArticle,
} from "./extractorParser.js";
import { parseArticleInWorker } from "./extractorPool.js";

export type { ExtractedArticle };
export { isConsentContent, isCachedConsentSnippet, isBotChallengeContent, isCachedBotChallenge, isCachedCommentLoginGate };

type ArticleFetch = typeof globalThis.fetch;
const defaultFetch = undiciFetch as unknown as ArticleFetch;

// Browser-like so article pages render normally, but identifies FeedKeeper honestly.
const FETCH_USER_AGENT = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36 FeedKeeper/${APP_VERSION}`;
const FETCH_TIMEOUT_MS = 12_000;
const MAX_REDIRECTS = 5;
class ArticleHttpError extends Error { constructor(readonly status: number, readonly retryAt: number | undefined, readonly host: string) { super("article_http_error"); } }

const MAX_HTML_BYTES = 2 * 1024 * 1024;

async function fetchArticleHtml(rawUrl: string, signal: AbortSignal, dispatcher: Agent, fetchImpl: ArticleFetch, ownerSignal: AbortSignal): Promise<{ html: string; url: string } | null> {
  let currentUrl = rawUrl;
  let activeUserAgent = FETCH_USER_AGENT;
  let triedFallbackAgent = false;

  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    articleWorkPool().move(ownerSignal, sourceHost(currentUrl));
    const safeUrl = await assertPublicFeedUrl(currentUrl);
    signal.throwIfAborted();
    const response = await fetchImpl(safeUrl, {
      signal,
      headers: {
        "User-Agent": activeUserAgent,
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        // Article URLs already point to one language; don't prefer any locale.
        "Accept-Language": "*",
        "Cache-Control": "no-cache",
      },
      redirect: "manual",
      dispatcher,
    } as RequestInit & { dispatcher: Agent });

    if (response.status === 403 && !triedFallbackAgent) {
      await response.body?.cancel();
      triedFallbackAgent = true;
      activeUserAgent = PLAIN_POLL_USER_AGENT;
      redirects--;
      continue;
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) return null;
      currentUrl = new URL(location, safeUrl).toString();
      continue;
    }
    if (!response.ok) { await response.body?.cancel(); throw new ArticleHttpError(response.status, parseRetryAfter(response.headers.get("retry-after")), sourceHost(safeUrl.toString())); }

    const contentLength = Number(response.headers.get("content-length"));
    if (contentLength > MAX_HTML_BYTES) { await response.body?.cancel(); return null; }

    const reader = response.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_HTML_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }

    const html = decodeHtmlResponse(Buffer.concat(chunks, total), response.headers.get("content-type"));
    return { html, url: safeUrl.toString() };
  }

  return null;
}

function decodeHtmlResponse(buffer: Buffer, contentType: string | null): string {
  let charset: string | null = null;
  if (contentType) {
    const headerMatch = /charset\s*=\s*["']?([^"';\s]+)/i.exec(contentType);
    if (headerMatch) charset = headerMatch[1].trim();
  }
  if (!charset) {
    const head = buffer.subarray(0, 4096).toString("latin1");
    const metaMatch = /<meta\s[^>]*charset\s*=\s*["']?\s*([a-z0-9._-]+)/i.exec(head);
    if (metaMatch) charset = metaMatch[1].trim();
  }
  if (charset) {
    try {
      return new TextDecoder(charset).decode(buffer);
    } catch {
      // Unknown label: fall back to UTF-8.
    }
  }
  return new TextDecoder("utf-8").decode(buffer);
}

export type ExtractionResult =
  | { status: "ok"; article: ExtractedArticle }
  | { status: "consent_wall" }
  | { status: "partial"; article: ExtractedArticle }
  | { status: "throttled"; retryAt?: number; host: string; deferred?: boolean }
  | { status: "bot_blocked"; host: string }
  | { status: "paywall" | "timeout" | "failed" };

export async function extractArticleFromUrl(rawUrl: string, fetchImpl: ArticleFetch = defaultFetch): Promise<ExtractedArticle | null> {
  const result = await extractArticle(rawUrl, fetchImpl);
  return result.status === "ok" ? result.article : null;
}

/** Like extractArticleFromUrl, but reports whether the site answered with a consent wall. */
export async function extractArticle(
  rawUrl: string,
  fetchImpl: ArticleFetch = defaultFetch,
  priority = 5,
  authorized: () => boolean = () => true,
  meta?: { title?: string | null; contentSnippet?: string | null },
): Promise<ExtractionResult> {
  return articleWorkPool().run(sourceHost(rawUrl), signal => {
    if (!authorized()) throw new ArticleAccessDeniedError();
    return extractArticleContent(rawUrl, fetchImpl, signal, meta);
  }, priority);
}

async function extractArticleContent(
  rawUrl: string,
  fetchImpl: ArticleFetch,
  signal: AbortSignal,
  meta?: { title?: string | null; contentSnippet?: string | null },
): Promise<ExtractionResult> {
  signal.throwIfAborted();
  const dispatcher = createPublicDispatcher();

  const fetchController = new AbortController();
  const timeout = setTimeout(() => fetchController.abort(), FETCH_TIMEOUT_MS);

  try {
    const fetchSignal = AbortSignal.any([signal, fetchController.signal]);
    const fetched = await fetchArticleHtml(rawUrl, fetchSignal, dispatcher, fetchImpl, signal);
    clearTimeout(timeout);
    if (!fetched) return { status: "failed" };

    // Parsing gets its own worker deadline independent of how long the network download took.
    const parsed = await parseArticleInWorker(fetched.html, fetched.url, signal, meta);
    if (parsed.status === "bot_blocked") return { status: "bot_blocked", host: sourceHost(fetched.url) };
    return parsed;
  } catch (error) {
    if (error instanceof ArticleHostBusyError) return { status: "throttled", host: error.host, retryAt: error.retryAt, deferred: true };
    if (error instanceof SsrfBlockedError) throw error;
    if (signal.aborted || fetchController.signal.aborted || (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name))) return { status: "timeout" };
    if (error instanceof ArticleHttpError && [401, 402].includes(error.status)) return { status: "paywall" };
    if (error instanceof ArticleHttpError && [429, 503].includes(error.status)) return { status: "throttled", retryAt: error.retryAt, host: error.host };
    if (error instanceof ArticleHttpError && error.status === 403) return { status: "bot_blocked", host: error.host };
    return { status: "failed" };
  } finally {
    clearTimeout(timeout);
    void dispatcher.destroy().catch(() => {});
  }
}
