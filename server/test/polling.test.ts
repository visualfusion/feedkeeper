import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

process.env.DATABASE_PATH = ":memory:";
process.env.SESSION_SECRET = "poll-integration-secret-at-least-32-chars";
process.env.ALLOW_PRIVATE_FEEDS = "true";
process.env.POLL_CONCURRENCY = "3";
process.env.POLL_HOST_CONCURRENCY = "1";
process.env.POLL_REQUEST_TIMEOUT_MS = "150";
process.env.POLL_ATTEMPT_TIMEOUT_MS = "500";
process.env.POLL_RETRY_BASE_MS = "50";
process.env.POLL_TICK_MS = "20";
const { db, runMigrations } = await import("../src/db/index.js");
const { fetchFeed, fetchImage, parseRetryAfter, parseRateLimitReset, FeedHttpError } = await import("../src/feeds/fetcher.js");
const { feedRequests, RequestGate, sourceHost } = await import("../src/feeds/requestGate.js");
const { readPollSettings, DEFAULT_POLL_USER_AGENT, PLAIN_POLL_USER_AGENT } = await import("../src/feeds/pollSettings.js");
const repo = await import("../src/feeds/repository.js");
const poller = await import("../src/feeds/poller.js");
const { setPushSender, saveDevice } = await import("../src/push.js");
runMigrations();

function base(server: ReturnType<typeof createServer>) { return `http://127.0.0.1:${(server.address() as AddressInfo).port}`; }
async function listen(server: ReturnType<typeof createServer>) { await new Promise<void>(done => server.listen(0, "127.0.0.1", done)); return base(server); }
async function close(server: ReturnType<typeof createServer>) { server.closeAllConnections(); await new Promise<void>(done => server.close(() => done())); }

test("Retry-After accepts seconds and HTTP dates, rejecting invalid/negative/fractional delays", () => {
  const now = Date.parse("2026-10-09T12:00:00Z");
  assert.equal(parseRetryAfter("120", now), now + 120000);
  assert.equal(parseRetryAfter("Fri, 09 Oct 2026 12:01:00 GMT", now), now + 60000);
  assert.equal(parseRetryAfter("Thu, 08 Oct 2026 12:01:00 GMT", now), now);
  assert.equal(parseRetryAfter("Friday, 09-Oct-26 12:01:00 GMT", now), now + 60000);
  assert.equal(parseRetryAfter("Fri Oct  9 12:01:00 2026", now), now + 60000);
  for (const value of [null, "", "-5", "1.5", "tomorrow", "Mon nonsense", "Monday October 9 2026"]) assert.equal(parseRetryAfter(value, now), undefined);
});

test("X-RateLimit-Remaining/Reset defers host proactively when quota hits zero", async () => {
  const now = Date.parse("2026-10-09T12:00:00Z");
  const hdrs = (map: Record<string, string>) => ({ get: (k: string) => map[k.toLowerCase()] ?? null });
  assert.equal(parseRateLimitReset(hdrs({ "x-ratelimit-remaining": "0.0", "x-ratelimit-reset": "52" }), now), now + 53000);
  assert.equal(parseRateLimitReset(hdrs({ "x-ratelimit-remaining": "1", "x-ratelimit-reset": "52" }), now), undefined);
  assert.equal(parseRateLimitReset(hdrs({ "x-ratelimit-reset": "30" }), now, true), now + 31000);

  const server = createServer((_req, res) => {
    res.writeHead(200, { "x-ratelimit-remaining": "0.0", "x-ratelimit-reset": "30" }).end("<rss><channel><title>OK</title></channel></rss>");
  });
  const baseUrl = await listen(server);
  try {
    db.exec("DELETE FROM feed_poll_hosts");
    const first = await fetchFeed(`${baseUrl}/r/test.rss`);
    assert.equal(first.notModified, false);
    const row = db.prepare("SELECT retry_at FROM feed_poll_hosts").get() as { retry_at: number } | undefined;
    assert.ok(row && row.retry_at >= Date.now() + 25_000, "200 OK with remaining=0 defers the host");
    await assert.rejects(fetchFeed(`${baseUrl}/r/other.rss`), /poll_deferred/);
    db.exec("DELETE FROM feed_poll_hosts");
  } finally { await close(server); }
});

test("shared HTTP gate: hosts ignore ports, later hosts pass a blocked host, bounded waiters cancel cleanly", async () => {
  const settings = { ...readPollSettings(), concurrency: 2, hostConcurrency: 1, maxWaiters: 2 };
  const gate = new RequestGate(settings);
  assert.equal(sourceHost("https://EXAMPLE.test.:443/a"), "example.test");
  const signal = new AbortController();
  const release = await gate.acquire("one", signal.signal);
  const waiting = gate.acquire("one", signal.signal);
  const releaseOther = await gate.acquire("two", signal.signal);
  assert.equal(gate.stats.running, 2);
  const overflow = gate.acquire("three", signal.signal);
  await assert.rejects(gate.acquire("four", signal.signal), /request_queue_full/);
  signal.abort(new Error("cancelled"));
  await assert.rejects(waiting, /cancelled/);
  await assert.rejects(overflow, /cancelled/);
  release(); releaseOther();
  assert.deepEqual(gate.stats, { running: 0, waiting: 0 });
  gate.stop();
  await assert.rejects(gate.acquire("one", new AbortController().signal), /poll_shutdown/);
});

