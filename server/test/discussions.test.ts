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

test("lobstersItemId, lemmyPostTarget and discussionProviderForItem resolve safely", async () => {
  const { discussionProviderForItem, lemmyPostTarget, lobstersItemId } = await import("../src/feeds/discussions.js");
  assert.equal(lobstersItemId("https://lobste.rs/s/y8xygr"), "y8xygr");
  assert.equal(lobstersItemId("https://lobste.rs/s/Y8XYGR/some_slug"), "y8xygr");
  assert.equal(lobstersItemId("https://example.org/s/y8xygr"), null);
  assert.equal(lobstersItemId("https://lobste.rs/t/rust"), null);

  assert.deepEqual(
    lemmyPostTarget("https://lemmy.world/post/56520789", "https://lemmy.world/feeds/c/technology.xml?sort=Active"),
    { origin: "https://lemmy.world", postId: "56520789", canonicalUrl: "https://lemmy.world/post/56520789" },
  );
  assert.equal(lemmyPostTarget("https://other.example/post/123", "https://lemmy.world/feeds/c/technology.xml"), null);
  assert.equal(lemmyPostTarget("https://blog.example/post/123", "https://blog.example/rss.xml"), null);

  assert.equal(discussionProviderForItem({ comments_url: "https://news.ycombinator.com/item?id=42", feed_url: "https://news.ycombinator.com/rss" }), "hackernews");
  assert.equal(discussionProviderForItem({ comments_url: "https://lobste.rs/s/y8xygr/title", feed_url: "https://lobste.rs/rss" }), "lobsters");
  assert.equal(discussionProviderForItem({ comments_url: "https://lemmy.world/post/56520789", feed_url: "https://lemmy.world/feeds/c/technology.xml" }), "lemmy");
  assert.equal(discussionProviderForItem({ comments_url: "https://blog.example/post/123", feed_url: "https://blog.example/rss.xml" }), null);
});

test("parseLobstersDiscussion builds nested tree, lifts replies past deleted nodes, and sanitizes HTML", async () => {
  const { parseLobstersDiscussion } = await import("../src/feeds/discussions.js");
  const payload = JSON.stringify({
    title: "Agents Don't Hallucinate",
    submitter_user: "mitsuhiko",
    score: 14,
    created_at: "2027-01-01T09:22:21.831-06:00",
    description: '<p>Story note.</p><script>evil()</script>',
    comments: [
      { short_id: "c1", parent_comment: null, commenting_user: "alice", created_at: "2027-01-01T10:00:00Z", comment: '<p>First <a href="https://example.org" onclick="x()">link</a></p>' },
      { short_id: "c2", parent_comment: "c1", commenting_user: null, is_deleted: true, comment: "<p>Deleted</p>" },
      { short_id: "c3", parent_comment: "c2", commenting_user: "bob", created_at: "2027-01-01T10:05:00Z", comment: "<p>Reply to deleted</p>" },
    ],
  });
  const parsed = parseLobstersDiscussion(payload, "https://lobste.rs/s/y8xygr");
  assert.equal(parsed.provider, "lobsters");
  assert.equal(parsed.author, "mitsuhiko");
  assert.equal(parsed.points, 14);
  assert.equal(parsed.commentCount, 2);
  assert.equal(parsed.textHtml, "<p>Story note.</p>");
  assert.equal(parsed.comments.length, 1);
  assert.equal(parsed.comments[0]?.children[0]?.id, "c3");
  assert.doesNotMatch(parsed.comments[0]?.textHtml ?? "", /onclick/);
});

test("parseLemmyDiscussion converts markdown, builds path tree, and omits removed leaves", async () => {
  const { parseLemmyDiscussion } = await import("../src/feeds/discussions.js");
  const postPayload = JSON.stringify({
    post_view: {
      post: { name: "Test Post", body: "Intro with **bold** text", published: "2027-01-01T12:00:00Z" },
      creator: { name: "op" },
      counts: { score: 29 },
    },
  });
  const commentsPayload = JSON.stringify({
    comments: [
      { comment: { id: 10, path: "0.10", content: "> Quoted line\n\nSee [docs](https://example.org) and `code`.\n\n```js\nconst a = <1>;\n```", published: "2027-01-01T12:05:00Z", deleted: false, removed: false }, creator: { name: "alice" } },
      { comment: { id: 11, path: "0.10.11", content: "Nested **reply**", published: "2027-01-01T12:06:00Z", deleted: false, removed: false }, creator: { name: "bob" } },
      { comment: { id: 12, path: "0.12", content: "secret", published: "2027-01-01T12:07:00Z", deleted: false, removed: true }, creator: { name: "mod" } },
    ],
  });
  const parsed = parseLemmyDiscussion(postPayload, commentsPayload, "https://lemmy.world/post/1");
  assert.equal(parsed.provider, "lemmy");
  assert.equal(parsed.points, 29);
  assert.equal(parsed.commentCount, 2);
  assert.match(parsed.textHtml ?? "", /<strong>bold<\/strong>/);
  assert.match(parsed.comments[0]?.textHtml ?? "", /<blockquote>/);
  assert.match(parsed.comments[0]?.textHtml ?? "", /<code>code<\/code>/);
  assert.match(parsed.comments[0]?.textHtml ?? "", /<pre><code>const a = &lt;1&gt;;<\/code><\/pre>/);
  assert.equal(parsed.comments[0]?.children[0]?.id, "11");
});

