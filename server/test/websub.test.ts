import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import express from "express";
import { parseWebSubLinkHeaders } from "../src/feeds/fetcher.js";
import { parseFeedBody } from "../src/feeds/feedParser.js";

test("parseWebSubLinkHeaders extracts hub and self links", () => {
  const links = parseWebSubLinkHeaders(
    '<https://hub.example.org/>; rel="hub", <https://blog.example.org/feed.xml>; rel="self"',
    "https://blog.example.org/",
  );
  assert.deepEqual(links, {
    hubUrl: "https://hub.example.org/",
    selfUrl: "https://blog.example.org/feed.xml",
  });
});

test("parseFeedBody extracts WebSub hubUrl and selfUrl from Atom, RSS, and JSON Feed", async () => {
  const atom = `<?xml version="1.0" encoding="utf-8"?>
  <feed xmlns="http://www.w3.org/2005/Atom">
    <title>Atom Hub</title>
    <link rel="hub" href="https://pubsubhubbub.appspot.com/" />
    <link rel="self" href="https://example.org/atom.xml" />
    <entry><id>1</id><title>Hello</title></entry>
  </feed>`;
  const parsedAtom = await parseFeedBody(atom);
  assert.equal(parsedAtom.hubUrl, "https://pubsubhubbub.appspot.com/");
  assert.equal(parsedAtom.selfUrl, "https://example.org/atom.xml");

  const rss = `<?xml version="1.0" encoding="utf-8"?>
  <rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
    <channel>
      <title>RSS Hub</title>
      <atom:link rel="hub" href="https://websub.example.org/hub" />
      <atom:link rel="self" href="https://example.org/rss.xml" />
      <item><guid>1</guid><title>Item</title></item>
    </channel>
  </rss>`;
  const parsedRss = await parseFeedBody(rss);
  assert.equal(parsedRss.hubUrl, "https://websub.example.org/hub");
  assert.equal(parsedRss.selfUrl, "https://example.org/rss.xml");

  const jsonFeed = JSON.stringify({
    version: "https://jsonfeed.org/version/1.1",
    title: "JSON Hub",
    feed_url: "https://example.org/feed.json",
    hubs: [{ type: "WebSub", url: "https://hub.example.org/json" }],
    items: [{ id: "j1", title: "Post" }],
  });
  const parsedJson = await parseFeedBody(jsonFeed);
  assert.equal(parsedJson.hubUrl, "https://hub.example.org/json");
  assert.equal(parsedJson.selfUrl, "https://example.org/feed.json");
});