test("shared HTTP gate: interactive requests go ahead of background work and take a place in a full queue", async () => {
  const gate = new RequestGate({ ...readPollSettings(), concurrency: 1, hostConcurrency: 1, maxWaiters: 2 });
  const signal = new AbortController().signal;
  const order: string[] = [];
  const held = await gate.acquire("held", signal);
  const first = gate.acquire("a", signal, "background").then(release => { order.push("first background"); release(); });
  const second = gate.acquire("b", signal, "background").then(release => { order.push("second background"); release(); });
  const evicted = gate.acquire("c", signal, "background");
  await assert.rejects(evicted, /request_queue_full/, "a background request is turned away at once when the queue is full");
  const interactive = gate.acquire("d", signal, "interactive").then(release => { order.push("interactive"); release(); });
  await assert.rejects(second, /request_queue_full/, "the newest background request makes room for the interactive one");
  assert.deepEqual(gate.stats, { running: 1, waiting: 2 });
  held();
  await Promise.all([first, interactive]);
  assert.deepEqual(order, ["interactive", "first background"]);
  gate.stop();
});

test("HTTP deadline starts with the gate slot, so waiting behind other requests does not use it up", async () => {
  const source = createServer((_req, res) => res.end("<rss><channel><title>Feed</title></channel></rss>"));
  const url = await listen(source);
  try {
    const slot = await feedRequests.acquire(sourceHost(url), new AbortController().signal);
    const pending = fetchFeed(`${url}/feed`);
    await sleep(300);
    assert.equal(feedRequests.stats.waiting >= 1, true, "the download is waiting for the host slot");
    slot();
    const result = await pending;
    assert.match(result.body, /<title>Feed<\/title>/, "the 150 ms request deadline only counts once the download has its slot");
  } finally { await close(source); }
});

test("shared HTTP limits are initialized after host startup configuration", async () => {
  const previous = process.env.POLL_CONCURRENCY;
  const gate = new RequestGate();
  process.env.POLL_CONCURRENCY = "1";
  const signal = new AbortController().signal;
  try {
    const release = await gate.acquire("first",signal);
    const waiting = gate.acquire("second",signal);
    assert.deepEqual(gate.stats,{running:1,waiting:1});
    release(); (await waiting)();
  } finally { process.env.POLL_CONCURRENCY = previous; gate.stop(); }
});

test("HTTP deadline covers stalled headers, streaming bodies and redirect chains; slots are released", async () => {
  const source = createServer((req, res) => {
    if (req.url === "/headers") return;
    if (req.url === "/body") { res.writeHead(200); res.write("<rss>"); return; }
    const count = Number(req.url?.slice(1));
    setTimeout(() => res.writeHead(302, { location: `/${count + 1}` }).end(), 35);
  });
  const url = await listen(source);
  try {
    for (const path of ["headers", "body", "0"]) {
      const started = Date.now();
      await assert.rejects(fetchFeed(`${url}/${path}`));
      assert.ok(Date.now() - started < 700, "one deadline for the whole redirect chain");
      assert.equal(feedRequests.stats.running, 0);
    }
  } finally { await close(source); }
});

test("redirect destinations, icons and feed requests share one host limit and persistent cooldown", async () => {
  let running = 0; let maximum = 0; let hits = 0;
  const destination = createServer((req, res) => {
    hits++; running++; maximum = Math.max(maximum, running);
    setTimeout(() => {
      running--;
      if (req.url === "/busy") res.writeHead(429, { "retry-after": "3600" }).end();
      else res.end("<rss><channel><title>Feed</title></channel></rss>");
    }, 15);
  });
  const dest = await listen(destination);
  const redirect = createServer((_req, res) => res.writeHead(302, { location: `${dest}/feed` }).end());
  const redir = await listen(redirect);
  try {
    await Promise.all([fetchFeed(`${redir}/redirect`), fetchImage(`${dest}/image`, 1024), fetchFeed(`${dest}/feed`)]);
    assert.equal(maximum, 1, "ports cannot bypass the hostname budget");
    // Discovery before the first queued poll also persists the shared publisher cooldown.
    await assert.rejects(fetchFeed(`${dest}/busy`), FeedHttpError);
    assert.ok(db.prepare("SELECT retry_at FROM feed_poll_hosts").get()!.retry_at as number > Date.now());
    db.exec("DELETE FROM feed_poll_hosts");
    const f = repo.createFeed(`${dest}/busy`, 15);
    const user = Number(db.prepare("INSERT INTO users(email,password_hash,display_name) VALUES ('http@example.test','x','HTTP')").run().lastInsertRowid);
    repo.subscribe(user, f.id);
    const result = await poller.pollFeed(f);
    assert.equal(result.error, "feed_http_429");
    assert.ok(result.retryAt! >= Date.now() + 3_599_000);
    const before = hits;
    await assert.rejects(fetchFeed(`${dest}/feed`), /poll_deferred/);
    assert.equal(hits, before, "host cooldown blocks discovery/icon requests too");
    assert.ok(db.prepare("SELECT retry_at FROM feed_poll_hosts").get()!.retry_at as number > Date.now());
    db.exec("DELETE FROM feed_poll_hosts; DELETE FROM feed_poll_jobs");
  } finally { await close(destination); await close(redirect); }
});

