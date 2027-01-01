import { AsyncResource } from "node:async_hooks";
import { setImmediate as yieldTurn } from "node:timers/promises";
import { db } from "../db/index.js";
import { findFeedById, updateFeedAfterPoll, type Feed } from "./repository.js";
import { FeedHttpError } from "./fetcher.js";
import { FEED_BLOCKED_ERROR, FeedBlockedError } from "./blockedHosts.js";
import { feedRequests, PollDeferredError, PollShutdownError, RequestQueueFullError, sourceHost } from "./requestGate.js";
import { hostPolicy, readPollSettings, WEBSUB_FALLBACK_POLL_INTERVAL_MINUTES, type PollSettings } from "./pollSettings.js";
import { pushOutboxMetrics } from "../pushOutbox.js";
import { unsupportedPlatformErrorCode, unsupportedPlatformReason, type UnsupportedPlatform } from "./platformFeeds.js";
import { isWebSubEnabled } from "./websub.js";

// Created when the core is loaded at startup, outside HTTP middleware. Background attempts
// must not inherit a request's cached capabilities (or keep that request context alive).
const pollingContext = new AsyncResource("FeedKeeperPolling");

export interface PollResult { newItems: number; error: string | null; deferred?: boolean; retryAt?: number }
interface Job { feed_id: number; host: string; enqueued_at: number; available_at: number; attempts: number }
/** `interactive` is true while a request handler waits for this feed (subscribing, manual refresh). */
type Attempt = (feed: Feed, signal: AbortSignal, interactive: boolean) => Promise<PollResult>;
type Waiter = { promise: Promise<PollResult>; resolve: (result: PollResult) => void; timer: NodeJS.Timeout };

interface HostStats { ok: number; errors: Record<string, number>; causes: Record<string, number>; lastError: string | null; lastErrorAt: number | null; lastRetryAt: number | null }
const HOST_METRICS_LIMIT = 15;
const THROTTLE_LOG_INTERVAL_MS = 60_000;

const MAX_ERROR_BACKOFF_MS = 24 * 60 * 60_000;
const MAX_NEVER_SUCCEEDED_BACKOFF_MS = 7 * 24 * 60 * 60_000;

export class UnsupportedFeedPlatformError extends Error {
  constructor(readonly platform: UnsupportedPlatform) {
    super(unsupportedPlatformErrorCode(platform));
    this.name = "UnsupportedFeedPlatformError";
  }
}

function unsupportedFeedPlatform(url: string): UnsupportedPlatform | null {
  try {
    return unsupportedPlatformReason(new URL(url));
  } catch {
    return null;
  }
}

export function retryDelay(attempt: number, settings: PollSettings, random = Math.random()): number {
  return Math.ceil(Math.min(settings.retryMaxMs, settings.retryBaseMs * 2 ** attempt) * (0.5 + random * 0.5));
}
/** Exponentially back off feeds that fail repeatedly so permanently broken sources do not starve healthy ones. */
export function errorBackoffMs(pollIntervalMinutes: number, consecutiveErrors: number, neverSucceeded = false): number {
  const baseMs = Math.max(1, pollIntervalMinutes) * 60_000;
  if (consecutiveErrors <= 3) return baseMs;
  const cap = neverSucceeded ? MAX_NEVER_SUCCEEDED_BACKOFF_MS : MAX_ERROR_BACKOFF_MS;
  const factor = 2 ** Math.min(consecutiveErrors - 3, 14);
  return Math.min(cap, baseMs * factor);
}
function isTransient(error: unknown): boolean {
  return error instanceof FeedHttpError ? [408, 425, 429, 500, 502, 503, 504].includes(error.status)
    : error instanceof TypeError || error instanceof RequestQueueFullError || (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name));
}
/** Underlying reason of a failed fetch (e.g. ECONNRESET, UND_ERR_CONNECT_TIMEOUT, CERT_HAS_EXPIRED); fetch hides it in `cause`. */
export function networkCause(error: unknown): string | null {
  if (!(error instanceof TypeError)) return null;
  const cause = (error as { cause?: unknown }).cause;
  if (cause && typeof cause === "object") {
    const { code, name } = cause as { code?: unknown; name?: unknown };
    if (typeof code === "string" && code) return code;
    if (typeof name === "string" && name) return name;
  }
  return "unknown";
}
export function pollErrorCode(error: unknown): string {
  if (error instanceof UnsupportedFeedPlatformError) return error.message;
  if (error instanceof FeedBlockedError) return FEED_BLOCKED_ERROR;
  if (error instanceof FeedHttpError) return `feed_http_${error.status}`;
  if (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name)) return "feed_timeout";
  if (error instanceof TypeError) return "feed_network_error";
  return "feed_invalid_or_unavailable";
}

