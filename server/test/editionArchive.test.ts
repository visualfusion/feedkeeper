import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import express from "express";

process.env.DATABASE_PATH = ":memory:";
process.env.SESSION_SECRET = "test-session-secret-at-least-32-characters";

test("7-day edition archive persists metadata, excludes active issue, and sanitizes removed items", async () => {
  const { db, runMigrations } = await import("../src/db/index.js");
  const repo = await import("../src/feeds/repository.js");
  const editions = await import("../src/native/editions.js");
  const { v1Router } = await import("../src/api/v1/index.js");
  const { createPersonalAccessToken } = await import("../src/auth/tokens.js");
  runMigrations();

  let seq = 0;
  const now = new Date("2026-12-25T10:00:00.000Z");
  const daysAgo = (days: number, hours = 0) => new Date(now.getTime() - (days * 86_400_000 + hours * 3_600_000));

  function makeUser() {
    return Number(
      db.prepare("INSERT INTO users (email, password_hash, display_name) VALUES (?, 'hash', 'Reader')")
        .run(`archive-${++seq}@test.local`).lastInsertRowid,
    );
  }
  function makeFeed(userId: number) {
    const id = Number(
      db.prepare("INSERT INTO feeds (url, title) VALUES (?, ?)")
        .run(`https://archive.test/feed/${++seq}`, `Feed ${seq}`).lastInsertRowid,
    );
    repo.subscribe(userId, id, null, null);
    return id;
  }
  function makeArticle(feedId: number, title: string, imageUrl: string | null = null) {
    const id = ++seq;
    const published = now.toISOString();
    return Number(
      db.prepare(
        `INSERT INTO items (feed_id, guid, title, link, content_snippet, content_html, image_url, published_at, created_at)
         VALUES (?, ?, ?, ?, 'Short report', '<p>Body text</p>', ?, ?, ?)`,
      ).run(feedId, `guid-${id}`, title, `https://archive.test/a/${id}`, imageUrl, published, published).lastInsertRowid,
    );
  }

  const owner = makeUser();
  const other = makeUser();
  const feedId = makeFeed(owner);
  const a1 = makeArticle(feedId, "First story");
  const a2 = makeArticle(feedId, "Second story", "https://cdn.archive.test/lead.jpg");
  const a3 = makeArticle(feedId, "Third story");
  const a4 = makeArticle(feedId, "Fourth story");
  const a5 = makeArticle(feedId, "Fifth story");

  // 1. Edition older than 7 days (outside default window)
  editions.publishCuratedEdition(owner, { itemIds: [a1], title: "Too old" }, daysAgo(9));

  // 2. Legacy-like edition (overview null -> fallback to item titles)
  const legacy = editions.publishCuratedEdition(owner, { itemIds: [a2, a3], title: "Legacy evening" }, daysAgo(3));
  db.prepare("UPDATE edition_history SET overview = NULL, layout = NULL WHERE user_id = ? AND edition_id = ?").run(owner, legacy.id);

  // 3. Rich edition with overview + layout
  const rich = editions.publishCuratedEdition(
    owner,
    {
      itemIds: [a2, a4],
      title: "Morning Briefing",
      summary: "Summary text",
      overview: [
        { heading: "Climate Accord", segments: [{ text: "Update on " }, { text: "story two", itemId: a2 }] },
        { heading: "Tech Markets", segments: [{ text: "Report on " }, { text: "story four", itemId: a4 }] },
      ],
      layout: {
        version: 1,
        character: "calm",
        blocks: [
          { type: "lead", itemId: a2 },
          { type: "feature", itemId: a4 },
        ],
      },
    },
    daysAgo(1),
  );

  // 4. Active edition (must be excluded from archive list)
  const active = editions.publishCuratedEdition(owner, { itemIds: [a5], title: "Current issue" }, now);

  // Mark a2 as read
  db.prepare("INSERT INTO item_reads (user_id, item_id, read_at) VALUES (?, ?, ?)").run(owner, a2, now.toISOString());

  // Archive list respects days window, excludes active edition, orders newest first, computes readCount & topics
  const list = editions.listEditionArchive(owner, 7, now);
  assert.deepEqual(list.map((entry) => entry.id), [rich.id, legacy.id]);
  assert.equal(list[0].title, "Morning Briefing");
  assert.equal(list[0].itemCount, 2);
  assert.equal(list[0].readCount, 1);
  assert.deepEqual(list[0].topics, ["Climate Accord", "Tech Markets"]);
  assert.equal(list[1].title, "Legacy evening");
  assert.deepEqual(list[1].topics, ["Second story", "Third story"]);
  assert.equal(list.some((entry) => entry.id === active.id), false);

  // Foreign user sees empty archive and null detail
  assert.deepEqual(editions.listEditionArchive(other, 7, now), []);
  assert.equal(editions.getArchivedEdition(other, rich.id), null);

  // Full detail works before deletion
  const fullBefore = editions.getArchivedEdition(owner, rich.id);
  assert.ok(fullBefore);
  assert.deepEqual(fullBefore.itemIds, [a2, a4]);
  assert.ok(fullBefore.overview && fullBefore.overview.length === 2);
  assert.ok(fullBefore.layout);

  // Deleting a4 filters it out, sanitizes overview, and drops invalid layout
  db.prepare("DELETE FROM items WHERE id = ?").run(a4);
  const fullAfter = editions.getArchivedEdition(owner, rich.id);
  assert.ok(fullAfter);
  assert.deepEqual(fullAfter.itemIds, [a2]);
  assert.equal(fullAfter.overview?.length, 1);
  assert.equal(fullAfter.overview?.[0].heading, "Climate Accord");
  assert.equal(fullAfter.layout, null);

  // Deleting all items in an edition returns null
  const allGone = editions.publishCuratedEdition(owner, { itemIds: [makeArticle(feedId, "Ephemeral")], title: "Gone" }, daysAgo(2));
  const goneItemId = allGone.itemIds[0];
  db.prepare("DELETE FROM items WHERE id = ?").run(goneItemId);
  assert.equal(editions.getArchivedEdition(owner, allGone.id), null);
  assert.equal(editions.listEditionArchive(owner, 7, now).some((e) => e.id === allGone.id), false);

  // Lead without image keeps its headline while leadImageUrl falls back to an illustrated article in the same edition
  const unsubFeed = makeFeed(owner);
  const noImageLead = makeArticle(unsubFeed, "Headline without photo", null);
  const illustratedSecond = makeArticle(unsubFeed, "Illustrated follow-up", "https://cdn.archive.test/fallback.jpg");
  const fallbackEdition = editions.publishCuratedEdition(
    owner,
    {
      itemIds: [noImageLead, illustratedSecond],
      title: "Fallback issue",
      layout: {
        version: 1,
        character: "calm",
        blocks: [
          { type: "lead", itemId: noImageLead },
          { type: "feature", itemId: illustratedSecond },
        ],
      },
    },
    daysAgo(1, 2),
  );
  // Rotate active edition away so fallbackEdition is in archive, then unsubscribe from unsubFeed
  editions.publishCuratedEdition(owner, { itemIds: [a5], title: "Current issue 2" }, now);
  const { unsubscribe, removeUnusedFeeds, canAccessItem, findItemForUser } = await import("../src/feeds/repository.js");
  const { canAccessFeed } = await import("../src/feeds/feedIcon.js");
  unsubscribe(owner, unsubFeed);
  removeUnusedFeeds();

  // Archived edition, its items, and its source feed stay intact and accessible after unsubscribe + cleanup (8-day window)
  const afterUnsub = editions.getArchivedEdition(owner, fallbackEdition.id);
  assert.ok(afterUnsub);
  assert.deepEqual(afterUnsub.itemIds, [noImageLead, illustratedSecond]);
  assert.equal(canAccessItem(owner, noImageLead), true);
  assert.ok(findItemForUser(owner, noImageLead));
  assert.equal(canAccessFeed(owner, unsubFeed), true);
  const fallbackEntry = editions.listEditionArchive(owner, 7, now).find((e) => e.id === fallbackEdition.id);
  assert.ok(fallbackEntry);
  assert.equal(fallbackEntry!.leadTitle, "Headline without photo");
  assert.equal(fallbackEntry!.leadItemId, illustratedSecond);

  // Dismissing the current edition must not expose it in the archive immediately
  const dismissedCurrent = editions.publishCuratedEdition(owner, { itemIds: [a5], title: "Dismissed issue" }, now);
  editions.dismissEdition(owner, {}, now);
  assert.equal(editions.listEditionArchive(owner, 7, now).some((e) => e.id === dismissedCurrent.id), false);

  // If an earlier overview block drops because its items were removed, layout is cleared so dossier.topic indices never shift
  const shiftA = makeArticle(feedId, "Shift A");
  const shiftB = makeArticle(feedId, "Shift B");
  const shiftC = makeArticle(feedId, "Shift C");
  const shiftedIssue = editions.publishCuratedEdition(
    owner,
    {
      itemIds: [shiftA, shiftB, shiftC],
      title: "Shifted overview issue",
      overview: [
        { heading: "Topic 1", segments: [{ text: "Story A", itemId: shiftA }] },
        { heading: "Topic 2", segments: [{ text: "Story B", itemId: shiftB }, { text: "Story C", itemId: shiftC }] },
      ],
      layout: {
        version: 1,
        character: "calm",
        blocks: [
          { type: "lead", itemId: shiftA },
          { type: "dossier", topic: 2, itemIds: [shiftB, shiftC] },
        ],
      },
    },
    now,
  );
  editions.publishCuratedEdition(owner, { itemIds: [a5], title: "Current issue 3" }, now);
  db.prepare("DELETE FROM items WHERE id = ?").run(shiftA);
  const shiftedArchive = editions.getArchivedEdition(owner, shiftedIssue.id);
  assert.ok(shiftedArchive);
  assert.equal(shiftedArchive!.overview?.length, 1);
  assert.equal(shiftedArchive!.layout, null, "layout is dropped when overview shrinks so dossier.topic cannot misalign");

  // HTTP contract tests via v1Router
  const app = express();
  app.use(express.json());
  app.use("/api/v1", v1Router);
  const server = app.listen(0);
  const { port } = server.address() as AddressInfo;
  const { token } = createPersonalAccessToken(owner, "Archive test device", "write");
  const base = `http://127.0.0.1:${port}/api/v1`;
  const headers = { Authorization: `Bearer ${token}` };

  try {
    const metaRes = await fetch(`${base}/meta`);
    assert.equal(metaRes.status, 200);
    const meta = (await metaRes.json()) as { features: string[] };
    assert.ok(meta.features.includes("edition.archive"));

    const invalidDaysRes = await fetch(`${base}/edition/archive?days=0`, { headers });
    assert.equal(invalidDaysRes.status, 400);

    const listRes = await fetch(`${base}/edition/archive?days=7&images=proxy`, { headers });
    assert.equal(listRes.status, 200);
    const listBody = (await listRes.json()) as {
      days: number;
      editions: Array<{ id: string; leadTitle: string | null; leadImageUrl: string | null; leadItemId?: unknown }>;
    };
    assert.equal(listBody.days, 7);
    const richEntry = listBody.editions.find((e) => e.id === rich.id);
    assert.ok(richEntry);
    assert.equal(richEntry!.leadTitle, "Second story");
    assert.ok(richEntry!.leadImageUrl && richEntry!.leadImageUrl.includes("/api/v1/items/"));
    assert.equal(richEntry!.leadItemId, undefined);
    assert.ok(listBody.editions.some((e) => e.id === legacy.id));

    const detailRes = await fetch(`${base}/edition/archive/${encodeURIComponent(rich.id)}?images=proxy`, { headers });
    assert.equal(detailRes.status, 200);
    const detailBody = (await detailRes.json()) as { id: string; itemIds: number[]; items: Array<{ id: number }> };
    assert.equal(detailBody.id, rich.id);
    assert.deepEqual(detailBody.itemIds, [a2]);
    assert.deepEqual(detailBody.items.map((i) => i.id), [a2]);

    const missingRes = await fetch(`${base}/edition/archive/does-not-exist`, { headers });
    assert.equal(missingRes.status, 404);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