test("parseFeedBody unwraps Lemmy text/html enclosure as link while keeping commentsUrl", async () => {
  const lemmyRss = `<?xml version="1.0" encoding="utf-8"?>
    <rss version="2.0"><channel><title>Lemmy</title>
      <item>
        <title>External Story</title>
        <link>https://lemmy.world/post/56520789</link>
        <comments>https://lemmy.world/post/56520789</comments>
        <enclosure url="https://soatok.blog/post" length="0" type="text/html; charset=utf-8"/>
      </item>
      <item>
        <title>Text Post</title>
        <link>https://lemmy.world/post/56243146</link>
        <comments>https://lemmy.world/post/56243146</comments>
      </item>
    </channel></rss>`;
  const parsed = await parseFeedBody(lemmyRss);
  assert.equal(parsed.items[0]?.link, "https://soatok.blog/post");
  assert.equal(parsed.items[0]?.commentsUrl, "https://lemmy.world/post/56520789");
  assert.equal(parsed.items[1]?.link, "https://lemmy.world/post/56243146");
  assert.equal(parsed.items[1]?.commentsUrl, "https://lemmy.world/post/56243146");
});

test("loadItemDiscussion loads Lemmy threads from the feed origin and serializeItem exposes discussionProvider", async () => {
  const { createServer } = await import("node:http");
  const server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    if (req.url === "/api/v3/post?id=777") {
      return res.end(JSON.stringify({ post_view: { post: { name: "Lemmy Story", published: "2027-01-01T10:00:00Z" }, creator: { name: "op" }, counts: { score: 8 } } }));
    }
    if (req.url?.startsWith("/api/v3/comment/list?post_id=777")) {
      return res.end(JSON.stringify({ comments: [{ comment: { id: 1, path: "0.1", content: "Hello Lemmy", published: "2027-01-01T10:05:00Z" }, creator: { name: "alice" } }] }));
    }
    res.writeHead(404).end("{}");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const origin = `http://127.0.0.1:${port}`;
  const prevAllow = process.env.ALLOW_PRIVATE_FEEDS;
  process.env.ALLOW_PRIVATE_FEEDS = "true";
  try {
    const { db, runMigrations } = await import("../src/db/index.js");
    const { loadItemDiscussion } = await import("../src/feeds/discussions.js");
    const { serializeItem } = await import("../src/api/v1/serialize.js");
    const { findItemForUser } = await import("../src/feeds/repository.js");
    runMigrations();
    const userId = Number(db.prepare("INSERT INTO users (email, password_hash, display_name) VALUES ('lemmy@example.test', 'x', 'L')").run().lastInsertRowid);
    const feedId = Number(db.prepare("INSERT INTO feeds (url, title, site_url) VALUES (?, 'Lemmy Tech', ?)").run(`${origin}/feeds/c/tech.xml?sort=Active`, `${origin}/c/tech`).lastInsertRowid);
    db.prepare("INSERT INTO subscriptions (user_id, feed_id) VALUES (?, ?)").run(userId, feedId);
    const itemId = Number(db.prepare("INSERT INTO items (feed_id, guid, title, link, comments_url) VALUES (?, 'l1', 'Lemmy Story', 'https://example.org/article', ?)").run(feedId, `${origin}/post/777`).lastInsertRowid);

    const row = findItemForUser(userId, itemId)!;
    assert.equal(serializeItem(row, new Map(), false).discussionProvider, "lemmy");

    const result = await loadItemDiscussion(userId, itemId);
    assert.equal(result.status, "ok");
    if (result.status === "ok") {
      assert.equal(result.discussion.provider, "lemmy");
      assert.equal(result.discussion.commentCount, 1);
      assert.equal(result.discussion.comments[0]?.textHtml, "<p>Hello Lemmy</p>");
    }
  } finally {
    if (prevAllow === undefined) delete process.env.ALLOW_PRIVATE_FEEDS;
    else process.env.ALLOW_PRIVATE_FEEDS = prevAllow;
    server.close();
  }
});