/** Install storage callbacks before discovery can run, without querying before migrations. */
export function configurePollHostCooldowns(): void {
  feedRequests.cooldown = host => (db.prepare<[string], { retry_at: number }>("SELECT retry_at FROM feed_poll_hosts WHERE host = ?").get(host)?.retry_at ?? 0);
  feedRequests.defer = (host, until) => {
    db.prepare("INSERT INTO feed_poll_hosts(host,retry_at) VALUES (?,?) ON CONFLICT(host) DO UPDATE SET retry_at = MAX(retry_at,excluded.retry_at)").run(host, until);
  };
}

/** SQLite stores pending work; only active attempts and a capped set of API waiters live in memory.
 * There is deliberately no durable running lock: restart simply replays unfinished jobs.
 * Exactly one application process may own a database (not PM2 cluster / multiple replicas).
 */
export class PollQueue {
  private active = new Map<number, { promise: Promise<PollResult>; controller: AbortController; host: string }>();
  private waiters = new Map<number, Waiter>();
  private stopped = false;
  private storageBackoffUntil = 0;
  private pumping = false;
  private repump = false;
  private seed: Promise<void> | undefined;
  private timer: NodeJS.Timeout | undefined;
  private logTimer: NodeJS.Timeout | undefined;
  private errorCounts: Record<string, number> = {};
  private counters = { succeeded: 0, newItems: 0, completed: 0, errors: 0, retries: 0, throttled: 0, coalesced: 0, deferred: 0, durationMs: 0, maxDurationMs: 0, startLagMs: 0, maxStartLagMs: 0 };
  private since = Date.now();
  private hostStats = new Map<string, HostStats>();
  private throttleLoggedAt = new Map<string, number>();

  constructor(private attempt: Attempt, private eligible: (feedId: number) => boolean, readonly settings = readPollSettings()) {
    configurePollHostCooldowns();
  }

  /** Preserve existing backoff; manual refresh never resets a retry budget or host cooldown. */
  enqueue(feed: Feed): void {
    if (this.active.has(feed.id) || feed.is_system_inbox || !this.eligible(feed.id)) return;
    const now = Date.now();
    db.prepare("INSERT OR IGNORE INTO feed_poll_jobs(feed_id,host,enqueued_at,available_at) VALUES (?,?,?,?)")
      .run(feed.id, sourceHost(feed.url), now, now);
  }
  submit(feed: Feed): Promise<PollResult> {
    if (this.stopped) {
      // In-flight HTTP handlers may finish subscribing during drain. Preserve their request
      // for the next process, even though this process will no longer dispatch work.
      this.enqueue(feed);
      return Promise.resolve({ newItems: 0, error: null, deferred: true });
    }
    const running = this.active.get(feed.id);
    if (running) { this.counters.coalesced++; return running.promise; }
    const waiting = this.waiters.get(feed.id);
    if (waiting) { this.counters.coalesced++; return waiting.promise; }
    this.enqueue(feed);
    const job = db.prepare<[number], Job>("SELECT * FROM feed_poll_jobs WHERE feed_id = ?").get(feed.id);
    if (!job) return Promise.resolve({ newItems: 0, error: "feed_poll_not_allowed" });
    const retryAt = Math.max(job.available_at, feedRequests.cooldown(job.host));
    if (retryAt > Date.now() || this.waiters.size >= this.settings.maxWaiters) {
      this.counters.deferred++;
      this.kick();
      return Promise.resolve({ newItems: 0, error: null, deferred: true, retryAt });
    }
    let resolve!: (result: PollResult) => void;
    const promise = new Promise<PollResult>(done => { resolve = done; });
    const timer = setTimeout(() => {
      this.waiters.delete(feed.id);
      this.counters.deferred++;
      resolve({ newItems: 0, error: null, deferred: true });
    }, this.settings.attemptTimeoutMs);
    this.waiters.set(feed.id, { promise, resolve, timer });
    this.kick();
    return promise;
  }

