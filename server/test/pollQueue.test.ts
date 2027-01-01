import { AsyncLocalStorage } from "node:async_hooks";
import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

process.env.DATABASE_PATH = ":memory:";
process.env.SESSION_SECRET = "poll-queue-test-secret-at-least-32-chars";
const { db, runMigrations } = await import("../src/db/index.js");
const { PollQueue, retryDelay, errorBackoffMs, networkCause } = await import("../src/feeds/pollQueue.js");
const { readPollSettings } = await import("../src/feeds/pollSettings.js");
const { FeedHttpError } = await import("../src/feeds/fetcher.js");
const { createFeed, subscribe } = await import("../src/feeds/repository.js");
runMigrations();
const user = Number(db.prepare("INSERT INTO users(email,password_hash,display_name) VALUES ('queue@example.test','x','Queue')").run().lastInsertRowid);
const settings = { ...readPollSettings(), concurrency: 3, hostConcurrency: 1, maxWaiters: 3, attemptTimeoutMs: 100, retryBaseMs: 20, retryMaxMs: 100, tickMs: 20, maxRetries: 2 };
function feed(host: string, index: string | number) {
  const f = createFeed(`https://${host}/${index}`, 15); subscribe(user, f.id); return f;
}
async function until(check: () => boolean, timeout = 3000) {
  const end = Date.now() + timeout;
  while (!check()) { assert.ok(Date.now() < end, "condition timed out"); await sleep(5); }
}
function reset() { db.exec("DELETE FROM feeds; DELETE FROM feed_poll_hosts"); }

test("poll queue: bounds, host fairness, single-flight, bounded waiters and current feed data", async () => {
  reset();
  let running = 0; let maximum = 0;
  const hosts = new Map<string, number>();
  const seen: number[] = [];
  const q = new PollQueue(async (f, signal) => {
    const host = new URL(f.url).hostname;
    running++; maximum = Math.max(maximum, running);
    hosts.set(host, (hosts.get(host) ?? 0) + 1);
    assert.equal(hosts.get(host), 1);
    seen.push(f.id);
    try { await sleep(25, undefined, { signal }); return { newItems: 1, error: null }; }
    finally { running--; hosts.set(host, hosts.get(host)! - 1); }
  }, () => true, { ...settings, attemptTimeoutMs: 500 });
  const hot = Array.from({ length: 12 }, (_, i) => feed("hot.example.test", i));
  const cold = [feed("cold.example.test", 1), feed("other.example.test", 1)];
  for (const f of [...hot, ...cold]) q.enqueue(f);
  const a = q.submit(hot[0]);
  const b = q.submit(hot[0]);
  assert.equal(a, b, "queued callers share one Promise");
  await until(() => seen.includes(hot[0].id));
  const c = q.submit(hot[0]);
  assert.deepEqual(await a, await c);
  await until(() => q.metrics().pending === 0 && q.metrics().running === 0);
  assert.equal(maximum, 3);
  assert.equal(seen.filter(id => id === hot[0].id).length, 1);
  assert.ok(seen.indexOf(cold[0].id) < 3, "hot host does not hide later hosts");
  assert.equal(new Set(seen).size, 14, "every due feed eventually runs");
  await q.stop();
});

test("poll queue: retries back off, release workers, honor Retry-After and cannot be reset manually", async () => {
  reset();
  const times: number[] = [];
  const faulty = feed("fault.example.test", 1);
  const good = feed("good.example.test", 1);
  const q = new PollQueue(async f => {
    if (f.id === faulty.id) { times.push(Date.now()); throw new FeedHttpError(503, times[0] + 150, "fault.example.test"); }
    return { newItems: 1, error: null };
  }, () => true, { ...settings, concurrency: 1 });
  q.start();
  const first = await q.submit(faulty);
  assert.equal(first.deferred, true);
  assert.ok(first.retryAt! >= times[0] + 150);
  assert.equal((await q.submit(faulty)).deferred, true);
  assert.equal(times.length, 1);
  assert.equal((await q.submit(good)).newItems, 1, "backoff never holds the worker");
  await until(() => times.length === 3);
  await until(() => q.metrics().running === 0);
  await sleep(50);
  assert.equal(times.length, 3, "initial attempt plus two retries only");
  assert.ok(times[1] - times[0] >= 145);
  assert.equal((await q.submit(faulty)).deferred, true);
  assert.equal(times.length, 3, "manual request cannot reset exhausted budget");
  assert.equal(q.metrics().retries, 2);
  await q.stop();
  assert.equal(retryDelay(0, settings, 0), 10);
  assert.equal(retryDelay(1, settings, 1), 40);
  assert.equal(retryDelay(10, settings, 1), 100);
});

