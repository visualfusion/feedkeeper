import assert from "node:assert/strict";
import { test } from "node:test";
import {
  atUriToPostUrl,
  isBlueskyFeedUrl,
  isBlueskyPostUrl,
  parseBlueskyFeedPayload,
  parseBlueskyTarget,
  renderBlueskyTextHtml,
  type BskyFeedViewPost,
} from "../src/feeds/bluesky.js";
import { detectFeedKind } from "../src/feeds/feedParser.js";

test("parseBlueskyTarget recognizes profiles, RSS aliases, custom feeds, and lists", () => {
  assert.deepEqual(parseBlueskyTarget("https://bsky.app/profile/visualfusion.de"), {
    kind: "profile",
    actor: "visualfusion.de",
    isRssAlias: false,
  });
  assert.deepEqual(parseBlueskyTarget("https://bsky.app/profile/visualfusion.de/rss"), {
    kind: "profile",
    actor: "visualfusion.de",
    isRssAlias: true,
  });
  assert.deepEqual(parseBlueskyTarget("https://bsky.app/profile/did:plc:abc123/feed/whats-hot"), {
    kind: "feed",
    actor: "did:plc:abc123",
    rkey: "whats-hot",
  });
  assert.deepEqual(parseBlueskyTarget("https://bsky.app/profile/visualfusion.de/lists/3k999"), {
    kind: "list",
    actor: "visualfusion.de",
    rkey: "3k999",
  });
  assert.equal(parseBlueskyTarget("https://bsky.app/profile/visualfusion.de/post/3n3yirzbrjk2o"), null);
  assert.equal(isBlueskyPostUrl("https://bsky.app/profile/visualfusion.de/post/3n3yirzbrjk2o"), true);
  assert.equal(isBlueskyPostUrl("https://bsky.app/profile/visualfusion.de"), false);
  assert.equal(isBlueskyFeedUrl("https://example.org/profile/visualfusion.de"), false);
  assert.equal(
    atUriToPostUrl("at://did:plc:abc/app.bsky.feed.post/3n3yirzbrjk2o", "visualfusion.de"),
    "https://bsky.app/profile/visualfusion.de/post/3n3yirzbrjk2o",
  );
});

