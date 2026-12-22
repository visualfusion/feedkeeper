import assert from "node:assert/strict";
import test from "node:test";
import { cleanReaderHtml, cleanSnippet } from "../src/feeds/contentNoise.js";
import { parseFeedBody } from "../src/feeds/feedParser.js";
import { platformFeedCandidates } from "../src/feeds/platformFeeds.js";

process.env.DATABASE_PATH ??= ":memory:";
process.env.SESSION_SECRET ??= "test-session-secret-at-least-32-characters";

test("parseFeedBody extracts commentsUrl from RSS <comments>, Atom rel=replies, and JSON Feed comments_url", async () => {
  const rss = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0">
      <channel>
        <title>Hacker News</title>
        <link>https://news.ycombinator.com/</link>
        <item>
          <title>Example Story</title>
          <link>https://example.com/post</link>
          <comments>https://news.ycombinator.com/item?id=12345</comments>
          <description><![CDATA[<a href="https://news.ycombinator.com/item?id=12345">Comments</a>]]></description>
        </item>
      </channel>
    </rss>`;
  const parsedRss = await parseFeedBody(rss);
  assert.equal(parsedRss.items[0]?.commentsUrl, "https://news.ycombinator.com/item?id=12345");

  const atom = `<?xml version="1.0" encoding="UTF-8"?>
    <feed xmlns="http://www.w3.org/2005/Atom">
      <title>Discussion Feed</title>
      <entry>
        <id>urn:entry:1</id>
        <title>Atom Entry</title>
        <link rel="alternate" href="https://example.com/article" />
        <link rel="replies" href="https://news.ycombinator.com/item?id=67890" />
      </entry>
    </feed>`;
  const parsedAtom = await parseFeedBody(atom);
  assert.equal(parsedAtom.items[0]?.commentsUrl, "https://news.ycombinator.com/item?id=67890");

  const jsonFeed = JSON.stringify({
    version: "https://jsonfeed.org/version/1.1",
    title: "JSON Feed",
    items: [
      {
        id: "1",
        title: "JSON Story",
        url: "https://example.com/json",
        comments_url: "https://news.ycombinator.com/item?id=111222",
      },
    ],
  });
  const parsedJson = await parseFeedBody(jsonFeed);
  assert.equal(parsedJson.items[0]?.commentsUrl, "https://news.ycombinator.com/item?id=111222");
});

test("platformFeedCandidates resolves news.ycombinator.com URLs", () => {
  assert.deepEqual(platformFeedCandidates(new URL("https://news.ycombinator.com/")), ["https://news.ycombinator.com/rss"]);
  assert.deepEqual(platformFeedCandidates(new URL("https://news.ycombinator.com/news")), ["https://news.ycombinator.com/rss"]);
  assert.deepEqual(platformFeedCandidates(new URL("https://news.ycombinator.com/newest")), ["https://hnrss.org/newest"]);
  assert.deepEqual(platformFeedCandidates(new URL("https://news.ycombinator.com/best")), ["https://hnrss.org/best"]);
  assert.deepEqual(platformFeedCandidates(new URL("https://news.ycombinator.com/ask")), ["https://hnrss.org/ask"]);
  assert.deepEqual(platformFeedCandidates(new URL("https://news.ycombinator.com/show")), ["https://hnrss.org/show"]);
  assert.deepEqual(platformFeedCandidates(new URL("https://news.ycombinator.com/item?id=123")), []);
});

test("cleanReaderHtml strips HN RSS boilerplate but keeps Ask HN body text", () => {
  const official = `<p><a href="https://news.ycombinator.com/item?id=42">Comments</a></p>`;
  assert.equal(cleanReaderHtml(official, "Story", {}, null, "https://example.com"), "");

  const hnrssMeta = `<p>Ask HN body text goes here.</p><hr><p>Article URL: <a href="https://news.ycombinator.com/item?id=42">https://news.ycombinator.com/item?id=42</a></p><p>Comments URL: <a href="https://news.ycombinator.com/item?id=42">https://news.ycombinator.com/item?id=42</a></p><p>Points: 120</p><p># Comments: 45</p>`;
  const cleaned = cleanReaderHtml(hnrssMeta, "Ask HN: Test", {}, null, "https://news.ycombinator.com/item?id=42");
  assert.match(cleaned, /Ask HN body text goes here\./);
  assert.doesNotMatch(cleaned, /Points: 120/);
  assert.doesNotMatch(cleaned, /Comments URL:/);
});

