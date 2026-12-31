import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { Resvg } from "@resvg/resvg-js";

const PNG = new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="red"/></svg>').render().asPng();
const LARGE_PNG = new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="green"/></svg>').render().asPng();
const BLANK_PNG = new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"></svg>').render().asPng();
const WHITE_PNG = new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="#ffffff"/></svg>').render().asPng();
const ICO = Buffer.alloc(22 + PNG.length);
ICO.writeUInt16LE(1, 2);
ICO.writeUInt16LE(1, 4);
ICO[6] = 16;
ICO[7] = 16;
ICO.writeUInt16LE(1, 10);
ICO.writeUInt16LE(32, 12);
ICO.writeUInt32LE(PNG.length, 14);
ICO.writeUInt32LE(22, 18);
PNG.copy(ICO, 22);

test("feed icons are served through this server to people who may see the feed", async () => {
  let svgColor = "red";
  let head = '<link rel="icon" href="/declared.svg">';
  let feedLinkPath = "/";
  let feedExtraXml = "";
  let serveTouchIcon = false;
  let serveBlankFavicon = false;
  const server = createServer((req, res) => {
    const host = `http://${req.headers.host}`;
    switch (req.url) {
      case "/feed.xml":
        if (req.headers["if-none-match"]) return res.writeHead(304).end();
        return res.writeHead(200, { "content-type": "application/rss+xml" }).end(`<?xml version="1.0"?><rss version="2.0"><channel><title>Icons</title><link>${host}${feedLinkPath}</link>${feedExtraXml}<item><guid>a</guid><title>One</title></item></channel></rss>`);
      case "/": return res.writeHead(200, { "content-type": "text/html" }).end(`<html><head>${head}</head></html>`);
      case "/large.png": return res.writeHead(200, { "content-type": "image/png" }).end(LARGE_PNG);
      case "/apple-touch-icon.png":
        return serveTouchIcon
          ? res.writeHead(200, { "content-type": "image/png" }).end(LARGE_PNG)
          : res.writeHead(404).end();
      case "/app/site.webmanifest": return res.writeHead(200, { "content-type": "application/manifest+json" }).end(JSON.stringify({ icons: [
        { src: "/missing.svg", type: "image/svg+xml", sizes: "any" },
        { src: "../large.png", sizes: "192x192 512x512", purpose: "any maskable" },
        { src: "/monochrome.svg", sizes: "any", purpose: "monochrome" },
        { src: "javascript:alert(1)", sizes: "1024x1024" },
        { sizes: "1024x1024" },
      ] }));
      case "/declared.svg": return res.writeHead(200, { "content-type": "image/svg+xml" }).end(`<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="${svgColor}"/></svg>`);
      case "/favicon.ico":
        return serveBlankFavicon
          ? res.writeHead(200, { "content-type": "image/png" }).end(BLANK_PNG)
          : res.writeHead(200, { "content-type": "image/x-icon" }).end(ICO);
      case "/page.html": return res.writeHead(200, { "content-type": "text/html" }).end("<html>not an icon</html>");
      default: return res.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  process.env.DATABASE_PATH = ":memory:";
  process.env.SESSION_SECRET = "test-session-secret-at-least-32-characters";
  process.env.ALLOW_PRIVATE_FEEDS = "true";
  const { db, runMigrations } = await import("../src/db/index.js");
  const { subscribeToFeed } = await import("../src/feeds/service.js");
  const { canAccessFeed, getFeedIconHash, loadFeedIcon, refreshFeedIcon } = await import("../src/feeds/feedIcon.js");
  const { discoverIconUrls } = await import("../src/feeds/icon.js");
  const { findFeedById } = await import("../src/feeds/repository.js");
  const { pollFeed, settleIconChecks } = await import("../src/feeds/poller.js");
  runMigrations();

  const addUser = db.prepare("INSERT INTO users (email, password_hash, display_name) VALUES (?, 'hash', ?)");
  const ownerId = Number(addUser.run("icon-owner@example.test", "Owner").lastInsertRowid);
  const otherId = Number(addUser.run("icon-other@example.test", "Other").lastInsertRowid);

  try {
    const feed = await subscribeToFeed(ownerId, `${base}/feed.xml`);
    assert.equal(canAccessFeed(ownerId, feed.id), true);
    assert.equal(canAccessFeed(otherId, feed.id), false);

    // The icon the site declares wins; SVG is converted to PNG.
    db.prepare("UPDATE feeds SET icon_url = ? WHERE id = ?").run(`${base}/declared.svg`, feed.id);
    const vectorIcon = await loadFeedIcon(feed.id);
    assert.equal(vectorIcon?.mime, "image/png");
    assert.equal(vectorIcon?.buffer.readUInt32BE(16), 512);
    assert.equal(vectorIcon?.buffer.readUInt32BE(20), 512);

    // A feed 304 still rechecks the icon when its weekly check is due.
    const previousHash = getFeedIconHash(feed.id);
    svgColor = "blue";
    db.prepare("UPDATE feeds SET etag = 'old-etag', icon_checked_at = '2020-01-01T00:00:00Z' WHERE id = ?").run(feed.id);
    assert.equal((await pollFeed(findFeedById(feed.id)!)).error, null);
    await settleIconChecks();
    assert.notEqual(getFeedIconHash(feed.id), previousHash);

    // A missing SVG falls back to the manifest's large PNG before old and small icons.
    head = '<link rel="icon" href="/favicon.ico" sizes="16x16"><link rel="manifest" href="/app/site.webmanifest">';
    assert.deepEqual(await discoverIconUrls(base), [`${base}/missing.svg`, `${base}/large.png`, `${base}/favicon.ico`]);
    // Feeds whose <link> points to the feed path itself still discover icons from the origin root.
    assert.deepEqual(await discoverIconUrls(`${base}/feed.xml`), [`${base}/missing.svg`, `${base}/large.png`, `${base}/favicon.ico`]);
    db.prepare("UPDATE feeds SET icon_checked_at = NULL WHERE id = ?").run(feed.id);
    assert.equal((await pollFeed(findFeedById(feed.id)!)).error, null);
    await settleIconChecks();
    assert.deepEqual((await loadFeedIcon(feed.id))?.buffer, LARGE_PNG);
    assert.equal(findFeedById(feed.id)?.icon_url, `${base}/large.png`);

    // Broken manifests retain declared icons; failed downloads retain the last good image.
    head = '<link rel="icon" href="/large.png" sizes="512x512"><link rel="manifest" href="/page.html">';
    assert.deepEqual(await discoverIconUrls(base), [`${base}/large.png`]);
    const goodHash = getFeedIconHash(feed.id);
    db.prepare("UPDATE feeds SET icon_url = ?, site_url = NULL, url = ? WHERE id = ?").run(`${base}/missing.svg`, "not-a-url", feed.id);
    assert.equal(await refreshFeedIcon(feed.id, null, [`${base}/page.html`]), null);
    assert.equal(getFeedIconHash(feed.id), goodHash);
    assert.deepEqual((await loadFeedIcon(feed.id))?.buffer, LARGE_PNG);

    // Completely transparent icons are rejected, and /apple-touch-icon.png is tried before /favicon.ico.
    head = "";
    (await import("../src/feeds/feedIcon.js")).clearIconCache();
    serveBlankFavicon = true;
    db.prepare("UPDATE feeds SET icon_url = NULL, site_url = ? WHERE id = ?").run(base, feed.id);
    assert.equal(await loadFeedIcon(feed.id), null);
    // All-white PNG icons are also rejected.
    const { storeFeedIcon: storeForWhite } = await import("../src/feeds/feedIcon.js");
    assert.throws(() => storeForWhite(feed.id, WHITE_PNG, "image/png"), /Blank transparent icon/);
    // On-demand loadFeedIcon discovers icons from HTML <head> when icon_url is missing.
    head = '<link rel="icon" href="/declared.svg">';
    (await import("../src/feeds/feedIcon.js")).clearIconCache();
    assert.equal((await loadFeedIcon(feed.id))?.mime, "image/png");
    head = "";
    db.prepare("UPDATE feeds SET icon_url = NULL WHERE id = ?").run(feed.id);
    (await import("../src/feeds/feedIcon.js")).clearIconCache();
    serveTouchIcon = true;
    assert.deepEqual((await loadFeedIcon(feed.id))?.buffer, LARGE_PNG);
    serveTouchIcon = false;
    serveBlankFavicon = false;

    // Feed-declared <icon> elements are used when HTML head tags are absent (e.g. behind a consent wall).
    head = "";
    feedLinkPath = "/feed.xml";
    feedExtraXml = `<icon>${base}/large.png</icon>`;
    (await import("../src/feeds/feedIcon.js")).clearIconCache();
    db.prepare("UPDATE feeds SET url = ?, icon_url = NULL, etag = NULL, icon_checked_at = NULL WHERE id = ?").run(`${base}/feed.xml`, feed.id);
    assert.equal((await pollFeed(findFeedById(feed.id)!)).error, null);
    await settleIconChecks();
    assert.deepEqual((await loadFeedIcon(feed.id))?.buffer, LARGE_PNG);
    assert.equal(findFeedById(feed.id)?.icon_url, `${base}/large.png`);

    // Otherwise /favicon.ico is tried; things that are not images are never served.
    db.prepare("UPDATE feeds SET icon_url = ?, site_url = ? WHERE id = ?").run(`${base}/page.html`, base, feed.id);
    (await import("../src/feeds/feedIcon.js")).clearIconCache();
    assert.equal((await loadFeedIcon(feed.id))?.mime, "image/png");
    assert.deepEqual((await loadFeedIcon(feed.id))?.buffer, PNG);

    // Site icons for inbox items are discovered by origin, persisted in site_icons, and cached.
    const { loadSiteIcon, clearIconCache } = await import("../src/feeds/feedIcon.js");
    clearIconCache();
    head = '<link rel="icon" href="/declared.svg">';
    const siteIcon = await loadSiteIcon(`${base}/some/article/path`);
    assert.equal(siteIcon?.mime, "image/png");
    assert.equal(siteIcon?.buffer.readUInt32BE(16), 512);
    const storedSite = db.prepare<[string], { hash: string }>("SELECT hash FROM site_icons WHERE origin = ?").get(base);
    assert.equal(storedSite?.hash, siteIcon?.hash);
    assert.equal((await loadSiteIcon(`${base}/another/path`))?.hash, siteIcon?.hash);
    assert.equal(await loadSiteIcon("not-a-url"), null);
    assert.equal(await loadSiteIcon("ftp://example.test/file"), null);

    // Oversized PNG dimensions and PNG decompression bombs are rejected without allocating unbounded memory.
    const { storeFeedIcon } = await import("../src/feeds/feedIcon.js");
    const { deflateSync } = await import("node:zlib");
    const makePng = (width: number, height: number, idat: Buffer): Buffer => {
      const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const ihdrData = Buffer.alloc(13);
      ihdrData.writeUInt32BE(width, 0);
      ihdrData.writeUInt32BE(height, 4);
      ihdrData[8] = 8; // bit depth
      ihdrData[9] = 6; // RGBA
      const chunk = (type: string, data: Buffer) => {
        const len = Buffer.alloc(4);
        len.writeUInt32BE(data.length, 0);
        return Buffer.concat([len, Buffer.from(type, "ascii"), data, Buffer.alloc(4)]);
      };
      return Buffer.concat([sig, chunk("IHDR", ihdrData), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
    };
    const oversizedPng = makePng(5000, 5000, deflateSync(Buffer.from([0, 255, 255, 255, 255])));
    assert.throws(() => storeFeedIcon(feed.id, oversizedPng, "image/png"), /Blank transparent icon/);
    const bombPng = makePng(16, 16, deflateSync(Buffer.alloc(100_000, 0xff)));
    assert.throws(() => storeFeedIcon(feed.id, bombPng, "image/png"), /Blank transparent icon/);

    // Proxy feeds (e.g. FeedBurner) fall back to the publisher's article origin for icon discovery.
    head = "";
    const proxyFeedId = Number(
      db.prepare("INSERT INTO feeds (url, site_url, icon_url) VALUES (?, ?, NULL)")
        .run("https://feeds.feedburner.com/example-proxy", "https://feeds.feedburner.com/example-proxy").lastInsertRowid,
    );
    db.prepare("INSERT INTO items (feed_id, guid, title, link, published_at) VALUES (?, ?, ?, ?, ?)")
      .run(proxyFeedId, "proxy-item-1", "Story", `${base}/articles/1`, "2026-12-31T10:00:00Z");
    assert.equal((await loadFeedIcon(proxyFeedId))?.mime, "image/png");
    assert.deepEqual((await loadFeedIcon(proxyFeedId))?.buffer, PNG);

    // /favicon.svg and /favicon.png are probed when /apple-touch-icon.png and /favicon.ico are absent.
    const svgOnlyServer = createServer((req, res) => {
      if (req.url === "/favicon.svg") {
        return res.writeHead(200, { "content-type": "image/svg+xml" }).end('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="teal"/></svg>');
      }
      return res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => svgOnlyServer.listen(0, "127.0.0.1", resolve));
    const svgBase = `http://127.0.0.1:${(svgOnlyServer.address() as AddressInfo).port}`;
    try {
      const svgFeedId = Number(
        db.prepare("INSERT INTO feeds (url, site_url, icon_url) VALUES (?, ?, NULL)")
          .run(`${svgBase}/rss.xml`, svgBase).lastInsertRowid,
      );
      const svgIcon = await loadFeedIcon(svgFeedId);
      assert.equal(svgIcon?.mime, "image/png");
      assert.equal(svgIcon?.buffer.readUInt32BE(16), 512);
    } finally {
      svgOnlyServer.close();
    }
  } finally {
    await (await import("../src/feeds/poller.js")).stopPollingScheduler();
    server.close();
  }
});