test("new subscriptions join a known shared feed poll; OPML admits durable work without waiting tasks", async () => {
  let hits = 0;
  const source = createServer((req, res) => {
    if (!req.url?.startsWith("/feed/")) return res.writeHead(404).end();
    hits++;
    setTimeout(() => res.end('<rss version="2.0"><channel><title>Shared</title><item><guid>one</guid><title>One</title></item></channel></rss>'), 5);
  });
  const url = await listen(source);
  const owner = Number(db.prepare("INSERT INTO users(email,password_hash,display_name) VALUES ('shared-owner@example.test','x','Owner')").run().lastInsertRowid);
  const other = Number(db.prepare("INSERT INTO users(email,password_hash,display_name) VALUES ('shared-other@example.test','x','Other')").run().lastInsertRowid);
  const f = repo.createFeed(`${url}/feed/known`,15); repo.subscribe(owner, f.id);
  db.prepare("UPDATE feeds SET icon_checked_at = ? WHERE id = ?").run(new Date().toISOString(), f.id);
  const { subscribeToFeed } = await import("../src/feeds/service.js");
  const { importOpmlFeeds } = await import("../src/feeds/opml.js");
  try {
    const first = poller.pollFeed(f);
    const subscribed = await subscribeToFeed(other, f.url);
    await first;
    assert.equal(subscribed.id, f.id);
    assert.equal(hits, 1, "known source avoids rediscovery beside its shared poll");
    const outlines = Array.from({length:30}, (_,i) => `<outline text="Feed ${i}" xmlUrl="${url}/feed/import-${i}"/>`).join("");
    const result = await importOpmlFeeds(owner, `<opml version="2.0"><body>${outlines}</body></opml>`);
    assert.equal(result.imported,30);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM feed_poll_jobs").get()!.n,30);
    assert.equal(poller.pollingMetrics().waiters,0, "OPML creates no API waiter per feed");
    const end = Date.now() + 3000;
    while (poller.pollingMetrics().pending || poller.pollingMetrics().running) {
      assert.ok(Date.now() < end); await sleep(10);
    }
    assert.equal(hits,31);
  } finally { await close(source); }
});

test("subscribeToFeed returns within its response budget while a slow initial poll finishes in background", async () => {
  const { subscribeToFeed } = await import("../src/feeds/service.js");
  const prevWait = process.env.POLL_SUBSCRIBE_WAIT_MS;
  process.env.POLL_SUBSCRIBE_WAIT_MS = "50";
  let hits = 0;
  let pollFinished = false;
  const body = "<rss version=\"2.0\"><channel><title>Slow Feed</title><item><guid>s1</guid><title>Delayed Item</title></item></channel></rss>";
  const slowSource = createServer((_req, res) => {
    hits++;
    res.setHeader("content-type", "application/rss+xml");
    if (hits === 1) { res.end(body); return; } // fast discovery
    setTimeout(() => { pollFinished = true; res.end(body); }, 110);
  });
  const baseUrl = await listen(slowSource);
  try {
    const userId = Number(db.prepare("INSERT INTO users(email,password_hash,display_name) VALUES ('slow@example.test','x','Slow')").run().lastInsertRowid);
    const sub = await subscribeToFeed(userId, `${baseUrl}/slow.xml`);
    assert.ok(sub.id > 0);
    assert.equal(pollFinished, false, "subscribe returned before the slow initial poll completed");
    for (let i = 0; i < 40 && !pollFinished; i++) await sleep(15);
    await sleep(60);
    const items = db.prepare("SELECT title FROM items WHERE feed_id = ?").all(sub.id) as Array<{ title: string }>;
    assert.equal(items.length, 1);
    assert.equal(items[0].title, "Delayed Item");
  } finally {
    if (prevWait === undefined) delete process.env.POLL_SUBSCRIBE_WAIT_MS; else process.env.POLL_SUBSCRIBE_WAIT_MS = prevWait;
    await close(slowSource);
  }
});

test("a poll returns once the feed is stored; the icon check runs afterwards", async () => {
  let origin = ""; let siteDone = 0;
  const source = createServer((req, res) => {
    if (req.url === "/feed") {
      res.end(`<rss version="2.0"><channel><title>Icons later</title><link>${origin}/site</link><item><guid>one</guid><title>One</title></item></channel></rss>`);
      return;
    }
    setTimeout(() => { siteDone = Date.now(); res.writeHead(200, { "content-type": "text/html" }).end("<html><head></head></html>"); }, 100);
  });
  origin = await listen(source);
  const user = Number(db.prepare("INSERT INTO users(email,password_hash,display_name) VALUES ('icons-later@example.test','x','Icons')").run().lastInsertRowid);
  const f = repo.createFeed(`${origin}/feed`, 15); repo.subscribe(user, f.id);
  try {
    const result = await poller.pollFeed(f);
    const answered = Date.now();
    assert.equal(result.error, null);
    assert.equal(result.newItems, 1);
    assert.equal(siteDone, 0, "the publisher's page has not been answered when the poll returns");
    const end = Date.now() + 2000;
    while (!siteDone) { assert.ok(Date.now() < end, "the icon check still runs"); await sleep(10); }
    assert.ok(siteDone > answered);
    assert.ok(db.prepare("SELECT icon_checked_at FROM feeds WHERE id = ?").get(f.id)!.icon_checked_at, "the check is recorded");
    await poller.settleIconChecks();
  } finally { await close(source); }
});