test("hackerNewsItemId accepts only valid HN item URLs", async () => {
  const { hackerNewsItemId } = await import("../src/feeds/discussions.js");
  assert.equal(hackerNewsItemId("https://news.ycombinator.com/item?id=43210987"), "43210987");
  assert.equal(hackerNewsItemId("https://news.ycombinator.com/item?id=abc"), null);
  assert.equal(hackerNewsItemId("https://example.com/item?id=43210987"), null);
  assert.equal(hackerNewsItemId(null), null);
});

test("parseAlgoliaHackerNewsDiscussion parses nested tree, skips deleted leaves, and sanitizes HTML", async () => {
  const { parseAlgoliaHackerNewsDiscussion } = await import("../src/feeds/discussions.js");
  const payload = JSON.stringify({
    id: 100,
    title: "Ask HN: Favorite editor?",
    author: "pg",
    points: 42,
    created_at: "2026-12-20T10:00:00.000Z",
    text: "<p>Tell me yours.</p><script>alert(1)</script>",
    children: [
      {
        id: 101,
        author: "alice",
        created_at: "2026-12-20T10:05:00.000Z",
        text: '<p>Check <a href="https://example.com" onclick="evil()">this</a></p><pre><code>let x = 1;</code></pre>',
        children: [
          {
            id: 102,
            author: null,
            deleted: true,
            text: null,
            children: [],
          },
          {
            id: 103,
            author: "bob",
            created_at: "2026-12-20T10:06:00.000Z",
            text: "<p>Agreed!</p>",
            children: [],
          },
        ],
      },
      {
        id: 104,
        author: null,
        deleted: true,
        text: null,
        children: [
          {
            id: 105,
            author: "carol",
            created_at: "2026-12-20T10:08:00.000Z",
            text: "<p>Surviving reply</p>",
            children: [],
          },
        ],
      },
    ],
  });

  const result = parseAlgoliaHackerNewsDiscussion(payload, "https://news.ycombinator.com/item?id=100");
  assert.equal(result.provider, "hackernews");
  assert.equal(result.author, "pg");
  assert.equal(result.points, 42);
  assert.equal(result.commentCount, 3);
  assert.equal(result.textHtml, "<p>Tell me yours.</p>");
  assert.equal(result.comments.length, 2);
  assert.equal(result.comments[0]?.id, "101");
  assert.doesNotMatch(result.comments[0]?.textHtml ?? "", /onclick/);
  assert.match(result.comments[0]?.textHtml ?? "", /rel="nofollow noreferrer"/);
  assert.equal(result.comments[0]?.children.length, 1);
  assert.equal(result.comments[0]?.children[0]?.id, "103");
  assert.equal(result.comments[1]?.id, "105");
});

test("cleanSnippet removes HN Comments boilerplate and hnrss metadata lines", () => {
  assert.equal(cleanSnippet("Comments", "Some HN Story"), "");
  assert.equal(cleanSnippet("[comments]", "Some Post"), "");
  assert.equal(
    cleanSnippet("Ask HN body text.\nArticle URL: https://news.ycombinator.com/item?id=1\nComments URL: https://news.ycombinator.com/item?id=1\nPoints: 50\n# Comments: 12", "Ask HN"),
    "Ask HN body text.",
  );
  assert.equal(
    cleanSnippet("10 points by 8lamaster8 1 hour ago | past | favorite | 1 comment This is my fourth month developing MARK.", "Astra"),
    "This is my fourth month developing MARK.",
  );
  assert.equal(
    cleanSnippet("4 points by user20260504 14 minutes ago | past | favorite | discuss0rxjWu Consider applying for YC's Spring 2027 batch!", "Use this string"),
    "0rxjWu",
  );
  assert.equal(
    cleanSnippet("In light of recent changes. Comments URL: https://news.ycombinator.com/item?id=51002983 Points: 389 # Comments: 83", "Canceling Max"),
    "In light of recent changes.",
  );
  assert.equal(
    cleanSnippet("Article URL: https://www.comentr.com/post Comments URL: https://news.ycombinator.com/item?id=51002442 Points: 675 # Comments: 83", "XSS Audit"),
    "",
  );
});