test("WebSub end-to-end: subscribe, verify challenge, validate HMAC signature, and ingest pushed items", async () => {
  const receivedHubForm: Record<string, string>[] = [];
  let redirectTargetHit = false;
  const hubServer = createServer((req, res) => {
    if (req.method === "POST" && req.url === "/hub") {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const params = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
        receivedHubForm.push(Object.fromEntries(params.entries()));
        res.writeHead(202).end();
      });
      return;
    }
    if (req.method === "POST" && req.url === "/redirect-hub") {
      res.writeHead(307, { location: `${hubBase}/secret-target` }).end();
      return;
    }
    if (req.url === "/secret-target") {
      redirectTargetHit = true;
      res.writeHead(200).end();
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => hubServer.listen(0, "127.0.0.1", resolve));
  const hubBase = `http://127.0.0.1:${(hubServer.address() as AddressInfo).port}`;

  process.env.DATABASE_PATH = ":memory:";
  process.env.SESSION_SECRET = "test-session-secret-at-least-32-characters";
  process.env.ALLOW_PRIVATE_FEEDS = "true";
  process.env.WEBSUB_ENABLED = "true";

  const { db, runMigrations } = await import("../src/db/index.js");
  runMigrations();
  const { websubPublicRouter, syncWebSubSubscription, verifyWebSubSignature } = await import("../src/feeds/websub.js");
  const { createFeed, subscribe, findFeedById } = await import("../src/feeds/repository.js");

  const app = express();
  app.use("/websub", websubPublicRouter);
  const callbackServer = createServer(app);
  await new Promise<void>((resolve) => callbackServer.listen(0, "127.0.0.1", resolve));
  const callbackBase = `http://127.0.0.1:${(callbackServer.address() as AddressInfo).port}`;

  try {
    assert.equal(verifyWebSubSignature("s3cr3t", Buffer.from("hello"), `sha256=${createHmac("sha256", "s3cr3t").update("hello").digest("hex")}`), true);
    assert.equal(verifyWebSubSignature("s3cr3t", Buffer.from("hello"), "sha256=deadbeef"), false);
    assert.equal(verifyWebSubSignature("s3cr3t", Buffer.from("hello"), undefined), false);

    const userId = Number(db.prepare("INSERT INTO users (email, password_hash, display_name) VALUES ('ws@example.test', 'hash', 'W')").run().lastInsertRowid);
    const topicUrl = `${hubBase}/feed.xml`;
    const feed = createFeed(topicUrl, 15);
    subscribe(userId, feed.id);

    await syncWebSubSubscription(findFeedById(feed.id)!, `${hubBase}/hub`, topicUrl);
    assert.equal(receivedHubForm.length, 1);
    const subReq = receivedHubForm[0]!;
    assert.equal(subReq["hub.mode"], "subscribe");
    assert.equal(subReq["hub.topic"], topicUrl);
    const secret = subReq["hub.secret"]!;
    const token = subReq["hub.callback"]!.split("/").pop()!;

    // 1. Invalid or dangerous hub.challenge is rejected with 400 and does not activate subscription
    const xssVerify = await fetch(
      `${callbackBase}/websub/callback/${token}?hub.mode=subscribe&hub.topic=${encodeURIComponent(topicUrl)}&hub.challenge=${encodeURIComponent("<script>alert(1)</script>")}`,
    );
    assert.equal(xssVerify.status, 400);
    const emptyVerify = await fetch(
      `${callbackBase}/websub/callback/${token}?hub.mode=subscribe&hub.topic=${encodeURIComponent(topicUrl)}&hub.challenge=`,
    );
    assert.equal(emptyVerify.status, 400);
    const rowBeforeVerify = db.prepare("SELECT status FROM websub_subscriptions WHERE feed_id = ?").get(feed.id) as { status: string };
    assert.equal(rowBeforeVerify.status, "pending");

    // 2. Hub verifies subscription with safe headers and rate limit headers
    const verifyRes = await fetch(
      `${callbackBase}/websub/callback/${token}?hub.mode=subscribe&hub.topic=${encodeURIComponent(topicUrl)}&hub.challenge=chal-123&hub.lease_seconds=3600`,
    );
    assert.equal(verifyRes.status, 200);
    assert.equal(await verifyRes.text(), "chal-123");
    assert.match(verifyRes.headers.get("content-type") ?? "", /^text\/plain;\s*charset=utf-8/i);
    assert.equal(verifyRes.headers.get("x-content-type-options"), "nosniff");
    assert.ok(verifyRes.headers.get("ratelimit-limit"));

    const rowAfterVerify = db.prepare("SELECT status, lease_seconds FROM websub_subscriptions WHERE feed_id = ?").get(feed.id) as { status: string; lease_seconds: number };
    assert.equal(rowAfterVerify.status, "active");
    assert.equal(rowAfterVerify.lease_seconds, 3600);

    // 3. Invalid signature is rejected with 403 and includes rate limit headers
    const pushBody = `<?xml version="1.0"?><rss version="2.0"><channel><title>Push Feed</title><item><guid>push-1</guid><title>Breaking News</title><link>${hubBase}/news-1</link></item></channel></rss>`;
    const badPush = await fetch(`${callbackBase}/websub/callback/${token}`, {
      method: "POST",
      headers: { "content-type": "application/rss+xml", "x-hub-signature": "sha256=0000" },
      body: pushBody,
    });
    assert.equal(badPush.status, 403);
    assert.ok(badPush.headers.get("ratelimit-limit"));

    // 4. Valid signature ingests item immediately
    const sig = `sha256=${createHmac("sha256", secret).update(pushBody).digest("hex")}`;
    const goodPush = await fetch(`${callbackBase}/websub/callback/${token}`, {
      method: "POST",
      headers: { "content-type": "application/rss+xml", "x-hub-signature": sig },
      body: pushBody,
    });
    assert.equal(goodPush.status, 202);

    const items = db.prepare("SELECT guid, title FROM items WHERE feed_id = ?").all(feed.id) as Array<{ guid: string; title: string }>;
    assert.deepEqual(items, [{ guid: "push-1", title: "Breaking News" }]);

    // 5. Invalid challenge on unsubscribe is rejected with 400 and preserves subscription
    const badUnsubRes = await fetch(
      `${callbackBase}/websub/callback/${token}?hub.mode=unsubscribe&hub.topic=${encodeURIComponent(topicUrl)}&hub.challenge=${encodeURIComponent("<img src=x onerror=alert(1)>")}`,
    );
    assert.equal(badUnsubRes.status, 400);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM websub_subscriptions WHERE feed_id = ?").get(feed.id)?.n, 1);

    // 6. Unsubscribe verification cleans up row
    const unsubRes = await fetch(
      `${callbackBase}/websub/callback/${token}?hub.mode=unsubscribe&hub.topic=${encodeURIComponent(topicUrl)}&hub.challenge=bye-1`,
    );
    assert.equal(unsubRes.status, 200);
    assert.equal(await unsubRes.text(), "bye-1");
    assert.match(unsubRes.headers.get("content-type") ?? "", /^text\/plain;\s*charset=utf-8/i);
    assert.equal(unsubRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM websub_subscriptions WHERE feed_id = ?").get(feed.id)?.n, 0);

    // 7. Hub redirects are rejected instead of followed (prevents SSRF / secret leakage)
    const redirectFeed = createFeed(`${hubBase}/redirect-feed.xml`, 15);
    subscribe(userId, redirectFeed.id);
    await syncWebSubSubscription(findFeedById(redirectFeed.id)!, `${hubBase}/redirect-hub`, `${hubBase}/redirect-feed.xml`);
    assert.equal(redirectTargetHit, false, "WebSub hub redirects must never be followed");
    const redirectRow = db.prepare("SELECT status FROM websub_subscriptions WHERE feed_id = ?").get(redirectFeed.id) as { status: string };
    assert.equal(redirectRow.status, "failed");
  } finally {
    delete process.env.WEBSUB_ENABLED;
    callbackServer.close();
    hubServer.close();
    db.close();
  }
});