test("icon capacity pressure does not create a day-long negative cache entry", async () => {
  const previous = process.env.POLL_MAX_WAITERS;
  process.env.POLL_MAX_WAITERS = "2";
  let hits = 0;
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6l8AAAAASUVORK5CYII=", "base64");
  const source = createServer((_req, res) => {
    hits++;
    setTimeout(() => res.writeHead(200,{ "content-type":"image/png" }).end(png),20);
  });
  const url = await listen(source);
  const { loadFeedIcon } = await import("../src/feeds/feedIcon.js");
  const feeds = [0,1,2].map(index => repo.createFeed(`${url}/${index}`,15));
  try {
    const first = loadFeedIcon(feeds[0].id);
    const second = loadFeedIcon(feeds[1].id);
    assert.equal(await loadFeedIcon(feeds[2].id),null);
    assert.ok((await first)?.buffer); assert.ok((await second)?.buffer);
    assert.ok((await loadFeedIcon(feeds[2].id))?.buffer,"overflow can immediately retry once there is room");
    assert.equal(hits,3);
  } finally {
    if (previous === undefined) delete process.env.POLL_MAX_WAITERS; else process.env.POLL_MAX_WAITERS = previous;
    await close(source);
  }
});

test("fetchFeed sends DEFAULT_POLL_USER_AGENT and honors POLL_USER_AGENT overrides", async () => {
  const seenAgents: Array<string | undefined> = [];
  const source = createServer((req, res) => {
    seenAgents.push(req.headers["user-agent"]);
    res.writeHead(200, { "content-type": "application/rss+xml" });
    res.end('<rss version="2.0"><channel><title>T</title></channel></rss>');
  });
  const previous = process.env.POLL_USER_AGENT;
  try {
    const url = `${await listen(source)}/feed.xml`;
    delete process.env.POLL_USER_AGENT;
    await fetchFeed(url);
    process.env.POLL_USER_AGENT = "CustomReader/2.0 (+https://example.test)";
    await fetchFeed(url);
    assert.deepEqual(seenAgents, [DEFAULT_POLL_USER_AGENT, "CustomReader/2.0 (+https://example.test)"]);
  } finally {
    if (previous === undefined) delete process.env.POLL_USER_AGENT;
    else process.env.POLL_USER_AGENT = previous;
    await close(source);
  }
});

test("fetchFeed retries HTTP 403 once with PLAIN_POLL_USER_AGENT unless POLL_USER_AGENT is overridden", async () => {
  const seenAgents: Array<string | undefined> = [];
  let rejectAll = false;
  const source = createServer((req, res) => {
    const ua = req.headers["user-agent"];
    seenAgents.push(ua);
    if (rejectAll || (ua && ua.startsWith("Mozilla/5.0"))) {
      res.writeHead(403, { "content-type": "text/plain" }).end("Blocked");
      return;
    }
    res.writeHead(200, { "content-type": "application/rss+xml" });
    res.end('<rss version="2.0"><channel><title>Guardian</title></channel></rss>');
  });
  const previous = process.env.POLL_USER_AGENT;
  try {
    const url = `${await listen(source)}/rss`;

    // 1. Default UA gets 403, retries with PLAIN_POLL_USER_AGENT and succeeds.
    delete process.env.POLL_USER_AGENT;
    const fetched = await fetchFeed(url);
    assert.match(fetched.body, /<title>Guardian<\/title>/);
    assert.deepEqual(seenAgents, [DEFAULT_POLL_USER_AGENT, PLAIN_POLL_USER_AGENT]);

    // 2. Explicit POLL_USER_AGENT override does not fall back.
    seenAgents.length = 0;
    process.env.POLL_USER_AGENT = "Mozilla/5.0 Custom/1.0";
    await assert.rejects(
      () => fetchFeed(url),
      (err: unknown) => err instanceof FeedHttpError && err.status === 403,
    );
    assert.deepEqual(seenAgents, ["Mozilla/5.0 Custom/1.0"]);

    // 3. Hard 403 across all UAs tries at most twice and throws FeedHttpError(403).
    seenAgents.length = 0;
    delete process.env.POLL_USER_AGENT;
    rejectAll = true;
    await assert.rejects(
      () => fetchFeed(url),
      (err: unknown) => err instanceof FeedHttpError && err.status === 403,
    );
    assert.deepEqual(seenAgents, [DEFAULT_POLL_USER_AGENT, PLAIN_POLL_USER_AGENT]);

    // 4. Compatible Mozilla/5.0 POLL_USER_AGENT overrides still derive a plain fallback UA on HTTP 403.
    rejectAll = false;
    seenAgents.length = 0;
    process.env.POLL_USER_AGENT = "Mozilla/5.0 (compatible; FeedKeeper/1.0; +https://example.test/bot)";
    const fetchedOverride = await fetchFeed(url);
    assert.match(fetchedOverride.body, /<title>Guardian<\/title>/);
    assert.deepEqual(seenAgents, [
      "Mozilla/5.0 (compatible; FeedKeeper/1.0; +https://example.test/bot)",
      "FeedKeeper/1.0 (+https://example.test/bot)",
    ]);
  } finally {
    if (previous === undefined) delete process.env.POLL_USER_AGENT;
    else process.env.POLL_USER_AGENT = previous;
    await close(source);
  }
});

