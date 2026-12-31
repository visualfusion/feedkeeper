import assert from "node:assert/strict";
import { test } from "node:test";
import { parseFeedBody } from "../src/feeds/feedParser.js";

test("GitHub Atom feeds ignore small author avatars and keep real release screenshots", async () => {
  const releasesAtom = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/" xml:lang="en-US">
  <title>Release notes from feedkeeper</title>
  <entry>
    <id>tag:github.com,2008:Repository/1/v0.42.4</id>
    <link rel="alternate" type="text/html" href="https://github.com/visualfusion/feedkeeper/releases/tag/v0.42.4"/>
    <title>FeedKeeper 0.42.4</title>
    <content type="html">&lt;p&gt;This maintenance release makes feed errors easier to understand.&lt;/p&gt;</content>
    <author><name>visualfusion</name></author>
    <media:thumbnail height="30" width="30" url="https://avatars.githubusercontent.com/u/1937591?s=60&amp;v=4"/>
  </entry>
  <entry>
    <id>tag:github.com,2008:Repository/1/v0.43.0</id>
    <link rel="alternate" type="text/html" href="https://github.com/visualfusion/feedkeeper/releases/tag/v0.43.0"/>
    <title>FeedKeeper 0.43.0</title>
    <content type="html">&lt;p&gt;Release with screenshot:&lt;/p&gt;&lt;p&gt;&lt;img src="https://user-images.githubusercontent.com/1937591/screenshot.png" alt="Screenshot"&gt;&lt;/p&gt;</content>
    <author><name>visualfusion</name></author>
    <media:thumbnail height="30" width="30" url="https://avatars.githubusercontent.com/u/1937591?s=60&amp;v=4"/>
  </entry>
</feed>`;

  const parsedReleases = await parseFeedBody(releasesAtom);
  assert.equal(parsedReleases.items.length, 2);
  assert.equal(parsedReleases.items[0]!.imageUrl, null);
  assert.equal(parsedReleases.items[1]!.imageUrl, "https://user-images.githubusercontent.com/1937591/screenshot.png");

  const activityAtom = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/" xml:lang="en-US">
  <title>GitHub Public Timeline Feed</title>
  <entry>
    <id>tag:github.com,2008:issue_closed/1</id>
    <link type="text/html" rel="alternate" href="https://github.com/visualfusion/feedkeeper/issues/13"/>
    <title>visualfusion closed an issue</title>
    <media:thumbnail height="30" width="30" url="https://avatars.githubusercontent.com/u/1937591?s=30&amp;v=4"/>
    <content type="html">&lt;div&gt;&lt;img class="avatar avatar-user" src="https://avatars.githubusercontent.com/u/1937591?s=64&amp;amp;v=4" width="32" height="32"&gt;&lt;img src="https://example.org/badge.png" width="16" height="16" class="icon"&gt;&lt;/div&gt;</content>
  </entry>
</feed>`;

  const parsedActivity = await parseFeedBody(activityAtom);
  assert.equal(parsedActivity.items[0]!.imageUrl, null);
});

