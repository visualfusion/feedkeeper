import { fetch as undiciFetch } from "undici";
import { createPublicDispatcher, normalizeUrlCandidate } from "./ssrfGuard.js";
import { assertPublicFeedUrl } from "./blockedHosts.js";
import { feedRequests, sourceHost, type RequestPriority } from "./requestGate.js";
import { readPollSettings } from "./pollSettings.js";

const MAX_RESPONSE_BYTES = 40 * 1024 * 1024; // 40 MB for large podcast and full-text feeds
const MAX_HTML_RESPONSE_BYTES = 10 * 1024 * 1024; // 10 MB for HTML pages
const MAX_REDIRECTS = 5;

export class ResponseTooLargeError extends Error {
  constructor() {
    super("Feed response exceeds the maximum allowed size");
  }
}

export interface FetchedFeed {
  body: string;
  etag?: string;
  lastModified?: string;
  notModified: boolean;
  contentType?: string;
  finalUrl: string;
  permanentRedirectUrl?: string;
  hubUrl?: string;
  selfUrl?: string;
}

interface Download {
  cacheTtlMs?: number;
  notModified: boolean;
  buffer: Buffer;
  contentType?: string;
  etag?: string;
  lastModified?: string;
  finalUrl: string;
  permanentRedirectUrl?: string;
  hubUrl?: string;
  selfUrl?: string;
}

/** Extracts RFC 8288 WebSub `hub` and `self` URLs from an HTTP `Link` header. */
export function parseWebSubLinkHeaders(headerValue: string | null, baseUrl: string): { hubUrl?: string; selfUrl?: string } {
  if (!headerValue) return {};
  let hubUrl: string | undefined;
  let selfUrl: string | undefined;
  for (const part of headerValue.split(",")) {
    const urlMatch = /<([^>]+)>/.exec(part);
    const relMatch = /\brel\s*=\s*(?:"([^"]*)"|([^\s;]+))/i.exec(part);
    if (!urlMatch || !relMatch) continue;
    const rels = (relMatch[1] ?? relMatch[2] ?? "").toLowerCase().split(/\s+/);
    let resolved: string | undefined;
    try {
      const parsed = new URL(urlMatch[1].trim(), baseUrl);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") resolved = parsed.toString();
    } catch {
      resolved = undefined;
    }
    if (!resolved) continue;
    if (!hubUrl && rels.includes("hub")) hubUrl = resolved;
    if (!selfUrl && rels.includes("self")) selfUrl = resolved;
  }
  return { ...(hubUrl ? { hubUrl } : {}), ...(selfUrl ? { selfUrl } : {}) };
}

function cacheLifetime(headers: { get(name: string): string | null }): number | undefined {
  const control = headers.get("cache-control") ?? "";
  if (/(?:^|,)\s*(?:no-store|no-cache|private)\b/i.test(control)) return 0;
  const maxAge = /(?:^|,)\s*max-age\s*=\s*"?(\d+)"?/i.exec(control);
  const age = Number(headers.get("age") ?? 0);
  const date = Date.parse(headers.get("date") ?? "");
  const elapsed = Math.max(0, Number.isFinite(age) ? age * 1_000 : 0, Number.isFinite(date) ? Date.now() - date : 0);
  if (maxAge) return Math.max(0, Number(maxAge[1]) * 1_000 - elapsed);
  const expires = Date.parse(headers.get("expires") ?? "");
  return Number.isFinite(expires) ? Math.max(0, expires - Date.now()) : undefined;
}

export class FeedHttpError extends Error {
  constructor(public status: number, public retryAt: number | undefined, public host: string, public detail?: { retryAfter: string | null; server: string | null; via: string | null }) {
    super(`Feed responded with HTTP ${status}`);
  }
}