test("HTTP 429 without Retry-After applies POLL_RATE_LIMIT_COOLDOWN_MS (default 60s) and validates overrides", async () => {
  const source = createServer((_req, res) => {
    res.writeHead(429, { "content-type": "text/plain" }).end("Too many requests");
  });
  const previous = process.env.POLL_RATE_LIMIT_COOLDOWN_MS;
  try {
    const url = `${await listen(source)}/limited`;
    delete process.env.POLL_RATE_LIMIT_COOLDOWN_MS;
    const before = Date.now();
    await assert.rejects(
      () => fetchFeed(url),
      (err: unknown) => err instanceof FeedHttpError && err.status === 429 && (err.retryAt ?? 0) >= before + 60_000,
    );
    const persisted = db.prepare("SELECT retry_at FROM feed_poll_hosts").get() as { retry_at: number } | undefined;
    assert.ok(persisted && persisted.retry_at >= before + 60_000);
    db.exec("DELETE FROM feed_poll_hosts");

    process.env.POLL_RATE_LIMIT_COOLDOWN_MS = "120000";
    assert.equal(readPollSettings().rateLimitCooldownMs, 120_000);
    for (const invalid of ["5", "NaN"]) {
      process.env.POLL_RATE_LIMIT_COOLDOWN_MS = invalid;
      assert.throws(readPollSettings, /POLL_RATE_LIMIT_COOLDOWN_MS/);
    }
  } finally {
    db.exec("DELETE FROM feed_poll_hosts");
    if (previous === undefined) delete process.env.POLL_RATE_LIMIT_COOLDOWN_MS;
    else process.env.POLL_RATE_LIMIT_COOLDOWN_MS = previous;
    await close(source);
  }
});

test("first poll heals neverSucceeded HTML page via alternate link and suggests on collision", async () => {
  const source = createServer((req, res) => {
    if (req.url === "/page" || req.url === "/page-collision") {
      return res.writeHead(200, { "content-type": "text/html" }).end('<!doctype html><html><head><link rel="alternate" type="application/rss+xml" href="/real.xml" title="Real Feed"></head><body>Hello</body></html>');
    }
    if (req.url === "/real.xml") {
      return res.writeHead(200, { "content-type": "application/rss+xml" }).end('<rss version="2.0"><channel><title>Real Feed</title><item><guid>r1</guid><title>Healed Story</title></item></channel></rss>');
    }
    return res.writeHead(404).end();
  });
  const baseUrl = await listen(source);
  try {
    const owner = Number(db.prepare("INSERT INTO users(email,password_hash,display_name) VALUES('heal@example.test','x','H')").run().lastInsertRowid);
    const healedFeed = repo.createFeed(`${baseUrl}/page`, 15);
    repo.subscribe(owner, healedFeed.id, null, null);
    const res1 = await poller.pollFeed(healedFeed);
    assert.equal(res1.error, null);
    assert.equal(res1.newItems, 1);
    const updated = repo.findFeedById(healedFeed.id)!;
    assert.equal(updated.url, `${baseUrl}/real.xml`);
    assert.equal(db.prepare("SELECT title FROM items WHERE feed_id = ?").get(healedFeed.id)!.title, "Healed Story");

    const collisionFeed = repo.createFeed(`${baseUrl}/page-collision`, 15);
    repo.subscribe(owner, collisionFeed.id, null, null);
    const res2 = await poller.pollFeed(collisionFeed);
    assert.equal(res2.error, "feed_invalid_or_unavailable");
    const untouched = repo.findFeedById(collisionFeed.id)!;
    assert.equal(untouched.url, `${baseUrl}/page-collision`);
    assert.equal(untouched.suggested_url, `${baseUrl}/real.xml`);
  } finally {
    await close(source);
  }
});