test("poll queue: deadline frees capacity, shutdown preserves jobs and restart reloads them", async () => {
  reset();
  const stalled = feed("stalled.example.test", 1);
  const good = feed("good.example.test", 2);
  const q = new PollQueue(async (_f, signal) => { await sleep(10_000, undefined, { signal }); return { newItems: 0, error: null }; }, () => true, { ...settings, concurrency: 1 });
  const result = await q.submit(stalled);
  assert.equal(result.error, "feed_timeout");
  assert.equal(result.deferred, true);
  assert.equal(q.metrics().running, 0);
  const waiting = q.submit(good);
  await until(() => q.metrics().running === 1);
  await q.stop();
  assert.equal((await waiting).deferred, true);
  const draining = feed("draining.example.test", 1);
  assert.equal((await q.submit(draining)).deferred, true);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM feed_poll_jobs").get()!.n, 3, "requests arriving during HTTP drain remain durable");
  const done: number[] = [];
  const restart = new PollQueue(async f => { done.push(f.id); return { newItems: 0, error: null }; }, () => true, settings);
  restart.start(); restart.kick();
  await until(() => restart.metrics().pending === 0 && restart.metrics().running === 0);
  assert.deepEqual(new Set(done), new Set([stalled.id, good.id, draining.id]));
  await restart.stop();
});

test("poll queue: admission is bounded and pending work remains durable after caller timeout", async () => {
  reset();
  const q = new PollQueue(async (_f, signal) => { await sleep(1000, undefined, { signal }); return { newItems: 0, error: null }; }, () => true, { ...settings, concurrency: 1, maxWaiters: 2 });
  const feeds = Array.from({ length: 20 }, (_, i) => feed("bounded.example.test", i));
  const requests = feeds.map(f => q.submit(f));
  assert.ok(q.metrics().waiters <= 2);
  const results = await Promise.all(requests);
  assert.ok(results.filter(result => result.deferred).length >= 18);
  assert.equal(q.metrics().pending, 20);
  await q.stop();
});

test("poll queue: capability changes cancel queued jobs before I/O", async () => {
  reset();
  let allowed = true; let calls = 0;
  const q = new PollQueue(async () => { calls++; return { newItems: 0, error: null }; }, () => allowed, settings);
  const f = feed("access.example.test", 1);
  q.enqueue(f); allowed = false; q.kick();
  await until(() => q.metrics().pending === 0);
  assert.equal(calls, 0);
  await q.stop();
});

test("poll queue: disabling immediate retries still preserves transient initial failures for the regular interval", async () => {
  reset();
  const f = feed("no-extra-retry.example.test", 1);
  const q = new PollQueue(async () => { throw new FeedHttpError(503, undefined, "no-extra-retry.example.test"); }, () => true, { ...settings, maxRetries: 0 });
  const result = await q.submit(f);
  assert.equal(result.deferred, true, "a transient failure must not be treated as an invalid new subscription");
  assert.ok(result.retryAt! >= Date.now() + 899_000);
  assert.equal(q.metrics().retries, 0);
  assert.equal(q.metrics().pending, 1);
  await q.stop();
});

test("background polling must not inherit stale request capability caches", async () => {
  reset();
  const requestCache = new AsyncLocalStorage<boolean>();
  let allowed = true; let calls = 0;
  const q = new PollQueue(async () => { calls++; assert.equal(requestCache.getStore(),undefined); return { newItems: 0, error: null }; }, () => requestCache.getStore() ?? allowed, settings);
  const f = feed("request-cache.example.test",1);
  const result = requestCache.run(true, () => q.submit(f));
  allowed = false;
  assert.equal((await result).error,"feed_poll_not_allowed");
  assert.equal(calls,0,"worker resolves current permissions outside the originating request's cache");
  await q.stop();
});

