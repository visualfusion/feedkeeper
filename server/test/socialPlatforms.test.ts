import assert from "node:assert/strict";
import { test } from "node:test";
import { socialFrameTarget, socialPost } from "../src/feeds/content/embeds/social.js";
import { embedTarget } from "../src/feeds/content/embeds/video.js";

const cases = [
  ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "YouTube", "video", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"],
  ["https://youtube.com/watch?v=dQw4w9WgXcQ", "YouTube", "video", "https://youtube.com/watch?v=dQw4w9WgXcQ"],
  ["https://youtu.be/dQw4w9WgXcQ", "YouTube", "video", "https://youtu.be/dQw4w9WgXcQ"],
  ["https://www.youtube.com/shorts/dQw4w9WgXcQ", "YouTube", "video", "https://www.youtube.com/shorts/dQw4w9WgXcQ"],
  ["https://vimeo.com/123456789", "Vimeo", "video", "https://vimeo.com/123456789"],
  ["https://www.dailymotion.com/video/x8abcde", "Dailymotion", "video", "https://www.dailymotion.com/video/x8abcde"],
  ["https://www.flickr.com/photos/example/12345678901", "Flickr", "social", "https://www.flickr.com/photos/example/12345678901"],
  ["https://flic.kr/p/AbCdEf", "Flickr", "social", "https://flic.kr/p/AbCdEf"],
  ["https://www.instagram.com/p/ABC123/", "Instagram", "social", "https://www.instagram.com/p/ABC123/"],
  ["https://m.instagram.com/reel/ABC123/", "Instagram", "social", "https://m.instagram.com/reel/ABC123/"],
  ["https://x.com/example/status/123456789", "X", "social", "https://x.com/example/status/123456789"],
  ["https://x.com/i/status/123456789", "X", "social", "https://x.com/i/status/123456789"],
  ["https://twitter.com/example/status/123456789", "X", "social", "https://twitter.com/example/status/123456789"],
  ["https://mobile.twitter.com/example/status/123456789", "X", "social", "https://mobile.twitter.com/example/status/123456789"],
  ["https://www.tiktok.com/@example/video/123456789", "TikTok", "social", "https://www.tiktok.com/@example/video/123456789"],
  ["https://bsky.app/profile/example.com/post/abc123", "Bluesky", "social", "https://bsky.app/profile/example.com/post/abc123"],
  ["https://www.reddit.com/r/example/comments/abc123/title/", "Reddit", "social", "https://www.reddit.com/r/example/comments/abc123/title/"],
  ["https://www.facebook.com/example/posts/123456789", "Facebook", "social", "https://www.facebook.com/example/posts/123456789"],
  ["https://m.facebook.com/example/posts/123456789", "Facebook", "social", "https://m.facebook.com/example/posts/123456789"],
  ["https://open.spotify.com/track/1234567890123456789012?si=abc", "Spotify", "audio", "https://open.spotify.com/track/1234567890123456789012"],
  ["https://open.spotify.com/playlist/1234567890123456789012?si=abc", "Spotify", "audio", "https://open.spotify.com/playlist/1234567890123456789012"],
  ["https://soundcloud.com/artist/track", "SoundCloud", "audio", "https://soundcloud.com/artist/track"],
  ["https://www.threads.net/@example/post/abc123?xmt=123", "Threads", "social", "https://www.threads.net/@example/post/abc123"],
] as const;

for (const [url, name, kind, expectedUrl] of cases) {
  test(`recognizes ${name} item URL: ${url}`, () => {
    const result = socialPost(url);
    assert.ok(result);
    assert.equal(result.platform.name, name);
    assert.equal(result.platform.kind, kind);
    assert.equal(result.url, expectedUrl);
  });
}

for (const url of [
  "https://www.youtube.com/",
  "https://www.youtube.com/@example",
  "https://www.youtube.com/watch",
  "https://www.youtube.com/playlist",
  "https://vimeo.com/channels/staffpicks",
  "https://www.flickr.com/photos/example/",
  "https://www.instagram.com/example/",
  "https://open.spotify.com/user/example",
  "https://soundcloud.com/artist",
  "https://example.com/post/123",
  "javascript:alert(1)",
]) {
  test(`rejects non-item URL: ${url}`, () => {
    assert.equal(socialPost(url), null);
  });
}

