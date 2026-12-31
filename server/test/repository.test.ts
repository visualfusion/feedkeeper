import assert from "node:assert/strict";
import { test } from "node:test";

test("item state changes require a feed subscription", async () => {
  process.env.DATABASE_PATH = ":memory:";
  process.env.SESSION_SECRET = "test-session-secret-at-least-32-characters";

  const { db, runMigrations } = await import("../src/db/index.js");
  const { markItemRead, bookmarkItem, subscribe, upsertItems, upsertItemsBatched, listItemsForUser, findItemForUser, updateSubscriptionLabel, addMutedKeyword } = await import("../src/feeds/repository.js");
  runMigrations();

  const addUser = db.prepare("INSERT INTO users (email, password_hash, display_name) VALUES (?, 'hash', ?)");
  const ownerId = Number(addUser.run("owner@example.test", "Owner").lastInsertRowid);
  const otherId = Number(addUser.run("other@example.test", "Other").lastInsertRowid);
  const feedId = Number(db.prepare("INSERT INTO feeds (url) VALUES (?)").run("https://example.com/feed").lastInsertRowid);
  const itemId = Number(db.prepare("INSERT INTO items (feed_id, guid) VALUES (?, 'item')").run(feedId).lastInsertRowid);
  subscribe(ownerId, feedId);

  markItemRead(otherId, itemId);
  bookmarkItem(otherId, itemId);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM item_reads WHERE user_id = ?").get(otherId)?.count, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM item_bookmarks WHERE user_id = ?").get(otherId)?.count, 0);

  markItemRead(ownerId, itemId);
  bookmarkItem(ownerId, itemId);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM item_reads WHERE user_id = ?").get(ownerId)?.count, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM item_bookmarks WHERE user_id = ?").get(ownerId)?.count, 1);

  db.prepare("UPDATE feeds SET title = ? WHERE id = ?").run("Original Source", feedId);
  subscribe(otherId, feedId, "Other name");
  updateSubscriptionLabel(ownerId, feedId, " My name ");
  assert.equal(listItemsForUser(ownerId)[0].feed_title, "My name");
  assert.equal(listItemsForUser(otherId)[0].feed_title, "Other name");
  assert.equal(findItemForUser(ownerId, itemId)?.feed_title, "My name");
  updateSubscriptionLabel(ownerId, feedId, "  ");
  assert.equal(listItemsForUser(ownerId)[0].feed_title, "Original Source");

  assert.equal(upsertItems(feedId, [{ guid: "another", title: "First title" }]), 1);
  assert.equal(upsertItems(feedId, [{ guid: "another", title: "Updated title" }]), 0);
  assert.equal(
    (db.prepare("SELECT title FROM items WHERE feed_id = ? AND guid = 'another'").get(feedId) as { title: string }).title,
    "Updated title",
  );

  upsertItems(feedId, [
    { guid: "percent", title: "100% uptime" },
    { guid: "plain", title: "ordinary update" },
  ]);
  assert.deepEqual(listItemsForUser(ownerId, { search: "%" }).map((item) => item.guid), ["percent"]);
  addMutedKeyword(ownerId, "%");
  assert.equal(listItemsForUser(ownerId).some((item) => item.guid === "percent"), false);
  assert.equal(listItemsForUser(ownerId).some((item) => item.guid === "plain"), true);

  upsertItems(feedId, Array.from({ length: 55 }, (_, index) => ({ guid: `page-${index}`, title: `Article ${index}` })));
  const firstPage = listItemsForUser(ownerId, { includeMuted: true, limit: 50 });
  const secondPage = listItemsForUser(ownerId, { includeMuted: true, limit: 50, offset: 50 });
  assert.equal(firstPage.length, 50);
  assert.equal(secondPage.length, 9);
  assert.equal(new Set([...firstPage, ...secondPage].map((item) => item.id)).size, 59);

  // Slug/guid rename after publish with identical title and publishedAt updates existing item instead of duplicating.
  assert.equal(upsertItems(feedId, [{
    guid: "https://example.test/old-slug,123.html",
    link: "https://example.test/old-slug,123.html",
    title: "Renamed slug article",
    publishedAt: "2026-11-24T13:41:00.000Z",
  }]), 1);
  assert.equal(upsertItems(feedId, [{
    guid: "https://example.test/new-slug,123.html",
    link: "https://example.test/new-slug,123.html",
    title: "Renamed slug article",
    publishedAt: "2026-11-24T13:41:00.000Z",
  }]), 0);
  assert.equal(
    (db.prepare("SELECT link FROM items WHERE feed_id = ? AND title = 'Renamed slug article'").get(feedId) as { link: string }).link,
    "https://example.test/new-slug,123.html",
  );
  assert.equal(
    (db.prepare("SELECT COUNT(*) AS count FROM items WHERE feed_id = ? AND title = 'Renamed slug article'").get(feedId) as { count: number }).count,
    1,
  );
  assert.equal(upsertItems(feedId, [{
    guid: "https://example.test/later,124.html",
    link: "https://example.test/later,124.html",
    title: "Renamed slug article",
    publishedAt: "2026-11-24T14:41:00.000Z",
  }]), 1);

  const batchFeedId = Number(db.prepare("INSERT INTO feeds (url) VALUES (?)").run("https://example.test/batch.xml").lastInsertRowid);
  const batch = Array.from({ length: 7 }, (_, i) => ({
    guid: `batch-guid-${i}`,
    title: `Batch Item ${i}`,
    link: `https://example.test/batch/${i}`,
    publishedAt: "2026-12-02T12:00:00.000Z",
  }));
  const batchInserted = await upsertItemsBatched(batchFeedId, batch, { batchSize: 3 });
  assert.equal(batchInserted, 7);
  assert.equal(db.prepare<[number], { c: number }>("SELECT COUNT(*) AS c FROM items WHERE feed_id = ?").get(batchFeedId)?.c, 7);

  const controller = new AbortController();
  controller.abort();
  await assert.rejects(() => upsertItemsBatched(batchFeedId, [{ guid: "aborted", title: "Aborted" }], { signal: controller.signal }));

  // Social posts receive extraction_status = 'feed_only' on insert so they never enter the full-text queue.
  assert.equal(upsertItems(feedId, [
    { guid: "bsky-1", link: "https://bsky.app/profile/alice.bsky.social/post/abc", title: "Bluesky" },
    { guid: "masto-1", link: "https://mastodon.social/@alice/123456", title: "Mastodon" },
  ]), 2);
  assert.equal(
    (db.prepare("SELECT extraction_status FROM items WHERE feed_id = ? AND guid = 'bsky-1'").get(feedId) as { extraction_status: string }).extraction_status,
    "feed_only",
  );
  assert.equal(
    (db.prepare("SELECT extraction_status FROM items WHERE feed_id = ? AND guid = 'masto-1'").get(feedId) as { extraction_status: string }).extraction_status,
    "feed_only",
  );

  // listItemsForUser avoids full-table SCAN i and preserves all filter combinations.
  const userId = Number(db.prepare("INSERT INTO users (email, display_name, password_hash) VALUES (?, ?, ?)").run("repo-test@example.test", "Repo Test", "hash").lastInsertRowid);
  const folderId = Number(db.prepare("INSERT INTO folders (user_id, name) VALUES (?, ?)").run(userId, "Tech").lastInsertRowid);
  db.prepare("INSERT INTO subscriptions (user_id, feed_id, folder_id) VALUES (?, ?, ?)").run(userId, feedId, folderId);
  db.prepare("INSERT INTO user_muted_keywords (user_id, keyword) VALUES (?, ?)").run(userId, "Renamed");
  const visible = (await import("../src/feeds/repository.js")).listItemsForUser(userId, { sortByAdded: true, limit: 20 });
  assert.ok(visible.length > 0);
  assert.ok(visible.every((row) => !row.title?.includes("Renamed")));

  const otherFeedId = Number(db.prepare("INSERT INTO feeds (url) VALUES (?)").run("https://example.test/unsub.xml").lastInsertRowid);
  const savedUnsubId = Number(db.prepare("INSERT INTO items (feed_id, guid, title, content_snippet) VALUES (?, ?, ?, ?)").run(otherFeedId, "unsub-saved", "Renamed but saved", "Saved").lastInsertRowid);
  db.prepare("INSERT INTO item_bookmarks (user_id, item_id) VALUES (?, ?)").run(userId, savedUnsubId);
  const bookmarked = (await import("../src/feeds/repository.js")).listItemsForUser(userId, { bookmarkedOnly: true, limit: 20 });
  assert.equal(bookmarked.length, 1);
  assert.equal(bookmarked[0]?.id, savedUnsubId);

  const unreadInFolder = (await import("../src/feeds/repository.js")).listItemsForUser(userId, { folderId, unreadOnly: true, limit: 20 });
  assert.ok(unreadInFolder.some((row) => row.guid === "bsky-1"));

  for (const sql of [
    `WITH accessible AS (
       SELECT i.id, i.created_at FROM subscriptions s JOIN items i ON i.feed_id = s.feed_id WHERE s.user_id = ?
       UNION SELECT i.id, i.created_at FROM item_bookmarks b JOIN items i ON i.id = b.item_id WHERE b.user_id = ?
       UNION SELECT i.id, i.created_at FROM item_notes n JOIN items i ON i.id = n.item_id WHERE n.user_id = ?
     ), ordered AS MATERIALIZED (SELECT a.id FROM accessible a ORDER BY a.created_at DESC, a.id DESC)
     SELECT o.id FROM ordered o JOIN items i ON i.id = o.id LIMIT 50`,
    `WITH accessible AS (
       SELECT i.id, COALESCE(julianday(i.published_at), julianday(i.created_at)) AS eff_pub, i.created_at FROM subscriptions s JOIN items i ON i.feed_id = s.feed_id WHERE s.user_id = ?
       UNION SELECT i.id, COALESCE(julianday(i.published_at), julianday(i.created_at)) AS eff_pub, i.created_at FROM item_bookmarks b JOIN items i ON i.id = b.item_id WHERE b.user_id = ?
       UNION SELECT i.id, COALESCE(julianday(i.published_at), julianday(i.created_at)) AS eff_pub, i.created_at FROM item_notes n JOIN items i ON i.id = n.item_id WHERE n.user_id = ?
     ), ordered AS MATERIALIZED (SELECT a.id FROM accessible a ORDER BY a.eff_pub DESC, a.created_at DESC, a.id DESC)
     SELECT o.id FROM ordered o JOIN items i ON i.id = o.id LIMIT 50`,
  ]) {
    const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(userId, userId, userId) as Array<{ detail: string }>;
    assert.equal(plan.some((step) => step.detail === "SCAN i"), false, `unexpected full table scan: ${JSON.stringify(plan)}`);
  }

  // Re-polling upgrades a smaller signed CDN variant and updateItemFullContent upgrades or fills image_url from og:image.
  const gu140 = "https://i.guim.co.uk/img/media/xyz/0_0_2000_1600/master/2000.jpg?width=140&quality=85&auto=format&fit=max&s=111";
  const gu700 = "https://i.guim.co.uk/img/media/xyz/0_0_2000_1600/master/2000.jpg?width=700&quality=85&auto=format&fit=max&s=222";
  const gu1200 = "https://i.guim.co.uk/img/media/xyz/0_0_2000_1600/master/2000.jpg?width=1200&quality=85&auto=format&fit=max&s=333";
  const otherImg = "https://example.test/other.jpg?width=1600";

  assert.equal(upsertItems(feedId, [{ guid: "gu-upgrade", link: "https://example.test/gu", title: "Guardian", imageUrl: gu140 }]), 1);
  const guRowBefore = db.prepare("SELECT id, content_revision FROM items WHERE feed_id = ? AND guid = 'gu-upgrade'").get(feedId) as { id: number; content_revision: number };
  upsertItems(feedId, [{ guid: "gu-upgrade", link: "https://example.test/gu", title: "Guardian", imageUrl: gu700 }]);
  const guRowAfter = db.prepare("SELECT image_url, content_revision FROM items WHERE id = ?").get(guRowBefore.id) as { image_url: string; content_revision: number };
  assert.equal(guRowAfter.image_url, gu700);
  assert.ok(guRowAfter.content_revision > guRowBefore.content_revision);

  // Smaller or unrelated image does not overwrite the 700px URL.
  upsertItems(feedId, [{ guid: "gu-upgrade", link: "https://example.test/gu", title: "Guardian", imageUrl: gu140 }]);
  assert.equal((db.prepare("SELECT image_url FROM items WHERE id = ?").get(guRowBefore.id) as { image_url: string }).image_url, gu700);
  upsertItems(feedId, [{ guid: "gu-upgrade", link: "https://example.test/gu", title: "Guardian", imageUrl: otherImg }]);
  assert.equal((db.prepare("SELECT image_url FROM items WHERE id = ?").get(guRowBefore.id) as { image_url: string }).image_url, gu700);

  const { updateItemFullContent } = await import("../src/feeds/repository.js");
  updateItemFullContent(guRowBefore.id, "<p>Full article body without inline image</p>", undefined, gu1200);
  assert.equal((db.prepare("SELECT image_url FROM items WHERE id = ?").get(guRowBefore.id) as { image_url: string }).image_url, gu1200);

  assert.equal(upsertItems(feedId, [{ guid: "no-img", link: "https://example.test/no-img", title: "No Img" }]), 1);
  const noImgId = (db.prepare("SELECT id FROM items WHERE feed_id = ? AND guid = 'no-img'").get(feedId) as { id: number }).id;
  updateItemFullContent(noImgId, "<p>Full article body</p>", undefined, "https://example.test/og-hero.jpg");
  assert.equal((db.prepare("SELECT image_url FROM items WHERE id = ?").get(noImgId) as { image_url: string }).image_url, "https://example.test/og-hero.jpg");

  // Invalid folderId / feedId in markAllRead must never fall back to marking all items read.
  const { markAllRead } = await import("../src/feeds/repository.js");
  const unreadBefore = (db.prepare("SELECT COUNT(*) AS n FROM items WHERE id NOT IN (SELECT item_id FROM item_reads WHERE user_id = ?)").get(userId) as { n: number }).n;
  assert.ok(unreadBefore > 0);
  assert.equal(markAllRead(userId, { folderId: Number("invalid") }), 0);
  assert.equal(markAllRead(userId, { folderId: 0 }), 0);
  assert.equal(markAllRead(userId, { feedId: Number.NaN }), 0);
  const unreadAfter = (db.prepare("SELECT COUNT(*) AS n FROM items WHERE id NOT IN (SELECT item_id FROM item_reads WHERE user_id = ?)").get(userId) as { n: number }).n;
  assert.equal(unreadAfter, unreadBefore);

  // HTTP route rejects non-numeric and nonexistent folder IDs instead of marking all items read.
  const express = (await import("express")).default;
  const { createServer } = await import("node:http");
  const { foldersRouter } = await import("../src/api/folders.js");
  const { createBrowserSession } = await import("../src/auth/security.js");
  const folderApp = express();
  folderApp.use((req, _res, next) => { req.session = createBrowserSession(userId); next(); });
  folderApp.use("/api/folders", foldersRouter);
  const folderServer = createServer(folderApp);
  await new Promise<void>((resolve) => folderServer.listen(0, "127.0.0.1", resolve));
  try {
    const addr = folderServer.address();
    assert.ok(addr && typeof addr !== "string");
    const badRes = await fetch(`http://127.0.0.1:${addr.port}/api/folders/invalid/read`, { method: "POST" });
    assert.equal(badRes.status, 400);
    const zeroRes = await fetch(`http://127.0.0.1:${addr.port}/api/folders/0/read`, { method: "POST" });
    assert.equal(zeroRes.status, 400);
    const missingRes = await fetch(`http://127.0.0.1:${addr.port}/api/folders/999999/read`, { method: "POST" });
    assert.equal(missingRes.status, 404);
    const unreadStill = (db.prepare("SELECT COUNT(*) AS n FROM items WHERE id NOT IN (SELECT item_id FROM item_reads WHERE user_id = ?)").get(userId) as { n: number }).n;
    assert.equal(unreadStill, unreadBefore);
  } finally {
    await new Promise<void>((resolve) => folderServer.close(() => resolve()));
  }

  db.close();
});

test("stripEphemeralImageTokens ignores rotating Drupal itok parameters without altering other query params", async () => {
  const { stripEphemeralImageTokens } = await import("../src/feeds/repository.js");
  assert.equal(
    stripEphemeralImageTokens("https://example.test/image.jpg?itok=AAA111"),
    "https://example.test/image.jpg",
  );
  assert.equal(
    stripEphemeralImageTokens("https://example.test/image.jpg?itok=BBB222&w=640"),
    "https://example.test/image.jpg?w=640",
  );
  assert.equal(
    stripEphemeralImageTokens("https://example.test/image.jpg?w=640&itok=CCC333"),
    "https://example.test/image.jpg?w=640",
  );
  assert.equal(
    stripEphemeralImageTokens('<img src="https://example.test/image.jpg?w=640&amp;itok=DDD444&amp;h=360">'),
    '<img src="https://example.test/image.jpg?w=640&amp;h=360">',
  );
});