test("renderBlueskyTextHtml applies UTF-8 byte-offset facets accurately around multibyte emojis", () => {
  const text = "🇩🇪 Check feedkeeper.cloud #RSS @visualfusion.de";
  const buf = Buffer.from(text, "utf8");
  const linkStart = buf.indexOf("feedkeeper.cloud");
  const linkEnd = linkStart + Buffer.byteLength("feedkeeper.cloud");
  const tagStart = buf.indexOf("#RSS");
  const tagEnd = tagStart + Buffer.byteLength("#RSS");
  const mentionStart = buf.indexOf("@visualfusion.de");
  const mentionEnd = mentionStart + Buffer.byteLength("@visualfusion.de");

  const html = renderBlueskyTextHtml(text, [
    { index: { byteStart: linkStart, byteEnd: linkEnd }, features: [{ $type: "app.bsky.richtext.facet#link", uri: "https://feedkeeper.cloud/en/" }] },
    { index: { byteStart: tagStart, byteEnd: tagEnd }, features: [{ $type: "app.bsky.richtext.facet#tag", tag: "RSS" }] },
    { index: { byteStart: mentionStart, byteEnd: mentionEnd }, features: [{ $type: "app.bsky.richtext.facet#mention", did: "did:plc:2phabsx35suf2x3bn7pjp4pk" }] },
  ]);

  assert.match(html, /🇩🇪 Check <a href="https:\/\/feedkeeper\.cloud\/en\/">feedkeeper\.cloud<\/a>/);
  assert.match(html, /<a href="https:\/\/bsky\.app\/hashtag\/RSS">#RSS<\/a>/);
  assert.match(html, /<a href="https:\/\/bsky\.app\/profile\/did%3Aplc%3A2phabsx35suf2x3bn7pjp4pk">@visualfusion\.de<\/a>/);
});

test("parseBlueskyFeedPayload renders images, link cards, quotes, videos, reposts, and merges self-threads", () => {
  const entries: BskyFeedViewPost[] = [
    {
      post: {
        uri: "at://did:plc:author/app.bsky.feed.post/part2",
        author: { did: "did:plc:author", handle: "visualfusion.de", displayName: "visualfusion" },
        record: {
          text: "Part 2 of the thread with a screenshot.",
          createdAt: "2026-12-06T10:01:00Z",
          reply: {
            root: { uri: "at://did:plc:author/app.bsky.feed.post/part1" },
            parent: { uri: "at://did:plc:author/app.bsky.feed.post/part1" },
          },
        },
        embed: {
          $type: "app.bsky.embed.images#view",
          images: [{ fullsize: "https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:author/img1", thumb: "https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:author/img1", alt: "Mac app screenshot" }],
        },
      },
      reply: {
        root: { uri: "at://did:plc:author/app.bsky.feed.post/part1" },
        parent: { uri: "at://did:plc:author/app.bsky.feed.post/part1" },
      },
    },
    {
      post: {
        uri: "at://did:plc:author/app.bsky.feed.post/part1",
        author: { did: "did:plc:author", handle: "visualfusion.de", displayName: "visualfusion" },
        record: {
          text: "Thread start: how FeedKeeper works.",
          createdAt: "2026-12-06T10:00:00Z",
        },
        embed: {
          $type: "app.bsky.embed.external#view",
          external: {
            uri: "https://feedkeeper.cloud/en/",
            title: "FeedKeeper",
            description: "Native RSS reader",
            thumb: "https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:author/linkthumb",
          },
        },
      },
    },
    {
      post: {
        uri: "at://did:plc:other/app.bsky.feed.post/q1",
        author: { did: "did:plc:other", handle: "reader.bsky.social", displayName: "Reader" },
        record: { text: "Great update!", createdAt: "2026-12-05T09:00:00Z" },
        embed: {
          $type: "app.bsky.embed.record#view",
          record: {
            uri: "at://did:plc:author/app.bsky.feed.post/orig",
            author: { did: "did:plc:author", handle: "visualfusion.de", displayName: "visualfusion" },
            value: { text: "FeedKeeper 1.1.2 is out" },
          },
        },
      },
      reason: {
        $type: "app.bsky.feed.defs#reasonRepost",
        by: { did: "did:plc:author", handle: "visualfusion.de", displayName: "visualfusion" },
      },
    },
    {
      post: {
        uri: "at://did:plc:author/app.bsky.feed.post/vid1",
        author: { did: "did:plc:author", handle: "visualfusion.de", displayName: "visualfusion" },
        record: {
          text: "",
          createdAt: "2026-12-04T09:00:00Z",
          embed: {
            $type: "app.bsky.embed.video",
            video: { $type: "blob", ref: { $link: "bafkreividblob123" }, mimeType: "video/mp4" },
          },
        },
        embed: {
          $type: "app.bsky.embed.video#view",
          cid: "bafkreividblob123",
          playlist: "https://video.cdn.bsky.app/hls/did:plc:author/vid/playlist.m3u8",
          thumbnail: "https://video.cdn.bsky.app/hls/did:plc:author/vid/thumbnail.jpg",
          alt: "Demo clip",
        },
      },
    },
  ];

  const parsed = parseBlueskyFeedPayload(
    {
      title: "visualfusion (@visualfusion.de)",
      description: "Building FeedKeeper",
      link: "https://bsky.app/profile/visualfusion.de",
      avatar: "https://cdn.bsky.app/img/avatar/plain/did:plc:author/avatar",
    },
    entries,
  );

  assert.equal(parsed.title, "visualfusion (@visualfusion.de)");
  assert.equal(parsed.artworkUrl, undefined);
  assert.deepEqual(parsed.icons, [
    "https://bsky.social/xrpc/com.atproto.sync.getBlob?did=did%3Aplc%3Aauthor&cid=avatar",
  ]);
  // Thread parts 1 & 2 merged into 1 article -> 3 items total
  assert.equal(parsed.items.length, 3);

  const threadItem = parsed.items[0];
  assert.equal(threadItem.guid, "at://did:plc:author/app.bsky.feed.post/part1");
  assert.equal(threadItem.title, "Thread start: how FeedKeeper works.");
  assert.match(threadItem.contentHtml ?? "", /Thread start: how FeedKeeper works\./);
  assert.match(threadItem.contentHtml ?? "", /Part 2 of the thread with a screenshot\./);
  assert.match(threadItem.contentHtml ?? "", /<figcaption>Mac app screenshot<\/figcaption>/);
  assert.match(threadItem.contentHtml ?? "", /<strong>FeedKeeper<\/strong>/);

  const repostItem = parsed.items[1];
  assert.match(repostItem.contentHtml ?? "", /<em>Reposted by visualfusion<\/em>/);
  assert.match(repostItem.contentHtml ?? "", /<blockquote>.*FeedKeeper 1\.1\.2 is out.*<\/blockquote>/);

  const videoItem = parsed.items[2];
  assert.equal(videoItem.title, "Demo clip");
  assert.equal(videoItem.imageUrl, "https://video.cdn.bsky.app/hls/did:plc:author/vid/thumbnail.jpg");
  assert.equal(
    videoItem.enclosureUrl,
    "https://bsky.social/xrpc/com.atproto.sync.getBlob?did=did%3Aplc%3Aauthor&cid=bafkreividblob123",
  );
  assert.equal(videoItem.enclosureType, "video/mp4");
  assert.equal(detectFeedKind("https://bsky.app/profile/visualfusion.de/rss", parsed.items), "article");
  assert.equal(detectFeedKind("https://bsky.app/profile/visualfusion.de/rss", [videoItem]), "video");
});