test("first poll heals imported PeerTube account page to scoped feed instead of instance feed", async () => {
  const source = createServer((req, res) => {
    if (req.url === "/a/alice") {
      return res.writeHead(200, { "content-type": "text/html" }).end(
        '<!doctype html><html><head><meta property="og:platform" content="PeerTube"><link rel="alternate" type="application/rss+xml" href="/feeds/videos.xml"></head><body>Alice</body></html>',
      );
    }
    if (req.url === "/feeds/videos.xml?accountName=alice") {
      return res.writeHead(200, { "content-type": "application/rss+xml" }).end(
        '<rss version="2.0"><channel><title>Alice Videos</title><item><guid>a1</guid><title>Alice Clip</title></item></channel></rss>',
      );
    }
    if (req.url === "/feeds/videos.xml") {
      return res.writeHead(200, { "content-type": "application/rss+xml" }).end(
        '<rss version="2.0"><channel><title>Whole Instance</title><item><guid>i1</guid><title>Random Clip</title></item></channel></rss>',
      );
    }
    return res.writeHead(404).end();
  });
  const baseUrl = await listen(source);
  try {
    const owner = Number(db.prepare("INSERT INTO users(email,password_hash,display_name) VALUES('peertube-heal@example.test','x','P')").run().lastInsertRowid);
    const feed = repo.createFeed(`${baseUrl}/a/alice`, 15);
    repo.subscribe(owner, feed.id, null, null);
    const result = await poller.pollFeed(feed);
    assert.equal(result.error, null);
    assert.equal(result.newItems, 1);
    const updated = repo.findFeedById(feed.id)!;
    assert.equal(updated.url, `${baseUrl}/feeds/videos.xml?accountName=alice`);
    assert.equal(db.prepare("SELECT title FROM items WHERE feed_id = ?").get(feed.id)!.title, "Alice Clip");
  } finally {
    await close(source);
  }
});

test("first poll heals self-hosted GitLab project page to releases feed instead of activity feed", async () => {
  const source = createServer((req, res) => {
    if (req.url === "/org/app") {
      return res.writeHead(200, { "content-type": "text/html" }).end(
        '<!doctype html><html><head><meta property="og:site_name" content="GitLab"><link rel="alternate" type="application/atom+xml" href="/org/app.atom"></head><body>App</body></html>',
      );
    }
    if (req.url === "/org/app/-/releases.atom") {
      return res.writeHead(200, { "content-type": "application/atom+xml" }).end(
        '<rss version="2.0"><channel><title>App Releases</title><item><guid>rel1</guid><title>v1.0.0</title></item></channel></rss>',
      );
    }
    if (req.url === "/org/app.atom") {
      return res.writeHead(200, { "content-type": "application/atom+xml" }).end(
        '<rss version="2.0"><channel><title>App Activity</title><item><guid>act1</guid><title>Commit noise</title></item></channel></rss>',
      );
    }
    return res.writeHead(404).end();
  });
  const baseUrl = await listen(source);
  try {
    const owner = Number(db.prepare("INSERT INTO users(email,password_hash,display_name) VALUES('gitlab-heal@example.test','x','G')").run().lastInsertRowid);
    const feed = repo.createFeed(`${baseUrl}/org/app`, 15);
    repo.subscribe(owner, feed.id, null, null);
    const result = await poller.pollFeed(feed);
    assert.equal(result.error, null);
    assert.equal(result.newItems, 1);
    const updated = repo.findFeedById(feed.id)!;
    assert.equal(updated.url, `${baseUrl}/org/app/-/releases.atom`);
    assert.equal(db.prepare("SELECT title FROM items WHERE feed_id = ?").get(feed.id)!.title, "v1.0.0");
  } finally {
    await close(source);
  }
});

test("stored unsupported platform URLs fail immediately without network or retry job", async () => {
  const owner = Number(db.prepare("INSERT INTO users(email,password_hash,display_name) VALUES('feedly-skip@example.test','x','F')").run().lastInsertRowid);
  const feed = repo.createFeed("https://feedly.com/web/fc442ee6-e156-4777-afd4-a0d2a7e98bc5", 15);
  repo.subscribe(owner, feed.id, null, null);
  const result = await poller.pollFeed(feed);
  assert.equal(result.error, "feedly_feeds_unsupported");
  assert.equal(result.deferred, undefined);
  assert.equal(db.prepare("SELECT 1 FROM feed_poll_jobs WHERE feed_id = ?").get(feed.id), undefined);
  assert.equal(repo.findFeedById(feed.id)!.last_error, "feedly_feeds_unsupported");
});

test("orderItemsForInsertion inserts oldest items first so newest entries lead sortByAdded", async () => {
  const ordered = poller.orderItemsForInsertion([
    { guid: "newest", title: "Episode 280", publishedAt: "2026-12-11T20:34:37.000Z" },
    { guid: "middle", title: "Episode 115", publishedAt: "2022-12-31T01:57:00.000Z" },
    { guid: "oldest", title: "Episode 68", publishedAt: "2021-12-31T20:08:54.000Z" },
  ]);
  assert.deepEqual(ordered.map((item) => item.guid), ["oldest", "middle", "newest"]);

  const owner = Number(db.prepare("INSERT INTO users(email,password_hash,display_name) VALUES('order-test@example.test','x','O')").run().lastInsertRowid);
  const feed = repo.createFeed("https://order.example.test/feed.xml", 15);
  repo.subscribe(owner, feed.id, null, null);
  await repo.upsertItemsBatched(feed.id, ordered);
  const listed = repo.listItemsForUser(owner, { feedId: feed.id, limit: 10, sortByAdded: true });
  assert.deepEqual(listed.map((item) => item.guid), ["newest", "middle", "oldest"]);
});