test("normalizes YouTube iframe targets including youtu.be", () => {
  assert.deepEqual(embedTarget("https://www.youtube.com/embed/dQw4w9WgXcQ"), {
    url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    name: "YouTube",
  });
  assert.deepEqual(embedTarget("https://youtu.be/dQw4w9WgXcQ"), {
    url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    name: "YouTube",
  });
});

test("normalizes Vimeo and Dailymotion iframe targets", () => {
  assert.deepEqual(embedTarget("https://player.vimeo.com/video/123456789"), {
    url: "https://vimeo.com/123456789",
    name: "Vimeo",
  });
  assert.deepEqual(embedTarget("https://www.dailymotion.com/embed/video/x8abcde"), {
    url: "https://www.dailymotion.com/video/x8abcde",
    name: "Dailymotion",
  });
  assert.equal(embedTarget("https://player.vimeo.com/video/not-a-number"), null);
});

test("recognizes Apple Podcasts and Spotify video embed iframes as audio cards", async () => {
  const { socialFrameTarget } = await import("../src/feeds/content/embeds/social.js");
  assert.deepEqual(
    socialFrameTarget("https://embed.podcasts.apple.com/us/podcast/show-name/id563933198?i=1000810183100&theme=auto&size=large"),
    {
      platform: { name: "Apple Podcasts", host: /podcasts\.apple\.com$/i, post: /.*/, kind: "audio" },
      url: "https://podcasts.apple.com/us/podcast/show-name/id563933198?i=1000810183100",
    },
  );
  const spotify = socialFrameTarget("https://open.spotify.com/embed/episode/1dnK3EohryQFpXDQR4Xb6J/video?si=abc&utm_source=oembed");
  assert.ok(spotify);
  assert.equal(spotify.platform.name, "Spotify");
  assert.equal(spotify.platform.kind, "audio");
  assert.equal(spotify.url, "https://open.spotify.com/episode/1dnK3EohryQFpXDQR4Xb6J");
});

test("Mastodon and Bluesky thread grouping terminates cleanly on cyclic self-replies", async () => {
  const { parseMastodonFeedPayload } = await import("../src/feeds/mastodon.js");
  const { parseBlueskyFeedPayload } = await import("../src/feeds/bluesky.js");

  const account = { id: "acc-1", username: "alice", acct: "alice", display_name: "Alice" };
  const masto = parseMastodonFeedPayload(
    { title: "Alice", link: "https://mastodon.example/@alice" },
    [
      { id: "1", created_at: "2026-01-01T00:00:00Z", content: "<p>First</p>", in_reply_to_id: "2", in_reply_to_account_id: "acc-1", account },
      { id: "2", created_at: "2026-01-01T00:01:00Z", content: "<p>Second</p>", in_reply_to_id: "1", in_reply_to_account_id: "acc-1", account },
    ] as any,
    { host: "mastodon.example", profileAccountId: "acc-1" },
  );
  assert.ok(masto.items.length >= 1);

  const author = { did: "did:plc:alice", handle: "alice.bsky.social", displayName: "Alice" };
  const bsky = parseBlueskyFeedPayload(
    { title: "Alice", link: "https://bsky.app/profile/alice.bsky.social" },
    [
      {
        post: { uri: "at://did:plc:alice/app.bsky.feed.post/a", cid: "c1", author, record: { text: "A", createdAt: "2026-01-01T00:00:00Z" } },
        reply: { parent: { uri: "at://did:plc:alice/app.bsky.feed.post/b" } },
      },
      {
        post: { uri: "at://did:plc:alice/app.bsky.feed.post/b", cid: "c2", author, record: { text: "B", createdAt: "2026-01-01T00:01:00Z" } },
        reply: { parent: { uri: "at://did:plc:alice/app.bsky.feed.post/a" } },
      },
    ] as any,
  );
  assert.ok(bsky.items.length >= 1);
});

test("converts Deezer embed widget iframes to canonical audio links", () => {
  const playlist = socialFrameTarget("https://widget.deezer.com/widget/dark/playlist/16134925543");
  assert.equal(playlist?.platform.name, "Deezer");
  assert.equal(playlist?.platform.kind, "audio");
  assert.equal(playlist?.url, "https://www.deezer.com/playlist/16134925543");

  const album = socialFrameTarget("https://widget.deezer.com/widget/auto/album/987654");
  assert.equal(album?.url, "https://www.deezer.com/album/987654");
});