test("poll queue: a feed somebody waits for is polled before older scheduled work and is marked interactive", async () => {
  reset();
  const seen: Array<{ id: number; interactive: boolean }> = [];
  const q = new PollQueue(async (f, signal, interactive) => {
    seen.push({ id: f.id, interactive });
    await sleep(15, undefined, { signal });
    return { newItems: 0, error: null };
  }, () => true, { ...settings, concurrency: 1, hostConcurrency: 1, attemptTimeoutMs: 1000 });
  const background = [feed("one.example.test", 1), feed("two.example.test", 1), feed("three.example.test", 1)];
  for (const f of background) q.enqueue(f);
  const wanted = feed("wanted.example.test", 1);
  const result = q.submit(wanted);
  await until(() => seen.length === 4);
  await result;
  assert.deepEqual(seen[0], { id: wanted.id, interactive: true });
  assert.deepEqual(seen.slice(1).map(entry => entry.interactive), [false, false, false]);
  assert.deepEqual(seen.slice(1).map(entry => entry.id), background.map(f => f.id), "background work keeps its order of arrival");
  await q.stop();
});

test("poll queue: repeated errors apply exponential backoff in both run and seedDue", async () => {
  reset();
  assert.equal(errorBackoffMs(15, 0), 15 * 60_000);
  assert.equal(errorBackoffMs(15, 3), 15 * 60_000);
  assert.equal(errorBackoffMs(15, 4), 30 * 60_000);
  assert.equal(errorBackoffMs(15, 5), 60 * 60_000);
  assert.equal(errorBackoffMs(15, 6), 120 * 60_000);
  assert.equal(errorBackoffMs(15, 20), 24 * 60 * 60_000);

  const broken = feed("broken.example.test", 1);
  const healthy = feed("healthy.example.test", 1);
  const thirtyMinAgo = new Date(Date.now() - 30 * 60_000).toISOString();
  db.prepare("UPDATE feeds SET last_polled_at = ?, consecutive_errors = 6 WHERE id = ?").run(thirtyMinAgo, broken.id);
  db.prepare("UPDATE feeds SET last_polled_at = ?, consecutive_errors = 0 WHERE id = ?").run(thirtyMinAgo, healthy.id);

  const seen: number[] = [];
  const q = new PollQueue(async f => { seen.push(f.id); return { newItems: 0, error: null }; }, () => true, settings);
  await q.seedDue();
  await until(() => q.metrics().pending === 0 && q.metrics().running === 0);
  assert.deepEqual(seen, [healthy.id], "seedDue skips repeatedly failing feeds still in exponential backoff");
  await q.stop();
});


test("poll queue: per-host metrics aggregate outcomes and throttle logs are rate-limited", async () => {
  reset();
  const lines: string[] = [];
  const original = console.log;
  console.log = (line: unknown) => { lines.push(String(line)); };
  try {
    const bad = [feed("limited.example.test", 1), feed("limited.example.test", 2)];
    const good = feed("fine.example.test", 1);
    const q = new PollQueue(async f => {
      if (f.url.includes("limited.example.test")) throw new FeedHttpError(503, undefined, "limited.example.test", { retryAfter: "120", server: "test-edge", via: null });
      return { newItems: 0, error: null };
    }, () => true, { ...settings, maxRetries: 0 });
    for (const f of bad) await q.submit(f);
    await q.submit(good);
    const hosts = q.hostMetrics();
    assert.equal(hosts.length, 1, "only hosts with errors are reported");
    assert.equal(hosts[0].host, "limited.example.test");
    assert.deepEqual(hosts[0].errors, { feed_http_503: 2 });
    const throttled = lines.map(l => JSON.parse(l)).filter(l => l.event === "feed_poll_throttled");
    assert.equal(throttled.length, 1, "one throttle line per host and minute");
    assert.equal(throttled[0].retryAfter, "120");
    assert.equal(throttled[0].server, "test-edge");
    await q.stop();
  } finally { console.log = original; }
});