test("fetchFeed enforces 10 MB limit for HTML pages while accepting feeds over 10 MB", async () => {
  const { ResponseTooLargeError } = await import("../src/feeds/fetcher.js");
  const prefix = '<?xml version="1.0"?><rss version="2.0"><channel><title>Big</title><description>';
  const suffix = "</description></channel></rss>";
  const largeFeed = `${prefix}${"a".repeat(10 * 1024 * 1024 + 1024)}${suffix}`;
  const source = createServer((req, res) => {
    if (req.url === "/big.html") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-length": String(10 * 1024 * 1024 + 1024) });
      res.end();
      return;
    }
    res.writeHead(200, { "content-type": "application/rss+xml; charset=utf-8", "content-length": String(Buffer.byteLength(largeFeed)) });
    res.end(largeFeed);
  });
  try {
    const base = await listen(source);
    await assert.rejects(() => fetchFeed(`${base}/big.html`), (err: unknown) => err instanceof ResponseTooLargeError);
    const fetched = await fetchFeed(`${base}/big.xml`);
    assert.equal(fetched.body.length, largeFeed.length);
  } finally {
    await close(source);
  }
});

test("previously healthy feed suggests replacement URL after repeated HTTP 404 errors", async () => {
  let base = "";
  const source = createServer((req, res) => {
    if (req.url === "/old.xml") {
      res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
      return;
    }
    if (req.url === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(`<!doctype html><html><head><link rel="alternate" type="application/rss+xml" title="New" href="${base}/new.xml"></head><body></body></html>`);
      return;
    }
    res.writeHead(200, { "content-type": "application/rss+xml; charset=utf-8" });
    res.end('<rss version="2.0"><channel><title>New Feed</title></channel></rss>');
  });
  try {
    base = await listen(source);
    const user = Number(db.prepare("INSERT INTO users(email,password_hash,display_name) VALUES ('moved404@example.test','x','Moved')").run().lastInsertRowid);
    const f = repo.createFeed(`${base}/old.xml`, 15);
    repo.subscribe(user, f.id);
    db.prepare("UPDATE feeds SET site_url = ?, last_success_at = ?, consecutive_errors = 3 WHERE id = ?")
      .run(`${base}/`, new Date(Date.now() - 86_400_000).toISOString(), f.id);
    const result = await poller.pollFeed(repo.findFeedById(f.id)!);
    assert.equal(result.error, "feed_http_404");
    const updated = repo.findFeedById(f.id)!;
    assert.equal(updated.suggested_url, `${base}/new.xml`);
  } finally {
    await close(source);
  }
});

test("scheduler plus manual triggers insert and notify once; conditional 304 preserves content and validators", async () => {
  let hits = 0; let notices = 0;
  const source = createServer((req, res) => {
    hits++;
    if (req.headers["if-none-match"] === '"version-one"') {
      assert.equal(req.headers["if-modified-since"], "Thu, 08 Oct 2026 12:00:00 GMT");
      res.writeHead(304).end(); return;
    }
    setTimeout(() => res.writeHead(200, { etag: '"version-one"', "last-modified": "Thu, 08 Oct 2026 12:00:00 GMT" }).end('<rss version="2.0"><channel><title>Example</title><item><guid>one</guid><title>One</title></item></channel></rss>'), 25);
  });
  const url = await listen(source);
  const user = Number(db.prepare("INSERT INTO users(email,password_hash,display_name) VALUES ('once@example.test','x','Once')").run().lastInsertRowid);
  const f = repo.createFeed(`${url}/feed`, 15); repo.subscribe(user, f.id);
  db.prepare("UPDATE feeds SET icon_checked_at = ?, last_success_at = ? WHERE id = ?").run(new Date().toISOString(), new Date().toISOString(), f.id);
  db.prepare("UPDATE subscriptions SET notify = 1 WHERE feed_id = ?").run(f.id);
  saveDevice(user, { endpoint: "https://push.example.test/once", keys: { p256dh: "x", auth: "x" } });
  setPushSender(async () => { notices++; await sleep(5); });
  try {
    await poller.pollDueFeeds();
    const results = await Promise.all(Array.from({ length: 25 }, () => poller.pollFeed(f)));
    assert.equal(hits, 1);
    assert.ok(results.every(result => result.newItems === 1));
    const pushDeadline = Date.now() + 2000;
    while (poller.pollingMetrics().push.pending) {
      assert.ok(Date.now() < pushDeadline, "committed outbox must drain independently of poll result");
      await sleep(5);
    }
    assert.equal(notices, 1);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM items WHERE feed_id = ?").get(f.id)!.n, 1);
    const result = await poller.pollFeed(f); // stale Feed object intentionally; queue must reload ETag.
    assert.deepEqual(result, { newItems: 0, error: null });
    assert.equal(hits, 2); assert.equal(notices, 1);
    const current = repo.findFeedById(f.id)!;
    assert.equal(current.etag, '"version-one"');
    assert.equal(current.last_modified, "Thu, 08 Oct 2026 12:00:00 GMT");
    assert.equal(current.consecutive_errors, 0);
    assert.equal(db.prepare("SELECT title FROM items WHERE feed_id = ?").get(f.id)!.title, "One");
  } finally { await close(source); await poller.stopPollingScheduler(); }
});

