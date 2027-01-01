import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";

const rss = (title: string) => `<?xml version="1.0"?><rss version="2.0"><channel><title>${title}</title><item><guid>1</guid><title>Item</title></item></channel></rss>`;

test("discovery ignores self-referencing feed links and finds feeds on overview pages", async () => {
  const server = createServer((req, res) => {
    const host = `http://${req.headers.host}`;
    const html = (body: string) => res.writeHead(200, { "content-type": "text/html" }).end(`<html><head>${body}</head><body></body></html>`);
    switch (req.url) {
      // Homepage announcing itself as RSS, like deutschlandfunk.de.
      case "/": return html(`<link rel="alternate" type="application/rss+xml" href="${host}/">`);
      // /rss redirects to an overview page whose feed URLs only appear in embedded JSON.
      case "/rss": return res.writeHead(301, { location: "/rss-overview.html" }).end();
      case "/rss-overview.html": return html(`<div data-json="{&quot;pathRss&quot;:&quot;${host}/news.rss&quot;}"></div><div data-json="{&quot;pathRss&quot;:&quot;${host}/broken.rss&quot;}"></div>`);
      case "/news.rss": return res.writeHead(200, { "content-type": "application/rss+xml" }).end(rss("News"));
      case "/broken.rss": return html("not a feed");
      case "/json-site": return html(`<link rel="alternate" type="application/feed+json" href="${host}/sub/feed.json">`);
      case "/sub/feed.json": return res.writeHead(200, { "content-type": "application/feed+json" }).end(JSON.stringify({
        version: "https://jsonfeed.org/version/1.1",
        title: "JSON News",
        items: [{ id: "j1", title: "Hello JSON", url: `${host}/post-1` }],
      }));
      case "/@alice": return html("<div>Mastodon SPA shell</div>");
      case "/@alice.rss": return res.writeHead(200, { "content-type": "application/rss+xml" }).end(rss("Alice"));
      case "/a/alice": case "/c/demo":
        return html('<meta property="og:platform" content="PeerTube"><link rel="alternate" type="application/rss+xml" href="/feeds/videos.xml">');
      case "/feeds/videos.xml": return res.end(rss("Whole instance"));
      case "/feeds/videos.xml?accountName=alice": return res.end(rss("Alice videos"));
      case "/feeds/videos.xml?videoChannelName=demo": return html("not a feed");
      case "/u/ruud": return html('<meta name="Description" content="Lemmy">');
      case "/feeds/u/ruud.xml": return res.writeHead(200, { "content-type": "application/rss+xml" }).end(rss("Ruud Lemmy"));
      case "/group/app": return html('<meta property="og:site_name" content="GitLab"><link rel="alternate" type="application/atom+xml" href="/group/app.atom">');
      case "/group/app/-/releases.atom": return res.writeHead(200, { "content-type": "application/atom+xml" }).end(rss("App Releases"));
      case "/group/app.atom": return res.writeHead(200, { "content-type": "application/atom+xml" }).end(rss("App Activity"));
      case "/team/tool": return res.writeHead(200, { "content-type": "text/html" }).end('<html data-theme="forgejo-auto"><head><link rel="alternate" type="application/rss+xml" href="/team/tool.rss"></head></html>');
      case "/team/tool/releases.rss": return res.writeHead(200, { "content-type": "application/rss+xml" }).end(rss("Tool Releases"));
      case "/team/tool.rss": return res.writeHead(200, { "content-type": "application/rss+xml" }).end(rss("Tool Activity"));
      case "/team/norelease": return res.writeHead(200, { "content-type": "text/html" }).end('<html data-theme="forgejo-auto"><head><link rel="alternate" type="application/rss+xml" href="/team/norelease.rss"></head></html>');
      case "/team/norelease/releases.rss": return html("not a feed");
      case "/team/norelease.rss": return res.writeHead(200, { "content-type": "application/rss+xml" }).end(rss("NoRelease Activity"));
      default: return res.writeHead(404).end();
    }
  });
  // A second site without any feed, to check that nothing is subscribed there.
  const plainSite = createServer((req, res) => {
    if (req.url === "/api.json") {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true, items: [] }));
      return;
    }
    res.writeHead(200, { "content-type": "text/html" }).end("<html><body><p>No feeds here</p></body></html>");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  await new Promise<void>((resolve) => plainSite.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const plainBase = `http://127.0.0.1:${(plainSite.address() as AddressInfo).port}`;

  process.env.DATABASE_PATH = ":memory:";
  process.env.SESSION_SECRET = "test-session-secret-at-least-32-characters";
  process.env.ALLOW_PRIVATE_FEEDS = "true";
  const { db, runMigrations } = await import("../src/db/index.js");
  const { discoverFeeds } = await import("../src/feeds/discovery.js");
  const { subscribeToFeed } = await import("../src/feeds/service.js");
  runMigrations();

  try {
    assert.deepEqual(await discoverFeeds(`${base}/`), [{ url: `${base}/news.rss`, title: "News", type: "application/rss+xml" }]);
    assert.deepEqual(await discoverFeeds(`${base}/json-site`), [{ url: `${base}/sub/feed.json`, title: "JSON News", type: "application/feed+json" }]);
    assert.deepEqual(await discoverFeeds(`${base}/sub/feed.json`), [{ url: `${base}/sub/feed.json`, title: "JSON News", type: "application/feed+json" }]);
    assert.deepEqual(await discoverFeeds(`${base}/@alice`), [{ url: `${base}/@alice.rss`, title: "Alice", type: "application/rss+xml" }]);
    // PeerTube account pages advertise the entire instance. Prefer a valid scoped feed, falling back if it is not a feed.
    assert.deepEqual(await discoverFeeds(`${base}/a/alice`), [{ url: `${base}/feeds/videos.xml?accountName=alice`, title: "Alice videos", type: "application/rss+xml" }]);
    assert.deepEqual(await discoverFeeds(`${base}/c/demo`), [{ url: `${base}/feeds/videos.xml`, title: "Whole instance", type: "application/rss+xml" }]);
    // Lemmy user pages have no alternate link; self-hosted GitLab and Forgejo prefer release feeds with activity fallback.
    assert.deepEqual(await discoverFeeds(`${base}/u/ruud`), [{ url: `${base}/feeds/u/ruud.xml`, title: "Ruud Lemmy", type: "application/rss+xml" }]);
    assert.deepEqual(await discoverFeeds(`${base}/group/app`), [{ url: `${base}/group/app/-/releases.atom`, title: "App Releases", type: "application/rss+xml" }]);
    assert.deepEqual(await discoverFeeds(`${base}/team/tool`), [{ url: `${base}/team/tool/releases.rss`, title: "Tool Releases", type: "application/rss+xml" }]);
    assert.deepEqual(await discoverFeeds(`${base}/team/norelease`), [{ url: `${base}/team/norelease.rss`, title: "NoRelease Activity", type: "application/rss+xml" }]);
    // Arbitrary JSON without a JSON Feed version must not be treated as a feed.
    assert.deepEqual(await discoverFeeds(`${plainBase}/api.json`), []);

    const userId = Number(db.prepare("INSERT INTO users (email, password_hash, display_name) VALUES ('d@example.test', 'hash', 'D')").run().lastInsertRowid);
    // A page that is not a feed and links to none must not leave a subscription behind.
    await assert.rejects(subscribeToFeed(userId, `${plainBase}/`), /no_feeds_found/);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM subscriptions").get()?.n, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM feeds").get()?.n, 0);

    const subscribed = await subscribeToFeed(userId, `${base}/`);
    assert.equal(subscribed.url, `${base}/news.rss`);

    // Aborted signal stops discovery immediately without making network requests.
    const aborted = new AbortController();
    aborted.abort();
    assert.deepEqual(await discoverFeeds(`${base}/`, { signal: aborted.signal }), []);

    // Pathological HTML inputs must not cause quadratic regex backtracking.
    const { extractFeedsFromHtml } = await import("../src/feeds/discovery.js");
    const t0 = Date.now();
    assert.deepEqual(extractFeedsFromHtml("https://".repeat(50_000) + "<a ".repeat(40_000), "https://example.test/"), []);
    assert.ok(Date.now() - t0 < 1000, "extractFeedsFromHtml stayed linear on pathological input");
  } finally {
    await (await import("../src/feeds/poller.js")).stopPollingScheduler();
    server.close();
    plainSite.close();
    db.close();
  }
});