test("extractXmlImageUrl preserves regular thumbnails and skips tiny icons", async () => {
  const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>Example News</title>
    <item>
      <guid>item-1</guid>
      <title>Publisher thumbnail</title>
      <link>https://example.test/story-1</link>
      <media:thumbnail url="https://example.test/thumb__wide__148" width="148" height="100"/>
    </item>
    <item>
      <guid>item-2</guid>
      <title>Small icon thumbnail followed by real image</title>
      <link>https://example.test/story-2</link>
      <media:thumbnail url="https://example.test/avatar.png" width="48" height="48"/>
      <description>&lt;p&gt;&lt;img src="https://example.test/icon.png" width="24" height="24"&gt;&lt;img src="https://example.test/photo.jpg" width="800" height="600"&gt;&lt;/p&gt;</description>
    </item>
  </channel>
</rss>`;

  const parsed = await parseFeedBody(rss);
  assert.equal(parsed.items[0]!.imageUrl, "https://example.test/thumb__wide__148");
  assert.equal(parsed.items[1]!.imageUrl, "https://example.test/photo.jpg");
});

test("migration 0046 clears stored GitHub avatar hero URLs and bumps content revision", async () => {
  process.env.DATABASE_PATH = ":memory:";
  process.env.SESSION_SECRET = "test-session-secret-at-least-32-characters";
  const { db, runMigrations } = await import("../src/db/index.js");
  runMigrations();

  const feedId = Number(db.prepare("INSERT INTO feeds (url, title) VALUES ('https://github.com/visualfusion/feedkeeper/releases.atom', 'Releases')").run().lastInsertRowid);
  db.prepare("INSERT INTO items (feed_id, guid, title, image_url) VALUES (?, 'g1', 'Release 1', 'https://avatars.githubusercontent.com/u/1937591?s=60&v=4')").run(feedId);
  db.prepare("INSERT INTO items (feed_id, guid, title, image_url) VALUES (?, 'g2', 'Release 2', 'https://user-images.githubusercontent.com/1937591/screenshot.png')").run(feedId);

  const { readFileSync } = await import("node:fs");
  const sql = readFileSync(new URL("../src/db/migrations/0046_drop_avatar_hero_images.sql", import.meta.url), "utf8");
  db.exec(sql);

  const g1 = db.prepare<[number], { image_url: string | null; content_revision: number }>("SELECT image_url, content_revision FROM items WHERE feed_id = ? AND guid = 'g1'").get(feedId)!;
  const g2 = db.prepare<[number], { image_url: string | null; content_revision: number }>("SELECT image_url, content_revision FROM items WHERE feed_id = ? AND guid = 'g2'").get(feedId)!;
  assert.equal(g1.image_url, null);
  assert.equal(g1.content_revision, 2);
  assert.equal(g2.image_url, "https://user-images.githubusercontent.com/1937591/screenshot.png");
  assert.equal(g2.content_revision, 1);
});

test("extracts media:thumbnail from media:group in YouTube Atom feeds", async () => {
  const youtubeAtom = `<?xml version="1.0" encoding="UTF-8"?>
  <feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
    <title>Abroad in Japan</title>
    <entry>
      <id>yt:video:abc123def45</id>
      <title>We Drove to Japan's 1960's Hot Spring Town</title>
      <link rel="alternate" href="https://www.youtube.com/watch?v=abc123def45"/>
      <published>2026-11-05T17:17:00+00:00</published>
      <media:group>
        <media:thumbnail url="https://i1.ytimg.com/vi/abc123def45/hqdefault.jpg" width="480" height="360"/>
      </media:group>
    </entry>
  </feed>`;
  const parsed = await parseFeedBody(youtubeAtom);
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0]!.imageUrl, "https://i1.ytimg.com/vi/abc123def45/hqdefault.jpg");
});

test("handles valid px dimensions and pathological whitespace without ReDoS", async () => {
  const pathologicalWidth = `0${" ".repeat(50_000)}!`;
  const atom = `<?xml version="1.0" encoding="UTF-8"?>
  <feed xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
    <title>Dimensions</title>
    <entry>
      <id>dim-1</id>
      <title>Valid px suffix</title>
      <link rel="alternate" href="https://example.com/1"/>
      <media:thumbnail url="https://example.com/small.jpg" width="16 px" height="16px"/>
    </entry>
    <entry>
      <id>dim-2</id>
      <title>Pathological width</title>
      <link rel="alternate" href="https://example.com/2"/>
      <media:thumbnail url="https://example.com/ok.jpg" width="${pathologicalWidth}" height="360px"/>
    </entry>
  </feed>`;
  const startedAt = Date.now();
  const parsed = await parseFeedBody(atom);
  const elapsedMs = Date.now() - startedAt;
  assert.ok(elapsedMs < 200, `Expected fast parse, took ${elapsedMs}ms`);
  assert.equal(parsed.items[0]!.imageUrl, null);
  assert.equal(parsed.items[1]!.imageUrl, "https://example.com/ok.jpg");
});

test("extractXmlImageUrl picks the largest media:content and media:thumbnail variant", async () => {
  const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>The Guardian</title>
    <item>
      <guid>gu-1</guid>
      <title>Ascending media:content variants</title>
      <link>https://example.test/gu-1</link>
      <media:content width="140" url="https://i.guim.co.uk/img/140.jpg?width=140"/>
      <media:content width="460" url="https://i.guim.co.uk/img/460.jpg?width=460"/>
      <media:content width="700" url="https://i.guim.co.uk/img/700.jpg?width=700"/>
    </item>
    <item>
      <guid>gu-2</guid>
      <title>Ascending media:thumbnail variants</title>
      <link>https://example.test/gu-2</link>
      <media:thumbnail width="160" url="https://example.test/thumb-160.jpg"/>
      <media:thumbnail width="640" url="https://example.test/thumb-640.jpg"/>
    </item>
  </channel>
</rss>`;

  const parsed = await parseFeedBody(rss);
  assert.equal(parsed.items[0]!.imageUrl, "https://i.guim.co.uk/img/700.jpg?width=700");
  assert.equal(parsed.items[1]!.imageUrl, "https://example.test/thumb-640.jpg");
});

