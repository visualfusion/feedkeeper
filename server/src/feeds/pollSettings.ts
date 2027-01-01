import { APP_VERSION } from "../version.js";

export const DEFAULT_POLL_USER_AGENT = `Mozilla/5.0 (compatible; FeedKeeper/${APP_VERSION}; +https://github.com/visualfusion/feedkeeper)`;
export const PLAIN_POLL_USER_AGENT = `FeedKeeper/${APP_VERSION} (+https://github.com/visualfusion/feedkeeper)`;

/** Converts `Mozilla/5.0 (compatible; Product/Ver; +https://...)` into `Product/Ver (+https://...)` for 403 fallback. */
export function derivePlainUserAgent(ua: string): string | null {
  const match = /^Mozilla\/5\.0\s*\(\s*compatible;\s*([^;)]+?)\s*;\s*(\+https?:\/\/[^)]+)\s*\)$/i.exec(ua.trim());
  if (!match) return null;
  return `${match[1].trim()} (${match[2].trim()})`;
}

/**
 * Hosts that rate-limit by source IP get a stricter budget than the global defaults.
 * Google News answers HTTP 429 above roughly 25 requests per minute from a data center address.
 */
export interface HostPolicy { concurrency: number; minIntervalMinutes: number; requestGapMs: number }
const HOST_POLICIES: Record<string, HostPolicy> = {
  "news.google.com": { concurrency: 1, minIntervalMinutes: 60, requestGapMs: 4_000 },
  "hnrss.org": { concurrency: 1, minIntervalMinutes: 15, requestGapMs: 3_000 },
  "news.ycombinator.com": { concurrency: 1, minIntervalMinutes: 15, requestGapMs: 2_000 },
  "www.youtube.com": { concurrency: 1, minIntervalMinutes: 120, requestGapMs: 10_000 },
  "youtube.com": { concurrency: 1, minIntervalMinutes: 120, requestGapMs: 10_000 },
};
export function hostPolicy(host: string): HostPolicy | undefined { return HOST_POLICIES[host]; }

/** Active WebSub feeds receive updates by push; keep a rare fallback poll to recover missed pushes. */
export const WEBSUB_FALLBACK_POLL_INTERVAL_MINUTES = 24 * 60;

/** Kept independent of application config so the guarded downloader also works in CLI tools. */
function integer(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function userAgent(name: string, fallback: string): string {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const value = raw.trim();
  if (value === "") return fallback;
  if (value.length > 512 || !/^[\x20-\x7e]+$/.test(value)) {
    throw new Error(`${name} must be printable ASCII (max 512 characters)`);
  }
  return value;
}

export function readPollSettings() {
  const resolvedUserAgent = userAgent("POLL_USER_AGENT", DEFAULT_POLL_USER_AGENT);
  return {
    concurrency: integer("POLL_CONCURRENCY", 4, 1, 32),
    hostConcurrency: integer("POLL_HOST_CONCURRENCY", 2, 1, 8),
    maxWaiters: integer("POLL_MAX_WAITERS", 64, 1, 1024),
    requestTimeoutMs: integer("POLL_REQUEST_TIMEOUT_MS", 15_000, 50, 60_000),
    attemptTimeoutMs: integer("POLL_ATTEMPT_TIMEOUT_MS", 30_000, 100, 120_000),
    maxRetries: integer("POLL_MAX_RETRIES", 2, 0, 5),
    retryBaseMs: integer("POLL_RETRY_BASE_MS", 5_000, 10, 300_000),
    retryMaxMs: integer("POLL_RETRY_MAX_MS", 300_000, 100, 3_600_000),
    tickMs: integer("POLL_TICK_MS", 1_000, 20, 60_000),
    maxItemsPerPoll: integer("POLL_MAX_ITEMS", 250, 10, 2_000),
    userAgent: resolvedUserAgent,
    fallbackUserAgent: derivePlainUserAgent(resolvedUserAgent),
    rateLimitCooldownMs: integer("POLL_RATE_LIMIT_COOLDOWN_MS", 60_000, 10, 3_600_000),
  };
}
export type PollSettings = ReturnType<typeof readPollSettings>;