test("poll queue: network failures record the underlying cause per host", async () => {
  reset();
  assert.equal(networkCause(new TypeError("fetch failed", { cause: Object.assign(new Error("x"), { code: "ECONNRESET" }) })), "ECONNRESET");
  assert.equal(networkCause(new TypeError("fetch failed")), "unknown");
  assert.equal(networkCause(new Error("other")), null);
  const lines: string[] = [];
  const original = console.log;
  console.log = (line: unknown) => { lines.push(String(line)); };
  try {
    const f1 = feed("reset.example.test", 1);
    const f2 = feed("reset.example.test", 2);
    const q = new PollQueue(async () => { throw new TypeError("fetch failed", { cause: Object.assign(new Error("x"), { code: "ECONNRESET" }) }); },
      () => true, { ...settings, maxRetries: 0 });
    await q.submit(f1); await q.submit(f2);
    const host = q.hostMetrics().find(h => h.host === "reset.example.test")!;
    assert.deepEqual(host.causes, { ECONNRESET: 2 });
    const logged = lines.map(l => JSON.parse(l)).filter(l => l.event === "feed_poll_network_error");
    assert.equal(logged.length, 1);
    assert.equal(logged[0].cause, "ECONNRESET");
    assert.equal(typeof logged[0].elapsedMs, "number");
    await q.stop();
  } finally { console.log = original; }
});

test("poll queue: queue breakdown lists hosts by due jobs and active cooldowns", async () => {
  reset();
  db.exec("DELETE FROM feed_poll_jobs");
  const q = new PollQueue(async () => ({ newItems: 0, error: null }), () => true, settings);
  for (let i = 0; i < 3; i++) q.enqueue(feed("many.example.test", i));
  q.enqueue(feed("few.example.test", 1));
  db.prepare("INSERT INTO feed_poll_hosts(host,retry_at) VALUES (?,?)").run("many.example.test", Date.now() + 60_000);
  const queue = q.queueByHost();
  assert.equal(queue[0].host, "many.example.test");
  assert.equal(queue[0].due, 3);
  assert.equal(queue[0].pending, 3);
  assert.equal(queue[1].host, "few.example.test");
  const cooldowns = q.activeCooldowns();
  assert.equal(cooldowns.length, 1);
  assert.equal(cooldowns[0].host, "many.example.test");
  assert.ok(cooldowns[0].remainingMs > 0 && cooldowns[0].remainingMs <= 60_000);
  await q.stop();
});

test("poll queue: news.google.com is polled at most every 60 minutes, one request at a time and 4 seconds apart", async () => {
  reset();
  db.exec("DELETE FROM feed_poll_jobs");
  const { hostPolicy } = await import("../src/feeds/pollSettings.js");
  assert.deepEqual(hostPolicy("news.google.com"), { concurrency: 1, minIntervalMinutes: 60, requestGapMs: 4_000 });
  const recent = new Date(Date.now() - 45 * 60_000).toISOString();
  const old = new Date(Date.now() - 70 * 60_000).toISOString();
  const young = feed("news.google.com", "young"); const aged = feed("news.google.com", "aged"); const other = feed("other.example.test", "other");
  db.prepare("UPDATE feeds SET last_polled_at = ? WHERE id IN (?, ?)").run(recent, young.id, other.id);
  db.prepare("UPDATE feeds SET last_polled_at = ? WHERE id = ?").run(old, aged.id);
  const seen: number[] = [];
  const q = new PollQueue(async f => { seen.push(f.id); return { newItems: 0, error: null }; }, () => true, settings);
  await q.seedDue();
  await until(() => seen.length >= 2);
  await q.stop();
  assert.ok(!seen.includes(young.id), "polled 45 minutes ago, below the 60 minute minimum for this host");
  assert.ok(seen.includes(aged.id));
  assert.ok(seen.includes(other.id), "other hosts keep the feed's own 15 minute interval");
});

