import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import express from "express";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

test("MCP cursors isolate users and read-only tokens expose no write tools", async () => {
  process.env.DATABASE_PATH = ":memory:";
  process.env.SESSION_SECRET = "test-session-secret-at-least-32-characters";

  const { db, runMigrations } = await import("../src/db/index.js");
  const { createPersonalAccessToken, resolveToken, updateTokenScope } = await import("../src/auth/tokens.js");
  const { tokensRouter } = await import("../src/api/tokens.js");
  const { subscribe } = await import("../src/feeds/repository.js");
  const { listItemsPage, getItemForMcp } = await import("../src/mcp/items.js");
  const { createMcpServerForUser } = await import("../src/mcp/server.js");
  runMigrations();

  const addUser = db.prepare("INSERT INTO users (email, password_hash, display_name) VALUES (?, 'hash', ?)");
  const ownerId = Number(addUser.run("mcp-owner@example.test", "Owner").lastInsertRowid);
  const otherId = Number(addUser.run("mcp-other@example.test", "Other").lastInsertRowid);
  const feedId = Number(db.prepare("INSERT INTO feeds (url) VALUES (?)").run("https://example.test/feed").lastInsertRowid);
  subscribe(ownerId, feedId);

  const insert = db.prepare("INSERT INTO items (feed_id, guid, title, content_html, created_at) VALUES (?, ?, ?, ?, ?)");
  const ids = [1, 2, 3].map((number) => Number(insert.run(feedId, String(number), `Article ${number}`, "<p>Body</p>", "2026-01-01T00:00:00.000Z").lastInsertRowid));

  const first = listItemsPage(ownerId, { limit: 2 });
  assert.deepEqual(first.items.map((item) => item.id), [ids[2], ids[1]]);
  assert.ok(first.nextCursor);
  assert.equal("content_html" in first.items[0], false);
  assert.equal(getItemForMcp(ownerId, ids[2])?.content_html, "<p>Body</p>");
  assert.equal(getItemForMcp(otherId, ids[2]), null);

  const next = listItemsPage(ownerId, { limit: 2, before: first.nextCursor! });
  assert.deepEqual(next.items.map((item) => item.id), [ids[0]]);
  const newId = Number(insert.run(feedId, "4", "Article 4", "<p>New</p>", "2026-01-02T00:00:00.000Z").lastInsertRowid);
  assert.deepEqual(listItemsPage(ownerId, { after: first.newestCursor! }).items.map((item) => item.id), [newId]);
  assert.deepEqual(listItemsPage(otherId, {}).items, []);
  assert.throws(() => listItemsPage(ownerId, { before: "invalid" }), /invalid_cursor/);

  const readToken = createPersonalAccessToken(ownerId, "reader", "read");
  const writeToken = createPersonalAccessToken(ownerId, "writer", "write");
  assert.deepEqual(resolveToken(readToken.token), { userId: ownerId, scope: "read", kind: "api", tokenId: readToken.id });
  assert.deepEqual(resolveToken(writeToken.token), { userId: ownerId, scope: "write", kind: "api", tokenId: writeToken.id });

  const deviceToken = createPersonalAccessToken(ownerId, "Phone", "write", { platform: "iOS", appVersion: "1.0" });
  const promoted = updateTokenScope(ownerId, readToken.id, "write");
  assert.equal(promoted?.scope, "write");
  assert.equal("token_hash" in promoted!, false);
  assert.equal(resolveToken(readToken.token)?.scope, "write");
  assert.equal(updateTokenScope(otherId, readToken.id, "read"), null);
  assert.equal(resolveToken(readToken.token)?.scope, "write");
  assert.equal(updateTokenScope(ownerId, deviceToken.id, "read"), null);
  assert.equal(resolveToken(deviceToken.token)?.scope, "write");
  assert.equal(updateTokenScope(ownerId, readToken.id, "read")?.scope, "read");
  assert.equal(resolveToken(readToken.token)?.scope, "read");

  const tokenApp = express();
  tokenApp.use(express.json());
  tokenApp.use((req, _res, next) => {
    const user = req.headers["x-test-user"];
    req.session = (user ? { userId: Number(user) } : {}) as typeof req.session;
    next();
  });
  tokenApp.use("/api/tokens", tokensRouter);
  const tokenServer = tokenApp.listen(0);
  try {
    const tokenBase = `http://127.0.0.1:${(tokenServer.address() as AddressInfo).port}`;
    const patchToken = (id: string | number, body: unknown, user = ownerId) =>
      fetch(`${tokenBase}/api/tokens/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", "x-test-user": String(user) },
        body: JSON.stringify(body),
      });
    const okRes = await patchToken(readToken.id, { scope: "write" });
    assert.equal(okRes.status, 200);
    const okBody = (await okRes.json()) as Record<string, unknown>;
    assert.equal(okBody.scope, "write");
    assert.equal("token_hash" in okBody, false);
    assert.equal(resolveToken(readToken.token)?.scope, "write");
    assert.equal((await patchToken(readToken.id, { scope: "read" })).status, 200);
    assert.equal(resolveToken(readToken.token)?.scope, "read");
    assert.equal((await patchToken(readToken.id, { scope: "admin" })).status, 400);
    assert.equal((await patchToken("invalid", { scope: "write" })).status, 400);
    assert.equal((await patchToken(readToken.id, { scope: "write" }, otherId)).status, 404);
    assert.equal((await patchToken(deviceToken.id, { scope: "read" })).status, 404);
  } finally {
    tokenServer.close();
  }

  for (const scope of ["read", "write"] as const) {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const server = createMcpServerForUser(ownerId, scope);
    const client = new Client({ name: "feedkeeper-test", version: "1.0" });
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const serverInfo = client.getServerVersion();
    assert.equal(serverInfo?.title, "FeedKeeper");
    assert.ok(typeof serverInfo?.websiteUrl === "string" && serverInfo.websiteUrl.startsWith("http"));
    assert.ok(Array.isArray(serverInfo?.icons) && serverInfo.icons.length > 0);
    const tools = (await client.listTools()).tools;
    for (const tool of tools) {
      assert.ok(typeof tool.name === "string" && tool.name.length > 0, `tool.name missing on ${tool.name}`);
      assert.ok(typeof tool.title === "string" && tool.title.length > 0, `tool.title missing on ${tool.name}`);
      assert.ok(typeof tool.description === "string" && tool.description.length > 0, `tool.description missing on ${tool.name}`);
      assert.ok(tool.annotations && typeof tool.annotations.readOnlyHint === "boolean", `tool.annotations.readOnlyHint missing on ${tool.name}`);
      assert.ok(tool.annotations && typeof tool.annotations.destructiveHint === "boolean", `tool.annotations.destructiveHint missing on ${tool.name}`);
      if (tool.name !== "export_opml") {
        assert.ok(tool.outputSchema, `tool.outputSchema missing on ${tool.name}`);
      }
      assert.ok(!tool.description.includes("For API documentation, see"), `redundant docs suffix on ${tool.name}`);
    }
    const feedsCall = await client.callTool({ name: "list_feeds", arguments: {} });
    assert.ok(Array.isArray((feedsCall.structuredContent as { feeds?: unknown[] } | undefined)?.feeds));
    const listCall = await client.callTool({ name: "list_items", arguments: { limit: 2 } });
    assert.ok(Array.isArray((listCall.structuredContent as { items?: unknown[] } | undefined)?.items));
    const itemCall = await client.callTool({ name: "get_item", arguments: { itemId: ids[2] } });
    assert.equal((itemCall.structuredContent as { id?: number } | undefined)?.id, ids[2]);
    const names = tools.map((tool) => tool.name);
    assert.ok(names.includes("list_items"));
    assert.ok(names.includes("get_item"));
    assert.equal(names.includes("mark_read"), scope === "write");
    assert.equal(names.includes("unsubscribe_feed"), scope === "write");
    assert.equal(names.includes("unmute_keyword"), scope === "write");
    if (scope === "write") {
      assert.equal(tools.find((tool) => tool.name === "import_opml")?.annotations?.openWorldHint, true);
    }
    assert.equal(names.includes("cleanup_database"), false);
    assert.match(client.getInstructions() ?? "", /personal RSS reader/);
    await client.close();
    await server.close();
  }

  db.close();
});