  /** Keyset pages create no Promise/task per feed, and yield so imports/sync remain responsive. */
  seedDue(): Promise<void> {
    if (this.seed) return this.seed;
    this.seed = (async () => {
      const queuedUnsupported = db.prepare<[], Feed>("SELECT f.* FROM feed_poll_jobs j JOIN feeds f ON f.id = j.feed_id").all();
      if (queuedUnsupported.length > 0) {
        db.transaction(() => {
          for (const feed of queuedUnsupported) {
            if (this.active.has(feed.id)) continue;
            const unsupported = unsupportedFeedPlatform(feed.url);
            if (!unsupported) continue;
            const expectedError = unsupportedPlatformErrorCode(unsupported);
            if (feed.last_error !== expectedError) {
              updateFeedAfterPoll(feed.id, { error: expectedError });
            }
            db.prepare("DELETE FROM feed_poll_jobs WHERE feed_id = ?").run(feed.id);
          }
        })();
      }
      let after = 0;
      type SeedFeedRow = Feed & { websub_status: string | null; websub_expires_at: string | null };
      while (!this.stopped) {
        const rows = db.prepare<[number], SeedFeedRow>(`SELECT f.*, w.status AS websub_status, w.expires_at AS websub_expires_at
          FROM feeds f
          LEFT JOIN websub_subscriptions w ON w.feed_id = f.id
          WHERE f.id > ? AND f.is_system_inbox = 0
          AND EXISTS (SELECT 1 FROM subscriptions s WHERE s.feed_id = f.id)
          AND NOT EXISTS (SELECT 1 FROM feed_poll_jobs j WHERE j.feed_id = f.id)
          AND (f.last_polled_at IS NULL OR f.last_polled_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now','-' || f.poll_interval_minutes || ' minutes'))
          ORDER BY f.id LIMIT 200`).all(after);
        if (!rows.length) break;
        const now = Date.now();
        const websubEnabled = isWebSubEnabled();
        db.transaction(() => {
          for (const feed of rows) {
            if (this.active.has(feed.id)) continue;
            const unsupported = unsupportedFeedPlatform(feed.url);
            if (unsupported) {
              const expectedError = unsupportedPlatformErrorCode(unsupported);
              if (feed.last_error !== expectedError) {
                updateFeedAfterPoll(feed.id, { error: expectedError });
              }
              continue;
            }
            if (feed.last_polled_at && Date.parse(feed.last_polled_at) + errorBackoffMs(feed.poll_interval_minutes, feed.consecutive_errors ?? 0, !feed.last_success_at) > now) continue;
            const hostMinMs = (hostPolicy(sourceHost(feed.url))?.minIntervalMinutes ?? 0) * 60_000;
            const websubActive = websubEnabled && feed.websub_status === "active" && feed.websub_expires_at !== null && Date.parse(feed.websub_expires_at) > now;
            const minIntervalMs = Math.max(hostMinMs, websubActive ? WEBSUB_FALLBACK_POLL_INTERVAL_MINUTES * 60_000 : 0);
            if (feed.last_polled_at && Date.parse(feed.last_polled_at) + minIntervalMs > now) continue;
            this.enqueue(feed);
          }
        })();
        after = rows[rows.length - 1].id;
        this.kick();
        await yieldTurn();
      }
      this.kick();
    })().finally(() => { this.seed = undefined; });
    return this.seed;
  }
  start(): void {
    if (this.timer || this.stopped) return;
    pollingContext.runInAsyncScope(() => {
      this.timer = setInterval(() => this.kick(), this.settings.tickMs);
      this.timer.unref();
      this.logTimer = setInterval(() => {
        try {
          console.log(JSON.stringify({ event: "feed_poll_metrics", ...this.metrics() }));
          console.log(JSON.stringify({ event: "feed_poll_host_metrics", hosts: this.hostMetrics(), queue: this.queueByHost(), cooldowns: this.activeCooldowns() }));
          db.prepare("DELETE FROM feed_poll_hosts WHERE retry_at <= ?").run(Date.now());
        } catch { console.error(JSON.stringify({ event: "feed_poll_queue_error", code: "metrics_storage_failure" })); }
      }, 60_000);
      this.logTimer.unref();
    });
  }
  kick(): void {
    if (this.stopped || Date.now() < this.storageBackoffUntil) return;
    if (this.pumping) { this.repump = true; return; }
    this.pumping = true;
    // Schedule in a new event-loop turn, including after a synchronous DB/eligibility failure.
    pollingContext.runInAsyncScope(() => setImmediate(() => {
      this.repump = false;
      try { this.pump(); }
      catch { console.error(JSON.stringify({ event: "feed_poll_queue_error", code: "queue_storage_or_eligibility_failure" })); }
      finally { this.pumping = false; if (this.repump) this.kick(); }
    }));
  }
  private pump() {
    while (!this.stopped && this.active.size < this.settings.concurrency) {
      const blockedHosts = [...new Set([...this.active.values()].map(entry => entry.host))]
        .filter(host => [...this.active.values()].filter(entry => entry.host === host).length >= (hostPolicy(host)?.concurrency ?? this.settings.hostConcurrency));
      // Feeds somebody is waiting for come first; everything else keeps its order of arrival.
      const job = db.prepare<[number, string, string, number, string], Job>(`SELECT j.* FROM feed_poll_jobs j
        WHERE j.available_at <= ?
        AND j.feed_id NOT IN (SELECT value FROM json_each(?))
        AND j.host NOT IN (SELECT value FROM json_each(?))
        AND NOT EXISTS (SELECT 1 FROM feed_poll_hosts h WHERE h.host = j.host AND h.retry_at > ?)
        ORDER BY CASE WHEN j.feed_id IN (SELECT value FROM json_each(?)) THEN 0 ELSE 1 END, j.enqueued_at, j.feed_id LIMIT 1`)
        .get(Date.now(), JSON.stringify([...this.active.keys()]), JSON.stringify(blockedHosts), Date.now(), JSON.stringify([...this.waiters.keys()]));
      if (!job) break;
      const feed = findFeedById(job.feed_id);
      if (!feed || feed.is_system_inbox || !this.eligible(feed.id)) {
        db.prepare("DELETE FROM feed_poll_jobs WHERE feed_id = ?").run(job.feed_id);
        this.resolve(job.feed_id, { newItems: 0, error: "feed_poll_not_allowed" });
        continue;
      }
      // A URL may have been changed since enqueue. Do not dispatch under its old host budget.
      let currentHost: string;
      try {
        currentHost = sourceHost(feed.url);
      } catch {
        db.prepare("DELETE FROM feed_poll_jobs WHERE feed_id = ?").run(job.feed_id);
        this.resolve(job.feed_id, { newItems: 0, error: "invalid_feed_url" });
        continue;
      }
      if (currentHost !== job.host) {
        db.prepare("UPDATE feed_poll_jobs SET host = ? WHERE feed_id = ?").run(currentHost, feed.id);
        continue;
      }
      const waiter = this.waiters.get(feed.id);
      if (waiter) clearTimeout(waiter.timer);
      const interactive = waiter !== undefined;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(new DOMException("Poll deadline exceeded", "TimeoutError")), this.settings.attemptTimeoutMs);
      const started = Date.now();
      const dueAt = feed.last_polled_at ? Date.parse(feed.last_polled_at) + feed.poll_interval_minutes * 60_000 : Date.parse(feed.created_at);
      const lag = Math.max(0, started - dueAt);
      this.counters.startLagMs += lag;
      this.counters.maxStartLagMs = Math.max(this.counters.maxStartLagMs, lag);
      const promise = this.run(job, feed, controller.signal, interactive).catch((error) => {
        console.error(JSON.stringify({ event: "feed_poll_queue_error", code: "attempt_storage_failure", message: error instanceof Error ? error.message : String(error) }));
        // Back off briefly on transient storage failures (e.g. SQLITE_BUSY) without permanently disabling polling.
        this.storageBackoffUntil = Date.now() + 5_000;
        return { newItems: 0, error: "feed_poll_storage_failure", deferred: true };
      }).finally(() => {
        clearTimeout(timeout);
        const duration = Date.now() - started;
        this.counters.durationMs += duration;
        this.counters.maxDurationMs = Math.max(this.counters.maxDurationMs, duration);
        this.counters.completed++;
        this.active.delete(feed.id);
        this.kick();
      });
      this.active.set(feed.id, { promise, controller, host: job.host });
      void promise.then(result => this.resolve(feed.id, result));
    }
  }
  private async run(job: Job, feed: Feed, signal: AbortSignal, interactive: boolean): Promise<PollResult> {
    const startedAt = Date.now();
    try {
      const result = await this.attempt(feed, signal, interactive);
      db.prepare("DELETE FROM feed_poll_jobs WHERE feed_id = ?").run(feed.id);
      if (!result.error) { this.counters.succeeded++; this.counters.newItems += result.newItems; this.recordHost(job.host, null); }
      else this.recordHost(job.host, result.error);
      return result;
    } catch (error) {
      if (this.stopped || error instanceof PollShutdownError) return { newItems: 0, error: null, deferred: true };
      if (error instanceof PollDeferredError) {
        this.counters.throttled++;
        db.prepare("UPDATE feed_poll_jobs SET available_at = ? WHERE feed_id = ?").run(error.retryAt, feed.id);
        return { newItems: 0, error: null, deferred: true, retryAt: error.retryAt };
      }
      this.counters.errors++;
      if (error instanceof FeedHttpError && [429, 503].includes(error.status)) this.counters.throttled++;
      const message = pollErrorCode(error);
      this.errorCounts[message] = (this.errorCounts[message] ?? 0) + 1;
      const cause = networkCause(error);
      this.recordHost(job.host, message, error instanceof FeedHttpError ? error.retryAt : undefined, cause);
      if (cause) this.logNetworkError(job.host, feed.id, cause, Date.now() - startedAt);
      if (error instanceof FeedHttpError && [429, 503].includes(error.status)) this.logThrottle(job.host, feed.id, error);
      if (error instanceof UnsupportedFeedPlatformError) {
        db.transaction(() => {
          updateFeedAfterPoll(feed.id, { error: message });
          db.prepare("DELETE FROM feed_poll_jobs WHERE feed_id = ?").run(feed.id);
        })();
        return { newItems: 0, error: message };
      }
      const transient = isTransient(error);
      const retry = transient && job.attempts < this.settings.maxRetries;
      const retryAt = Math.max(Date.now() + retryDelay(job.attempts, this.settings), error instanceof FeedHttpError ? error.retryAt ?? 0 : 0);
      const nextErrors = (feed.consecutive_errors ?? 0) + 1;
      const resumeAt = retry ? retryAt : Math.max(retryAt, Date.now() + errorBackoffMs(feed.poll_interval_minutes, nextErrors, !feed.last_success_at));
      db.transaction(() => {
        updateFeedAfterPoll(feed.id, { error: message });
        if (retry) {
          // Rejoin the tail: a failing source cannot repeatedly displace fresh work.
          db.prepare("UPDATE feed_poll_jobs SET attempts = attempts + 1, available_at = ?, enqueued_at = ? WHERE feed_id = ?").run(retryAt, Date.now(), feed.id);
        } else {
          // Exhausted/permanent failures resume only on the next regular interval. Manual triggers
          // join this durable delay instead of starting a fresh retry budget immediately.
          db.prepare("UPDATE feed_poll_jobs SET attempts = 0, available_at = ?, enqueued_at = ? WHERE feed_id = ?")
            .run(resumeAt, Date.now(), feed.id);
        }
      })();
      if (retry) this.counters.retries++;
      return { newItems: 0, error: message, ...(transient ? { deferred: true, retryAt: resumeAt } : {}) };
    }
  }
  private recordHost(host: string, code: string | null, retryAt?: number, cause?: string | null): void {
    let stats = this.hostStats.get(host);
    if (!stats) {
      if (this.hostStats.size >= 2000) this.hostStats.delete(this.hostStats.keys().next().value!);
      stats = { ok: 0, errors: {}, causes: {}, lastError: null, lastErrorAt: null, lastRetryAt: null };
    }
    if (code === null) stats.ok++;
    else {
      stats.errors[code] = (stats.errors[code] ?? 0) + 1;
      stats.lastError = code;
      stats.lastErrorAt = Date.now();
      if (retryAt) stats.lastRetryAt = retryAt;
      if (cause) stats.causes[cause] = (stats.causes[cause] ?? 0) + 1;
    }
    this.hostStats.set(host, stats);
  }
  /** One line per host and minute: enough to tell rate limiting from bot checks without flooding the log. */
  private logThrottle(host: string, feedId: number, error: FeedHttpError): void {
    const now = Date.now();
    if (now - (this.throttleLoggedAt.get(host) ?? 0) < THROTTLE_LOG_INTERVAL_MS) return;
    if (this.throttleLoggedAt.size >= 2000) {
      for (const [key, ts] of this.throttleLoggedAt) {
        if (now - ts >= THROTTLE_LOG_INTERVAL_MS) this.throttleLoggedAt.delete(key);
      }
      if (this.throttleLoggedAt.size >= 2000) this.throttleLoggedAt.delete(this.throttleLoggedAt.keys().next().value!);
    }
    this.throttleLoggedAt.set(host, now);
    console.log(JSON.stringify({ event: "feed_poll_throttled", host, feedId, status: error.status,
      retryAfter: error.detail?.retryAfter ?? null, server: error.detail?.server ?? null, via: error.detail?.via ?? null,
      retryInMs: error.retryAt ? Math.max(0, error.retryAt - now) : null, hostCooldownMs: Math.max(0, feedRequests.cooldown(host) - now) }));
  }
  /** One line per host and minute with the underlying reason and the time until the attempt failed. */
  private logNetworkError(host: string, feedId: number, cause: string, elapsedMs: number): void {
    const now = Date.now();
    const key = `net:${host}`;
    if (now - (this.throttleLoggedAt.get(key) ?? 0) < THROTTLE_LOG_INTERVAL_MS) return;
    this.throttleLoggedAt.set(key, now);
    console.log(JSON.stringify({ event: "feed_poll_network_error", host, feedId, cause, elapsedMs }));
  }
  /** Hosts holding the most due jobs: shows which sources fill the queue and how long they have waited. */
  queueByHost() {
    const now = Date.now();
    return db.prepare<[number, number, number], { host: string; pending: number; due: number; oldestMs: number }>(`SELECT host, COUNT(*) pending,
      COALESCE(SUM(available_at <= ?),0) due, COALESCE(MAX(? - enqueued_at),0) oldestMs FROM feed_poll_jobs
      GROUP BY host ORDER BY due DESC, pending DESC LIMIT ?`).all(now, now, HOST_METRICS_LIMIT);
  }
  /** Hosts currently held back by a rate-limit cooldown, with the remaining time. */
  activeCooldowns() {
    const now = Date.now();
    return db.prepare<[number, number], { host: string; remainingMs: number }>(`SELECT host, retry_at - ? remainingMs FROM feed_poll_hosts
      WHERE retry_at > ? ORDER BY retry_at DESC LIMIT 20`).all(now, now);
  }
  /** Cumulative per-host outcomes since start; only hosts with errors, worst first. */
  hostMetrics() {
    return [...this.hostStats.entries()]
      .map(([host, stats]) => ({ host, ...stats, errorTotal: Object.values(stats.errors).reduce((sum, n) => sum + n, 0) }))
      .filter(entry => entry.errorTotal > 0)
      .sort((a, b) => b.errorTotal - a.errorTotal)
      .slice(0, HOST_METRICS_LIMIT);
  }
  private resolve(id: number, result: PollResult) {
    const waiter = this.waiters.get(id);
    if (!waiter) return;
    clearTimeout(waiter.timer);
    this.waiters.delete(id);
    waiter.resolve(result);
  }
  metrics() {
    const now = Date.now();
    const queue = db.prepare<[number, number], { pending: number; due: number; oldestMs: number }>(`SELECT COUNT(*) pending,
      COALESCE(SUM(available_at <= ?),0) due, COALESCE(MAX(? - enqueued_at),0) oldestMs FROM feed_poll_jobs`).get(now, now)!;
    const { completed, ...counters } = this.counters;
    return { ...queue, errorCounts: { ...this.errorCounts }, meanDurationMs: this.counters.durationMs / Math.max(1, completed), meanStartLagMs: this.counters.startLagMs / Math.max(1, completed), running: this.active.size, waiters: this.waiters.size, requests: feedRequests.stats, push: pushOutboxMetrics(),
      completed, ...counters, elapsedMs: now - this.since,
      throughputPerSecond: completed / Math.max(1, (now - this.since) / 1000) };
  }
  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    if (this.logTimer) clearInterval(this.logTimer);
    for (const id of this.waiters.keys()) this.resolve(id, { newItems: 0, error: null, deferred: true });
    for (const entry of this.active.values()) entry.controller.abort(new PollShutdownError());
    await Promise.allSettled([...this.active.values()].map(entry => entry.promise));
    await this.seed;
  }
}