test("poll queue: seedDue immediately marks queued unsupported platform feeds and drops their backoff jobs", async () => {
  reset();
  db.exec("DELETE FROM feed_poll_jobs");
  const feedly = feed("feedly.com", "f/alert/95406669-9967-4a76-92b6-b4b40a066b13");
  const proxy = feed("feedproxy.feedly.com", "dba27ba2-e4b2-4f32-a0de-4e78ebebee90");
  const future = Date.now() + 7 * 24 * 60 * 60_000;
  db.prepare("UPDATE feeds SET last_error = 'feed_http_403' WHERE id IN (?, ?)").run(feedly.id, proxy.id);
  db.prepare("INSERT INTO feed_poll_jobs(feed_id, host, enqueued_at, available_at) VALUES (?, ?, ?, ?)").run(feedly.id, "feedly.com", Date.now(), future);
  db.prepare("INSERT INTO feed_poll_jobs(feed_id, host, enqueued_at, available_at) VALUES (?, ?, ?, ?)").run(proxy.id, "feedproxy.feedly.com", Date.now(), future);
  const q = new PollQueue(async () => ({ newItems: 0, error: null }), () => true, settings);
  await q.seedDue();
  await q.stop();
  assert.equal(db.prepare("SELECT last_error FROM feeds WHERE id = ?").get(feedly.id)!.last_error, "feedly_feeds_unsupported");
  assert.equal(db.prepare("SELECT last_error FROM feeds WHERE id = ?").get(proxy.id)!.last_error, "feedly_feeds_unsupported");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM feed_poll_jobs WHERE feed_id IN (?, ?)").get(feedly.id, proxy.id)!.n, 0);
});

test("request gate: hosts with a policy run one request at a time with a gap between starts", async () => {
  const { RequestGate } = await import("../src/feeds/requestGate.js");
  const gate = new RequestGate({ ...settings, concurrency: 4, hostConcurrency: 2 });
  const controller = new AbortController();
  const starts: number[] = [];
  let running = 0; let maximum = 0;
  await Promise.all([1, 2, 3].map(async () => {
    const release = await gate.acquire("news.ycombinator.com", controller.signal);
    starts.push(Date.now()); running++; maximum = Math.max(maximum, running);
    await sleep(10); running--; release();
  }));
  assert.equal(maximum, 1);
  assert.ok(starts[1] - starts[0] >= 1_900 && starts[2] - starts[1] >= 1_900, `gaps were ${starts[1] - starts[0]} and ${starts[2] - starts[1]} ms`);
  gate.stop();
});

test("poll settings and fetcher: YouTube uses conservative host policy and HTTP 503 applies full cooldown", async () => {
  const { hostPolicy } = await import("../src/feeds/pollSettings.js");
  assert.deepEqual(hostPolicy("www.youtube.com"), { concurrency: 1, minIntervalMinutes: 120, requestGapMs: 10_000 });
  assert.deepEqual(hostPolicy("youtube.com"), { concurrency: 1, minIntervalMinutes: 120, requestGapMs: 10_000 });

  const { createServer } = await import("node:http");
  const { fetchFeed } = await import("../src/feeds/fetcher.js");
  const prevPrivate = process.env.ALLOW_PRIVATE_FEEDS;
  const prevCooldown = process.env.POLL_RATE_LIMIT_COOLDOWN_MS;
  process.env.ALLOW_PRIVATE_FEEDS = "true";
  process.env.POLL_RATE_LIMIT_COOLDOWN_MS = "15000";
  const server = createServer((_req, res) => { res.writeHead(503).end("Service Unavailable"); });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  try {
    db.exec("DELETE FROM feed_poll_hosts");
    const started = Date.now();
    await assert.rejects(() => fetchFeed(`http://127.0.0.1:${port}/feed.xml`), (err: unknown) => {
      assert.ok(err instanceof FeedHttpError);
      assert.equal(err.status, 503);
      assert.ok((err.retryAt ?? 0) >= started + 14_000, `expected 503 retryAt >= 14s, got ${(err.retryAt ?? 0) - started}ms`);
      return true;
    });
    const cooldown = db.prepare<[string], { retry_at: number }>("SELECT retry_at FROM feed_poll_hosts WHERE host = ?").get("127.0.0.1");
    assert.ok((cooldown?.retry_at ?? 0) >= started + 14_000);
  } finally {
    db.exec("DELETE FROM feed_poll_hosts");
    server.close();
    if (prevPrivate === undefined) delete process.env.ALLOW_PRIVATE_FEEDS; else process.env.ALLOW_PRIVATE_FEEDS = prevPrivate;
    if (prevCooldown === undefined) delete process.env.POLL_RATE_LIMIT_COOLDOWN_MS; else process.env.POLL_RATE_LIMIT_COOLDOWN_MS = prevCooldown;
  }
});

