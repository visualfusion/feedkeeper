import assert from "node:assert/strict";
import { test } from "node:test";

process.env.DATABASE_PATH = ":memory:";
process.env.SESSION_SECRET = "test-session-secret-at-least-32-characters";

test("runCleanupAsync deletes expired items in batches and yields to the event loop", async () => {
  const { db, runMigrations } = await import("../src/db/index.js");
  const { runCleanupAsync } = await import("../src/feeds/cleanup.js");
  const { subscribe, upsertItems } = await import("../src/feeds/repository.js");
  runMigrations();

  const userId = Number(
    db.prepare("INSERT INTO users (email, password_hash, display_name) VALUES (?, 'hash', ?)").run("async-cleanup@example.test", "Async").lastInsertRowid,
  );
  const feedId = Number(db.prepare("INSERT INTO feeds (url) VALUES (?)").run("https://example.com/async-cleanup.xml").lastInsertRowid);
  subscribe(userId, feedId);

  const expiredItems = Array.from({ length: 300 }, (_, index) => ({
    guid: `expired-${index}`,
    title: `Expired ${index}`,
    publishedAt: "2020-01-01T00:00:00.000Z",
  }));
  assert.equal(upsertItems(feedId, expiredItems), 300);

  let eventLoopYielded = false;
  const yieldProbe = new Promise<void>((resolve) => {
    setImmediate(() => {
      eventLoopYielded = true;
      resolve();
    });
  });

  const result = await runCleanupAsync({
    retentionReadDays: 0,
    retentionMaxDays: 90,
    retentionMaxItemsPerFeed: 0,
    retentionMinItemsPerFeed: 0,
  });
  await yieldProbe;

  assert.equal(result.deletedOldItems, 300);
  assert.equal(result.totalDeleted, 300);
  assert.equal(eventLoopYielded, true, "runCleanupAsync should yield between batches so event-loop callbacks run");
  assert.equal(
    (db.prepare<[number], { count: number }>("SELECT COUNT(*) AS count FROM items WHERE feed_id = ?").get(feedId))?.count,
    0,
  );
  assert.equal(
    (db.prepare<[number], { count: number }>("SELECT COUNT(*) AS count FROM item_tombstones WHERE feed_id = ?").get(feedId))?.count,
    300,
  );
});