test("normalizeSameHostHttps upgrades http links and images on hosts known to serve https", async () => {
  const { normalizeSameHostHttps } = await import("../src/feeds/feedParser.js");
  const normalized = normalizeSameHostHttps(
    {
      mimeType: "application/rss+xml",
      title: "Podcast",
      description: undefined,
      link: "http://podcast.example.test",
      icons: [],
      logos: [],
      items: [
        {
          guid: "ep-1",
          title: "Episode 1",
          link: "http://podcast.example.test/ep-1",
          contentSnippet: "Notes",
          contentHtml: '<p><img src="http://podcast.example.test/cover.png" srcset="http://podcast.example.test/cover_600.png 1x, http://podcast.example.test/cover_1200.png 2x"><a href="http://other.example.test/ref">Ref</a></p>',
          publishedAt: undefined,
          imageUrl: "http://podcast.example.test/hero.png",
          authors: [],
          enclosureUrl: "http://podcast.example.test/ep-1.mp3",
          enclosureType: "audio/mpeg",
          enclosureDurationSeconds: 120,
          chaptersUrl: "http://podcast.example.test/ep-1.json",
          commentsUrl: null,
        },
      ],
    },
    "https://feeds.example.test/podcast",
    "https://podcast.example.test",
  );
  assert.equal(normalized.link, "https://podcast.example.test/");
  const item = normalized.items[0]!;
  assert.equal(item.link, "https://podcast.example.test/ep-1");
  assert.equal(item.imageUrl, "https://podcast.example.test/hero.png");
  assert.equal(item.enclosureUrl, "https://podcast.example.test/ep-1.mp3");
  assert.equal(item.chaptersUrl, "https://podcast.example.test/ep-1.json");
  assert.match(item.contentHtml ?? "", /src="https:\/\/podcast\.example\.test\/cover\.png"/);
  assert.match(item.contentHtml ?? "", /srcset="https:\/\/podcast\.example\.test\/cover_600\.png 1x, https:\/\/podcast\.example\.test\/cover_1200\.png 2x"/);
  assert.match(item.contentHtml ?? "", /href="http:\/\/other\.example\.test\/ref"/);
});