/** RFC 9110: non-negative integer seconds or an HTTP date (including obsolete HTTP dates). */
export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (value === null) return undefined;
  const text = value.trim();
  if (/^\d+$/.test(text)) {
    const seconds = Number(text);
    if (!Number.isFinite(seconds)) return undefined;
    return Math.min(8.64e15, now + seconds * 1000);
  }
  const day = "(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)";
  const month = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)";
  const time = "\\d{2}:\\d{2}:\\d{2}";
  const imf = new RegExp(`^${day}, \\d{2} ${month} \\d{4} ${time} GMT$`);
  const obsolete = text.match(new RegExp(`^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (\\d{2})-(${month})-(\\d{2}) (${time}) GMT$`));
  const asctime = text.match(new RegExp(`^(${day}) (${month}) ( [1-9]|\\d{2}) (${time}) (\\d{4})$`));
  let normalized = text;
  if (obsolete) {
    const yearLimit = new Date(now).getUTCFullYear() + 50;
    let year = Math.floor(yearLimit / 100) * 100 + Number(obsolete[4]);
    if (year > yearLimit) year -= 100;
    normalized = `${obsolete[1].slice(0,3)}, ${obsolete[2]} ${obsolete[3]} ${year} ${obsolete[5]} GMT`;
  } else if (asctime) {
    // asctime has no zone suffix; HTTP dates are always UTC, never the server's local time.
    normalized = `${asctime[1]}, ${asctime[3].trim().padStart(2,"0")} ${asctime[2]} ${asctime[5]} ${asctime[4]} GMT`;
  } else if (!imf.test(text)) return undefined;
  const date = Date.parse(normalized);
  if (!Number.isFinite(date) || new Date(date).toUTCString() !== normalized) return undefined;
  return Math.max(now, date);
}

const MAX_RATELIMIT_RESET_MS = 24 * 60 * 60 * 1000;

/** Reads `X-RateLimit-Remaining` / `X-RateLimit-Reset` (relative seconds or epoch seconds) for proactive host pacing. */
export function parseRateLimitReset(headers: { get(name: string): string | null }, now = Date.now(), force = false): number | undefined {
  const remainingRaw = headers.get("x-ratelimit-remaining") ?? headers.get("ratelimit-remaining");
  if (!force) {
    if (remainingRaw === null) return undefined;
    const remaining = Number(remainingRaw.trim());
    if (!Number.isFinite(remaining) || remaining >= 1) return undefined;
  }
  const resetRaw = headers.get("x-ratelimit-reset") ?? headers.get("ratelimit-reset");
  if (resetRaw === null) return undefined;
  const reset = Number(resetRaw.trim());
  if (!Number.isFinite(reset) || reset < 0) return undefined;
  const target = reset > 1_000_000_000 ? reset * 1000 : now + Math.ceil(reset) * 1000 + 1000;
  return Math.min(now + MAX_RATELIMIT_RESET_MS, Math.max(now, target));
}

/** DNS preflight cannot be cancelled, but must not hold the caller past its deadline. */
async function validateUrl(url: string, signal: AbortSignal): Promise<URL> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    assertPublicFeedUrl(url).then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