test("invalid configuration fails rather than silently removing limits", () => {
  const previous = process.env.POLL_CONCURRENCY;
  for (const invalid of ["0", "-1", "NaN", "Infinity", "4.5", "1000"]) {
    process.env.POLL_CONCURRENCY = invalid;
    assert.throws(readPollSettings, /POLL_CONCURRENCY/);
  }
  process.env.POLL_CONCURRENCY = previous;
  assert.equal(new FeedHttpError(503, 1, "example.test").status, 503);
});

test("an item without a link element uses its guid when that is a web address", async () => {
  const { itemLink } = await import("../src/feeds/poller.js");
  assert.equal(itemLink({ guid: "https://uncrate.com/a-story/" }), "https://uncrate.com/a-story/");
  assert.equal(itemLink({ link: "https://example.test/l", guid: "https://example.test/g" }), "https://example.test/l");
  assert.equal(itemLink({ guid: "urn:uuid:1234" }), undefined);
  assert.equal(itemLink({}), undefined);
});

test("POLL_USER_AGENT defaults to a browser-shaped FeedKeeper agent and validates overrides", () => {
  const previous = process.env.POLL_USER_AGENT;
  try {
    delete process.env.POLL_USER_AGENT;
    assert.match(DEFAULT_POLL_USER_AGENT, /^Mozilla\/5\.0 \(compatible; FeedKeeper\/.+; \+https:\/\/github\.com\/visualfusion\/feedkeeper\)$/);
    assert.equal(readPollSettings().userAgent, DEFAULT_POLL_USER_AGENT);

    for (const empty of ["", "   "]) {
      process.env.POLL_USER_AGENT = empty;
      assert.equal(readPollSettings().userAgent, DEFAULT_POLL_USER_AGENT);
    }

    process.env.POLL_USER_AGENT = "  CustomReader/2.0  ";
    assert.equal(readPollSettings().userAgent, "CustomReader/2.0");

    for (const invalid of ["Bad\r\nHeader: 1", "Bad\nAgent", "Ümlaut", "a".repeat(513)]) {
      process.env.POLL_USER_AGENT = invalid;
      assert.throws(readPollSettings, /POLL_USER_AGENT/);
    }
  } finally {
    if (previous === undefined) delete process.env.POLL_USER_AGENT;
    else process.env.POLL_USER_AGENT = previous;
  }
});

test("errorBackoffMs caps recovered feeds at 24h and neverSucceeded feeds at 7 days", async () => {
  const { errorBackoffMs } = await import("../src/feeds/pollQueue.js");
  assert.equal(errorBackoffMs(15, 20, false), 24 * 60 * 60_000);
  assert.equal(errorBackoffMs(15, 20, true), 7 * 24 * 60 * 60_000);
  assert.equal(errorBackoffMs(15, 3, true), 15 * 60_000);
});

test("isInoreaderStreamNotFound detects deleted Inoreader streams without matching real feeds", async () => {
  const { isInoreaderStreamNotFound } = await import("../src/feeds/poller.js");
  assert.equal(isInoreaderStreamNotFound("https://www.inoreader.com/stream/user/1006076583/tag/SBJIno", "Stream not found!"), true);
  assert.equal(isInoreaderStreamNotFound("https://inoreader.com/stream/user/123/tag/Test", "stream not found"), true);
  assert.equal(isInoreaderStreamNotFound("https://www.inoreader.com/stream/user/123/tag/Test", "<rss version=\"2.0\"></rss>"), false);
  assert.equal(isInoreaderStreamNotFound("https://example.test/stream/user/123", "Stream not found!"), false);
});

test("isTransientDiscoveryError and applyDeferredReplacement preserve YouTube channel URLs on transient failures", async () => {
  const { isTransientDiscoveryError, applyDeferredReplacement } = await import("../src/feeds/poller.js");
  const { FeedHttpError } = await import("../src/feeds/fetcher.js");
  const { createFeed, findFeedById } = await import("../src/feeds/repository.js");

  assert.equal(isTransientDiscoveryError(new FeedHttpError(503, undefined, "www.youtube.com")), true);
  assert.equal(isTransientDiscoveryError(new FeedHttpError(429, undefined, "www.youtube.com")), true);
  assert.equal(isTransientDiscoveryError(new FeedHttpError(404, undefined, "www.youtube.com")), false);
  assert.equal(isTransientDiscoveryError(new FeedHttpError(403, undefined, "www.youtube.com")), false);

  const handleFeed = createFeed("https://youtube.com/@somosgelatina", 15);
  const canonical = "https://www.youtube.com/feeds/videos.xml?channel_id=UCWSfXECGo1qK_H7SXRaUSMg";
  assert.equal(applyDeferredReplacement(handleFeed.id, canonical), "replaced");
  assert.equal(findFeedById(handleFeed.id)!.url, canonical);

  const otherHandle = createFeed("https://youtube.com/@somosgelatina-alt", 15);
  assert.equal(applyDeferredReplacement(otherHandle.id, canonical), "suggested");
  assert.equal(findFeedById(otherHandle.id)!.suggested_url, canonical);
});