test("JSON feed strips HTML tags from fallback contentSnippet", async () => {
  const body = JSON.stringify({
    version: "https://jsonfeed.org/version/1.1",
    title: "Linkblog",
    home_page_url: "https://example.test/",
    items: [
      {
        id: "1",
        url: "https://example.test/1",
        title: "Post",
        content_html: '<p>Hello <a href="https://other.test">world</a>!</p><blockquote><p>Quoted text.</p></blockquote>',
      },
    ],
  });
  const parsed = await parseFeedBody(body);
  assert.equal(parsed.items[0]?.contentSnippet, "Hello world! Quoted text.");
  assert.match(parsed.items[0]?.contentHtml ?? "", /<p>Hello/);
});

test("Atom summary comic image preserves image and title caption as figcaption", async () => {
  const atom = `<?xml version="1.0" encoding="utf-8"?>
  <feed xmlns="http://www.w3.org/2005/Atom">
    <title>Comics</title>
    <entry>
      <title>Full Control</title>
      <link href="https://comics.example.test/1/" rel="alternate"/>
      <id>https://comics.example.test/1/</id>
      <summary type="html">&lt;img src="https://comics.example.test/1.png" title="Unfortunately, the correlation was exactly zero in the lab." alt="Comic"/&gt;</summary>
    </entry>
  </feed>`;
  const parsed = await parseFeedBody(atom);
  const item = parsed.items[0]!;
  assert.equal(item.imageUrl, "https://comics.example.test/1.png");
  assert.match(item.contentHtml ?? "", /<figure><img src="https:\/\/comics\.example\.test\/1\.png"[^>]*><figcaption>Unfortunately, the correlation was exactly zero in the lab\.<\/figcaption><\/figure>/);
  assert.equal(item.contentSnippet, "Unfortunately, the correlation was exactly zero in the lab.");
});

test("MediaRSS nested thumbnail inside media:content is extracted and Vimeo feeds are detected as video", async () => {
  const { detectFeedKind } = await import("../src/feeds/feedParser.js");
  const rss = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
    <channel>
      <title>Vimeo Staff Picks</title>
      <link>https://vimeo.com/channels/staffpicks/videos</link>
      <item>
        <title>Short Film</title>
        <link>https://vimeo.com/channels/staffpicks/123456789</link>
        <description>A short film about clouds.</description>
        <media:content medium="video" duration="120">
          <media:thumbnail height="540" width="960" url="https://i.vimeocdn.com/video/123456_960.jpg"/>
        </media:content>
      </item>
    </channel>
  </rss>`;
  const parsed = await parseFeedBody(rss);
  assert.equal(parsed.items[0]?.imageUrl, "https://i.vimeocdn.com/video/123456_960.jpg");
  assert.equal(detectFeedKind("https://vimeo.com/channels/staffpicks/videos/rss", parsed.items), "video");
});

test("isAvatarImageUrl skips Gravatar avatars and ruby annotations are stripped only from snippet", async () => {
  const { isAvatarImageUrl } = await import("../src/feeds/feedParser.js");
  assert.equal(isAvatarImageUrl("https://1.gravatar.com/avatar/d7f0e4a4?s=96&d=identicon&r=PG"), true);
  assert.equal(isAvatarImageUrl("https://secure.gravatar.com/avatar/abc123?s=128"), true);
  assert.equal(isAvatarImageUrl("https://example.test/images/avatar-story.jpg"), false);

  const rss = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0"><channel><title>Easy JP</title>
    <item>
      <title>テスト記事</title>
      <link>https://example.test/story/1</link>
      <description><![CDATA[<p><ruby>羽田空港<rt>はねだくうこう</rt></ruby>で<ruby>訓練<rt>くんれん</rt></ruby>がありました。</p>]]></description>
    </item>
  </channel></rss>`;
  const parsed = await parseFeedBody(rss);
  const item = parsed.items[0]!;
  assert.equal(item.contentSnippet, "羽田空港で訓練がありました。");
  assert.match(item.contentHtml ?? "", /<ruby>羽田空港<rt>はねだくうこう<\/rt><\/ruby>/);
});
