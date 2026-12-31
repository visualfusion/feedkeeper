import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanItemTitle, decodeEntities, deriveTitleFromText, plainTitle, stripHtmlTags } from "../src/feeds/text.js";
import { parseFeedBody } from "../src/feeds/feedParser.js";

test("titles lose leftover and double-encoded HTML entities", () => {
  assert.equal(decodeEntities("Meta&#8217;s Muse AI"), "Meta’s Muse AI");
  assert.equal(decodeEntities("&#8216;Xbox is not for sale&#8217; says Microsoft&amp;#8217;s chief"), "‘Xbox is not for sale’ says Microsoft’s chief");
  assert.equal(decodeEntities("&quot;Knight&quot; &amp; Co &#x2014; &hellip;"), "\"Knight\" & Co — …");
  assert.equal(decodeEntities("AT&T and R&D &unknown; stay"), "AT&T and R&D &unknown; stay");
  assert.equal(decodeEntities("Plain title"), "Plain title");
  assert.equal(decodeEntities(null), null);
});

test("stored titles with leftover entities are repaired once", async () => {
  process.env.DATABASE_PATH = ":memory:";
  process.env.SESSION_SECRET = "test-session-secret-at-least-32-characters";
  const { db, runMigrations } = await import("../src/db/index.js");
  const { repairEncodedText } = await import("../src/feeds/repository.js");
  runMigrations();
  const feedId = Number(db.prepare("INSERT INTO feeds (url) VALUES ('https://example.test/feed')").run().lastInsertRowid);
  const insert = db.prepare("INSERT INTO items (feed_id, guid, title, content_snippet) VALUES (?, ?, ?, ?)");
  insert.run(feedId, "a", "Meta&#8217;s AI", "&quot;Quoted&quot;");
  insert.run(feedId, "b", "AT&T earnings", null);
  assert.equal(repairEncodedText(), 1);
  assert.equal(repairEncodedText(), 0);
  assert.deepEqual(db.prepare("SELECT title, content_snippet FROM items ORDER BY guid").all(), [
    { title: "Meta\u2019s AI", content_snippet: "\"Quoted\"" },
    { title: "AT&T earnings", content_snippet: null },
  ]);
  db.close();
});

test("a title from a feed is one trimmed line", () => {
  assert.equal(plainTitle("\n   A List Apart: The Full Feed\t\n  "), "A List Apart: The Full Feed");
  assert.equal(plainTitle("Meta&#8217;s   Muse\nAI"), "Meta’s Muse AI");
  assert.equal(plainTitle("  \n "), undefined);
  assert.equal(plainTitle(null), undefined);
});

test("a title loses the inline markup a feed puts around the search term", () => {
  // Google Alerts sends `&lt;b&gt;FeedKeeper&lt;/b&gt;` in its titles.
  assert.equal(plainTitle("&lt;b&gt;FeedKeeper&lt;/b&gt; vs. Feedly – Die kuratierte RSS-Alternative"), "FeedKeeper vs. Feedly – Die kuratierte RSS-Alternative");
  assert.equal(plainTitle("<b>FeedKeeper</b> and <em>more</em>"), "FeedKeeper and more");
  assert.equal(plainTitle("Line one<br/>line two"), "Line one line two");
  // Not markup: an angle bracket in a real title stays.
  assert.equal(plainTitle("Why a < b matters"), "Why a < b matters");
  assert.equal(plainTitle("Use the <script> tag with care"), "Use the <script> tag with care");
});

test("items without a title derive a clean headline from their text", async () => {
  assert.equal(deriveTitleFromText("First line of a microblog post.\n\nSecond paragraph."), "First line of a microblog post.");
  assert.equal(
    deriveTitleFromText("Morning coffee and planning FeedKeeper 1.2. Feedback from Bluesky reshaped the list and added new features."),
    "Morning coffee and planning FeedKeeper 1.2.",
  );
  assert.equal(deriveTitleFromText("   \n  "), undefined);

  const parsed = await parseFeedBody(`<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel><title>Microblog</title>
      <item>
        <link>https://example.org/p/1</link>
        <description>Short status update without a title tag.&#xA;&#xA;More details follow here.</description>
        <guid>p-1</guid>
      </item>
    </channel></rss>`);
  assert.equal(parsed.items[0]?.title, "Short status update without a title tag.");
  assert.equal(stripHtmlTags("<p>Hello <b>world</b></p>"), "Hello world");
  assert.ok(!stripHtmlTags("<scrip<script>>alert(1)</script>").includes("<script"));
});

test("item titles strip trailing publisher and single category breadcrumb suffixes", () => {
  assert.equal(
    cleanItemTitle("法医学者が明かす“衝撃の実態” | ライフ | 東洋経済オンライン", "東洋経済オンライン"),
    "法医学者が明かす“衝撃の実態”",
  );
  assert.equal(
    cleanItemTitle("Major policy shift announced - Example News", "Example News"),
    "Major policy shift announced",
  );
  // Short titles and non-matching suffixes stay intact.
  assert.equal(cleanItemTitle("Apple - Apple", "Apple"), "Apple - Apple");
  assert.equal(cleanItemTitle("Part 1 | Deep Dive", "Example News"), "Part 1 | Deep Dive");
});

test("stripHtmlTags removes ruby reading annotations without losing base text", () => {
  assert.equal(
    stripHtmlTags("<p><ruby>羽田空港<rt>はねだくうこう</rt></ruby>で<ruby>雪<rp>（</rp><rt>ゆき</rt><rp>）</rp></ruby>が降る</p>"),
    "羽田空港で雪が降る",
  );
});
