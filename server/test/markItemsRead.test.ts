import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import express from "express";

test("markItemsRead and POST /mark-read mark accessible unread items in batch", async (t) => {
  process.env.DATABASE_PATH = ":memory:";
  process.env.SESSION_SECRET = "test-session-secret-at-least-32-characters";

  const { db, runMigrations } = await import("../src/db/index.js");
  const { markItemsRead, subscribe, upsertItems } = await import("../src/feeds/repository.js");
  const { itemsRouter } = await import("../src/api/items.js");
  runMigrations();
  t.after(() => db.close());

  const addUser = db.prepare("INSERT INTO users (email, password_hash, display_name) VALUES (?, 'hash', ?)");
  const ownerId = Number(addUser.run("owner@example.test", "Owner").lastInsertRowid);
  const otherId = Number(addUser.run("other@example.test", "Other").lastInsertRowid);

  const ownFeedId = Number(db.prepare("INSERT INTO feeds (url) VALUES (?)").run("https://example.test/own.xml").lastInsertRowid);
  const foreignFeedId = Number(db.prepare("INSERT INTO feeds (url) VALUES (?)").run("https://example.test/foreign.xml").lastInsertRowid);
  subscribe(ownerId, ownFeedId);
  subscribe(otherId, foreignFeedId);

  upsertItems(ownFeedId, [
    { guid: "a1", title: "One" },
    { guid: "a2", title: "Two" },
    { guid: "a3", title: "Three" },
  ]);
  upsertItems(foreignFeedId, [{ guid: "f1", title: "Foreign" }]);

  const idFor = (guid: string) =>
    (db.prepare("SELECT id FROM items WHERE guid = ?").get(guid) as { id: number }).id;

  const a1 = idFor("a1");
  const a2 = idFor("a2");
  const a3 = idFor("a3");
  const f1 = idFor("f1");

  // Direct repository call: marks a1 once (even when duplicated) and skips foreign f1.
  assert.equal(markItemsRead(ownerId, [a1, a1, f1]), 1);
  assert.equal(markItemsRead(ownerId, [a1]), 0);

  // Mount itemsRouter with a stub session to test validation & response.
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.session = { userId: ownerId } as Express.Request["session"];
    next();
  });
  app.use("/api/items", itemsRouter);

  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const badRes = await fetch(`${baseUrl}/api/items/mark-read`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ids: [] }),
  });
  assert.equal(badRes.status, 400);

  const okRes = await fetch(`${baseUrl}/api/items/mark-read`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ids: [a1, a2, a3, f1] }),
  });
  assert.equal(okRes.status, 200);
  const body = (await okRes.json()) as { marked: number };
  assert.equal(body.marked, 2);

  const readIds = (db.prepare("SELECT item_id FROM item_reads WHERE user_id = ? ORDER BY item_id").all(ownerId) as Array<{ item_id: number }>).map(
    (row) => row.item_id,
  );
  assert.deepEqual(readIds, [a1, a2, a3]);
});