// Re-validate every redirect hop and bound headers, body and DNS together with one deadline. The deadline starts when the download gets
// its first slot in the shared gate, so a busy gate cannot use it up; waiting for a slot has its own limit (the poll attempt deadline).
async function downloadPublic(
  url: string,
  opts: { accept: string; maxBytes: number; maxHtmlBytes?: number; etag?: string; lastModified?: string; signal?: AbortSignal; priority?: RequestPriority },
): Promise<Download> {
  let currentUrl = url;
  let permanentChain = true;
  let permanentRedirectUrl: string | undefined;
  const controller = new AbortController();
  const settings = readPollSettings();
  let timeout: NodeJS.Timeout | undefined;
  let slotWait: NodeJS.Timeout | undefined;
  const signal = opts.signal ? AbortSignal.any([controller.signal, opts.signal]) : controller.signal;
  const dispatcher = createPublicDispatcher();
  let activeUserAgent = settings.userAgent;
  let triedFallbackAgent = false;
  try {
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
      const candidate = new URL(normalizeUrlCandidate(currentUrl));
      const host = sourceHost(candidate.href);
      slotWait = setTimeout(() => controller.abort(new DOMException("Download deadline exceeded", "TimeoutError")), settings.attemptTimeoutMs);
      let release: () => void;
      try { release = await feedRequests.acquire(host, signal, opts.priority); }
      finally { clearTimeout(slotWait); }
      timeout ??= setTimeout(() => controller.abort(new DOMException("Download deadline exceeded", "TimeoutError")), settings.requestTimeoutMs);
      try {
        const validated = await validateUrl(candidate.href, signal);
        signal.throwIfAborted();
        const headers: Record<string, string> = { "User-Agent": activeUserAgent, Accept: opts.accept };
        if (redirects === 0 && opts.etag) headers["If-None-Match"] = opts.etag;
        if (redirects === 0 && opts.lastModified) headers["If-Modified-Since"] = opts.lastModified;
        const response = await undiciFetch(validated, { headers, redirect: "manual", signal, dispatcher });
        const rateLimitUntil = parseRateLimitReset(response.headers, Date.now(), response.status === 429);
        if (rateLimitUntil) feedRequests.defer(host, rateLimitUntil);
        if (response.status === 403 && !triedFallbackAgent && settings.fallbackUserAgent && settings.fallbackUserAgent !== activeUserAgent) {
          await response.body?.cancel();
          triedFallbackAgent = true;
          activeUserAgent = settings.fallbackUserAgent;
          redirects--;
          continue;
        }
        if (response.status === 304) {
          feedRequests.clearThrottle(host);
          await response.body?.cancel();
          return {
            notModified: true,
            buffer: Buffer.alloc(0),
            finalUrl: currentUrl,
            contentType: response.headers.get("content-type") ?? undefined,
            ...(permanentRedirectUrl && permanentRedirectUrl !== url ? { permanentRedirectUrl } : {}),
          };
        }
        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get("location");
          await response.body?.cancel();
          if (!location) throw new Error("Redirect without a Location header");
          const nextUrl = new URL(location, validated).toString();
          if (permanentChain && (response.status === 301 || response.status === 308)) {
            permanentRedirectUrl = nextUrl;
          } else {
            permanentChain = false;
          }
          currentUrl = nextUrl;
          continue;
        }
        if (!response.ok) {
          let retryAt = parseRetryAfter(response.headers.get("retry-after"));
          if (response.status === 429 || response.status === 503) {
            retryAt = feedRequests.recordThrottle(host, settings.rateLimitCooldownMs, Math.max(retryAt ?? 0, rateLimitUntil ?? 0));
          }
          await response.body?.cancel();
          throw new FeedHttpError(response.status, retryAt, host, {
            retryAfter: response.headers.get("retry-after"), server: response.headers.get("server"), via: response.headers.get("via"),
          });
        }
        const rawContentType = response.headers.get("content-type")?.toLowerCase() ?? "";
        const effectiveMaxBytes = opts.maxHtmlBytes !== undefined && /\b(?:text\/html|application\/xhtml\+xml)\b/.test(rawContentType)
          ? Math.min(opts.maxBytes, opts.maxHtmlBytes)
          : opts.maxBytes;
        const contentLength = response.headers.get("content-length");
        if (contentLength && Number(contentLength) > effectiveMaxBytes) {
          await response.body?.cancel();
          throw new ResponseTooLargeError();
        }
        const reader = response.body?.getReader();
        if (!reader) throw new Error("Feed response had no body");
        const chunks: Uint8Array[] = [];
        let total = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > effectiveMaxBytes) {
            await reader.cancel();
            throw new ResponseTooLargeError();
          }
          chunks.push(value);
        }
        feedRequests.clearThrottle(host);
        const linkHints = parseWebSubLinkHeaders(response.headers.get("link"), currentUrl);
        return {
          cacheTtlMs: cacheLifetime(response.headers),
          notModified: false, buffer: Buffer.concat(chunks, total),
          contentType: response.headers.get("content-type") ?? undefined,
          etag: response.headers.get("etag") ?? undefined,
          lastModified: response.headers.get("last-modified") ?? undefined, finalUrl: currentUrl,
          ...(permanentRedirectUrl && permanentRedirectUrl !== url ? { permanentRedirectUrl } : {}),
          ...linkHints,
        };
      } finally { release(); }
    }
    throw new Error("Too many redirects while fetching feed");
  } finally { clearTimeout(slotWait); clearTimeout(timeout); await dispatcher.destroy(); }
}

