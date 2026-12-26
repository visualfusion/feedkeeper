import assert from "node:assert/strict";
import { test } from "node:test";

test("an item is identified by its guid, and an empty guid element falls back to the link or title", async () => {
  process.env.DATABASE_PATH = ":memory:";
  process.env.SESSION_SECRET = "test-session-secret-at-least-32-characters";
  const { itemGuid } = await import("../src/feeds/poller.js");
  assert.equal(itemGuid({ guid: "abc", link: "https://example.org/a" }), "abc");
  // `<guid isPermaLink="false"/>` is parsed as an object, which cannot be stored.
  assert.equal(itemGuid({ guid: { $: { isPermaLink: "false" } }, link: "https://example.org/a", title: "A" }), "https://example.org/a");
  assert.equal(itemGuid({ guid: "", title: "Only a title" }), "Only a title");
  assert.equal(itemGuid({ link: "https://example.org/b" }), "https://example.org/b");
  const anonA = itemGuid({ contentSnippet: "Same anonymous post", isoDate: "2026-10-01T10:00:00Z" });
  const anonB = itemGuid({ contentSnippet: "Same anonymous post", isoDate: "2026-10-01T10:00:00Z" });
  const anonC = itemGuid({ contentSnippet: "Different anonymous post", isoDate: "2026-10-01T10:00:00Z" });
  assert.match(anonA, /^anon:[0-9a-f]{32}$/);
  assert.equal(anonA, anonB, "identical anonymous items produce a deterministic guid");
  assert.notEqual(anonA, anonC);
  assert.match(itemGuid({}), /^[0-9a-f-]{36}$/);
});