test("poll queue: active WebSub feeds stretch fallback polling to 24 hours", async () => {
  const prevWebSub = process.env.WEBSUB_ENABLED;
  try {
    reset();
    db.exec("DELETE FROM feed_poll_jobs; DELETE FROM websub_subscriptions");
    const addWebSub = (feedId: number, status: string, expiresOffsetMs: number) => {
      db.prepare(
        `INSERT INTO websub_subscriptions (feed_id, hub_url, topic_url, callback_token, secret, status, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        feedId,
        "https://pubsubhubbub.appspot.com/",
        `https://www.youtube.com/feeds/videos.xml?channel_id=UC${feedId}`,
        `token-${feedId}`,
        `secret-${feedId}`,
        status,
        new Date(Date.now() + expiresOffsetMs).toISOString(),
      );
    };

    const threeHoursAgo = new Date(Date.now() - 3 * 60 * 60_000).toISOString();
    const twentyFiveHoursAgo = new Date(Date.now() - 25 * 60 * 60_000).toISOString();
    const futureLease = 5 * 24 * 60 * 60_000;
    const expiredLease = -60_000;

    const activeRecent = feed("www.youtube.com", "feeds/videos.xml?channel_id=UCactiveRecent");
    const activeFallback = feed("www.youtube.com", "feeds/videos.xml?channel_id=UCactiveFallback");
    const expired = feed("www.youtube.com", "feeds/videos.xml?channel_id=UCexpired");
    const initial = feed("www.youtube.com", "feeds/videos.xml?channel_id=UCinitial");

    db.prepare("UPDATE feeds SET last_polled_at = ? WHERE id IN (?, ?)").run(threeHoursAgo, activeRecent.id, expired.id);
    db.prepare("UPDATE feeds SET last_polled_at = ? WHERE id = ?").run(twentyFiveHoursAgo, activeFallback.id);
    addWebSub(activeRecent.id, "active", futureLease);
    addWebSub(activeFallback.id, "active", futureLease);
    addWebSub(expired.id, "active", expiredLease);
    addWebSub(initial.id, "active", futureLease);

    process.env.WEBSUB_ENABLED = "true";
    const enqueuedWhenEnabled: number[] = [];
    const q1 = new PollQueue(async (f) => { enqueuedWhenEnabled.push(f.id); return { newItems: 0, error: null }; }, () => true, settings);
    await q1.seedDue();
    await until(() => enqueuedWhenEnabled.length >= 3);
    await q1.stop();
    assert.ok(!enqueuedWhenEnabled.includes(activeRecent.id), "active WebSub feed polled 3h ago must wait for 24h fallback");
    assert.ok(enqueuedWhenEnabled.includes(activeFallback.id), "active WebSub feed polled 25h ago must run fallback poll");
    assert.ok(enqueuedWhenEnabled.includes(expired.id), "expired WebSub lease must use normal host interval");
    assert.ok(enqueuedWhenEnabled.includes(initial.id), "never-polled feed must run initial poll immediately");

    db.exec("DELETE FROM feed_poll_jobs");
    process.env.WEBSUB_ENABLED = "false";
    const enqueuedWhenDisabled: number[] = [];
    const q2 = new PollQueue(async (f) => { enqueuedWhenDisabled.push(f.id); return { newItems: 0, error: null }; }, () => true, settings);
    await q2.seedDue();
    await until(() => enqueuedWhenDisabled.includes(activeRecent.id));
    await q2.stop();
    assert.ok(enqueuedWhenDisabled.includes(activeRecent.id), "disabled WebSub must fall back to normal host interval");
  } finally {
    if (prevWebSub === undefined) delete process.env.WEBSUB_ENABLED; else process.env.WEBSUB_ENABLED = prevWebSub;
  }
});