// Fetches a feed URL with conditional GET headers and decodes it to text.
export async function fetchFeed(
  url: string,
  opts: { etag?: string; lastModified?: string; signal?: AbortSignal; priority?: RequestPriority } = {},
): Promise<FetchedFeed> {
  const download = await downloadPublic(url, {
    accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html, application/xhtml+xml;q=0.9, */*;q=0.5",
    maxBytes: MAX_RESPONSE_BYTES,
    maxHtmlBytes: MAX_HTML_RESPONSE_BYTES,
    etag: opts.etag,
    lastModified: opts.lastModified,
    signal: opts.signal,
    priority: opts.priority,
  });
  if (download.notModified) {
    return {
      notModified: true,
      body: "",
      finalUrl: download.finalUrl,
      contentType: download.contentType,
      ...(download.permanentRedirectUrl ? { permanentRedirectUrl: download.permanentRedirectUrl } : {}),
    };
  }
  return {
    body: decodeFeedBuffer(download.buffer, download.contentType),
    notModified: false,
    etag: download.etag,
    lastModified: download.lastModified,
    contentType: download.contentType,
    finalUrl: download.finalUrl,
    ...(download.permanentRedirectUrl ? { permanentRedirectUrl: download.permanentRedirectUrl } : {}),
    ...(download.hubUrl ? { hubUrl: download.hubUrl } : {}),
    ...(download.selfUrl ? { selfUrl: download.selfUrl } : {}),
  };
}

/** Downloads an image for the archive; the caller checks the file signature. */
export async function fetchImage(url: string, maxBytes: number, signal?: AbortSignal): Promise<{ buffer: Buffer; finalUrl: string; cacheTtlMs?: number }> {
  const download = await downloadPublic(url, { accept: "image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9,*/*;q=0.5", maxBytes, signal });
  return { buffer: download.buffer, finalUrl: download.finalUrl, cacheTtlMs: download.cacheTtlMs };
}

/**
 * Decodes raw response buffer into a string respecting character encoding from:
 * 1. HTTP Content-Type header (e.g. charset=ISO-8859-1)
 * 2. XML declaration header (e.g. <?xml version="1.0" encoding="ISO-8859-1"?>)
 * Defaults to UTF-8.
 */
function decodeFeedBuffer(buffer: Buffer, contentType?: string): string {
  let charset: string | null = null;

  if (contentType) {
    const match = contentType.match(/charset=([^;]+)/i);
    if (match) {
      charset = match[1].trim().replace(/^["']|["']$/g, "");
    }
  }

  if (!charset) {
    const snippet = buffer.subarray(0, 1024).toString("ascii");
    const xmlMatch = snippet.match(/<\?xml[^>]+encoding=["']([^"']+)["']/i);
    if (xmlMatch) {
      charset = xmlMatch[1].trim();
    }
  }

  if (charset) {
    try {
      return new TextDecoder(charset).decode(buffer);
    } catch {
      // If TextDecoder does not recognize the charset, fall back to utf-8
    }
  }

  return buffer.toString("utf8");
}
