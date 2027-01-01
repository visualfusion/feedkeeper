import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applePodcastCountry,
  applePodcastId,
  canonicalPlatformFeedUrl,
  fediverseFeedCandidate,
  feedUrlFromAppleLookup,
  forgejoFeedFromHtml,
  gitlabFeedFromHtml,
  htmlPlatformFeedCandidates,
  lemmyFeedFromHtml,
  peerTubeFeedFromHtml,
  platformFeedCandidates,
  unsupportedPlatformReason,
  youtubeChannelFeedFromHtml,
} from "../src/feeds/platformFeeds.js";

const candidates = (address: string) => platformFeedCandidates(new URL(address));

test("platform pages lead to their feed address", () => {
  // Reddit discontinued public RSS feeds and blocks server scraping.
  assert.deepEqual(candidates("https://www.reddit.com/r/apple"), []);
  assert.deepEqual(candidates("https://old.reddit.com/r/swift/top/?t=week"), []);
  assert.deepEqual(candidates("https://reddit.com/user/spez"), []);
  assert.deepEqual(candidates("https://reddit.com/"), []);

  assert.deepEqual(candidates("https://medium.com/@kentcdodds"), ["https://medium.com/feed/@kentcdodds"]);
  assert.deepEqual(candidates("https://medium.com/swlh/some-article-1234"), ["https://medium.com/feed/swlh"]);
  assert.deepEqual(candidates("https://medium.com/tag/swift"), []);
  assert.deepEqual(candidates("https://medium.com/"), []);

  assert.deepEqual(candidates("https://www.youtube.com/playlist?list=PLrEnWoR732-BHrPp_Pm8_VleD68f9s14-"), ["https://www.youtube.com/feeds/videos.xml?playlist_id=PLrEnWoR732-BHrPp_Pm8_VleD68f9s14-"]);
  assert.deepEqual(candidates("https://www.youtube.com/playlist?list=x<script>"), []);
  assert.deepEqual(candidates("https://www.youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw"), ["https://www.youtube.com/feeds/videos.xml?channel_id=UC_x5XG1OV2P6uZZ5FSM9Ttw"]);
  assert.deepEqual(candidates("https://www.youtube.com/channel/invalid"), []);

  assert.deepEqual(candidates("https://bsky.app/profile/bsky.app"), ["https://bsky.app/profile/bsky.app/rss"]);
  assert.deepEqual(candidates("https://bsky.app/profile/did:plc:z72i7hdynmk6r22z27h6tvur/post/3k"), ["https://bsky.app/profile/did:plc:z72i7hdynmk6r22z27h6tvur/rss"]);
  assert.deepEqual(candidates("https://bsky.app/profile/visualfusion.de/feed/aaabbb"), ["https://bsky.app/profile/visualfusion.de/feed/aaabbb"]);
  assert.deepEqual(candidates("https://bsky.app/profile/visualfusion.de/lists/3klist"), ["https://bsky.app/profile/visualfusion.de/lists/3klist"]);
  assert.deepEqual(candidates("https://bsky.app/"), []);

  assert.deepEqual(candidates("https://github.com/visualfusion/feedkeeper"), ["https://github.com/visualfusion/feedkeeper/releases.atom"]);
  assert.deepEqual(candidates("https://github.com/visualfusion/feedkeeper/commits/main"), ["https://github.com/visualfusion/feedkeeper/commits.atom"]);
  assert.deepEqual(candidates("https://github.com/visualfusion"), ["https://github.com/visualfusion.atom"]);
  assert.deepEqual(candidates("https://github.com/explore"), []);

  assert.deepEqual(candidates("https://substack.com/@platformer"), ["https://platformer.substack.com/feed"]);
  assert.deepEqual(candidates("https://platformer.substack.com/p/some-post"), ["https://platformer.substack.com/feed"]);
  assert.deepEqual(candidates("https://substack.com/"), []);

  assert.deepEqual(candidates("https://codeberg.org/forgejo/forgejo"), ["https://codeberg.org/forgejo/forgejo/releases.rss"]);

  assert.deepEqual(candidates("https://example.org/r/apple"), []);
});

test("GitLab.com project and release pages keep the whole namespace", () => {
  assert.deepEqual(candidates("https://gitlab.com/gitlab-org/gitlab"), ["https://gitlab.com/gitlab-org/gitlab/-/releases.atom"]);
  assert.deepEqual(candidates("https://gitlab.com/team/tools/reader.v2/-/releases/?page=2#latest"), [
    "https://gitlab.com/team/tools/reader.v2/-/releases.atom",
  ]);
  for (const path of [
    "team", "users/sign_in", "explore/projects", "groups/team", "team/new", "team//repo", "team/a%2Fb",
    "team/repo.atom", "team/repo/-/releases.atom", "team/repo/-/issues/5", "team/repo/tree/main",
  ]) {
    assert.deepEqual(candidates(`https://gitlab.com/${path}`), [], path);
  }
  assert.deepEqual(candidates("https://gitlab.example.org/team/repo"), []);
  assert.deepEqual(candidates("https://old.gitlab.com/team/repo"), []);
});

test("DEV profiles and tags exclude site pages, articles and direct feeds", () => {
  assert.deepEqual(candidates("https://dev.to/reader_42/?ref=home"), ["https://dev.to/feed/reader_42"]);
  assert.deepEqual(candidates("https://dev.to/t/webdev"), ["https://dev.to/feed/tag/webdev"]);
  assert.deepEqual(candidates("https://dev.to/t/TypeScript/?ref=nav"), ["https://dev.to/feed/tag/typescript"]);
  for (const path of ["", "feed", "feed/reader", "feed/tag/webdev", "search", "Tags", "t/", "t/webdev/top", "t/a-b", "t/bad%2Ftag", "pod", "security", "reader/an-article", "bad%2Fname", "a.b"]) {
    assert.deepEqual(candidates(`https://dev.to/${path}`), [], path);
  }
  assert.deepEqual(candidates("https://dev.to.example.org/reader"), []);
});

test("Hashnode publication roots use a single hosted subdomain", () => {
  assert.deepEqual(candidates("https://my-blog.hashnode.dev/?ref=home"), ["https://my-blog.hashnode.dev/rss.xml"]);
  assert.deepEqual(candidates("https://my-blog.hashnode.dev/rss.xml"), []);
  assert.deepEqual(candidates("https://hashnode.com/@writer"), []);
  assert.deepEqual(candidates("https://hashnode.dev/"), []);
  assert.deepEqual(candidates("https://www.hashnode.dev/"), []);
  assert.deepEqual(candidates("https://other.my-blog.hashnode.dev/"), []);
  assert.deepEqual(candidates("https://my-blog.hashnode.dev.example.org/"), []);
});

test("PeerTube profiles need a platform marker and a local channel or account name", () => {
  const tag = '<meta content="PeerTube" property="og:platform" />';
  const origin = "https://videos.example.org:8443";
  const feed = (path: string) => peerTubeFeedFromHtml(tag, new URL(path, origin));
  assert.equal(feed("/c/news_2/videos?sort=recent"), `${origin}/feeds/videos.xml?videoChannelName=news_2`);
  assert.equal(feed("/video-channels/news_2/"), `${origin}/feeds/videos.xml?videoChannelName=news_2`);
  assert.equal(feed("/a/alice.w"), `${origin}/feeds/videos.xml?accountName=alice.w`);
  assert.equal(feed("/accounts/alice/video-channels"), `${origin}/feeds/videos.xml?accountName=alice`);
  for (const path of ["/a/", "/a/peertube", "/a/alice@remote.example", "/c/x%26y", "/c/demo/other", "/w/123", "/feeds/videos.xml"]) {
    assert.equal(feed(path), null, path);
  }
  const channel = new URL("/c/demo", origin);
  assert.deepEqual(platformFeedCandidates(channel), []);
  assert.equal(peerTubeFeedFromHtml('<meta property="og:site_name" content="PeerTube">', channel), null);
  assert.equal(peerTubeFeedFromHtml('<meta property="og:platform"><meta content="PeerTube">', channel), null);
});

test("Zenn, note.com and Qiita resolve profiles, topics, tags, magazines and organizations", () => {
  assert.deepEqual(candidates("https://zenn.dev/zenn"), ["https://zenn.dev/zenn/feed"]);
  assert.deepEqual(candidates("https://zenn.dev/topics/TypeScript/"), ["https://zenn.dev/topics/typescript/feed"]);
  assert.deepEqual(candidates("https://zenn.dev/p/cybozu_frontend/"), ["https://zenn.dev/p/cybozu_frontend/feed"]);
  for (const path of ["", "topics", "articles", "zenn/articles/post-1", "zenn/books/book-1", "zenn/feed", "p/cybozu_frontend/articles/123", "p/cybozu_frontend/feed"]) {
    assert.deepEqual(candidates(`https://zenn.dev/${path}`), [], `zenn:${path}`);
  }
  assert.deepEqual(candidates("https://www.zenn.dev/zenn"), []);

  assert.deepEqual(candidates("https://note.com/info"), ["https://note.com/info/rss"]);
  assert.deepEqual(candidates("https://note.com/info/m/m9c2f2c3f6f4c/"), ["https://note.com/info/m/m9c2f2c3f6f4c/rss"]);
  for (const path of ["", "explore", "n", "info/n/n12345678", "info/rss", "info/m/m9c2f2c3f6f4c/rss"]) {
    assert.deepEqual(candidates(`https://note.com/${path}`), [], `note:${path}`);
  }

  assert.deepEqual(candidates("https://qiita.com/Qiita"), ["https://qiita.com/Qiita/feed"]);
  assert.deepEqual(candidates("https://qiita.com/tags/TypeScript/"), ["https://qiita.com/tags/typescript/feed"]);
  assert.deepEqual(candidates("https://qiita.com/organizations/qiita-inc"), ["https://qiita.com/organizations/qiita-inc/activities.atom"]);
  for (const path of ["", "trend", "tags", "Qiita/items/abc123", "Qiita/feed", "tags/a..b"]) {
    assert.deepEqual(candidates(`https://qiita.com/${path}`), [], `qiita:${path}`);
  }
});

test("Lobsters, Vimeo, Letterboxd, Tumblr and arXiv resolve cleanly and exclude non-feed routes", () => {
  assert.deepEqual(candidates("https://lobste.rs/"), ["https://lobste.rs/rss"]);
  assert.deepEqual(candidates("https://lobste.rs/newest/"), ["https://lobste.rs/newest.rss"]);
  assert.deepEqual(candidates("https://lobste.rs/t/Rust/"), ["https://lobste.rs/t/rust.rss"]);
  for (const path of ["~jcs", "s/abc123/story", "comments", "rss", "newest.rss"]) {
    assert.deepEqual(candidates(`https://lobste.rs/${path}`), [], `lobsters:${path}`);
  }

  assert.deepEqual(candidates("https://vimeo.com/staff"), ["https://vimeo.com/staff/videos/rss"]);
  assert.deepEqual(candidates("https://www.vimeo.com/staff/videos/"), ["https://vimeo.com/staff/videos/rss"]);
  assert.deepEqual(candidates("https://vimeo.com/channels/staffpicks"), ["https://vimeo.com/channels/staffpicks/videos/rss"]);
  for (const path of ["", "123456789", "watch", "categories", "staff/videos/rss"]) {
    assert.deepEqual(candidates(`https://vimeo.com/${path}`), [], `vimeo:${path}`);
  }

  assert.deepEqual(candidates("https://letterboxd.com/crew/"), ["https://letterboxd.com/crew/rss/"]);
  assert.deepEqual(candidates("https://www.letterboxd.com/cinephile"), ["https://letterboxd.com/cinephile/rss/"]);
  for (const path of ["", "films", "lists", "crew/lists", "crew/film/inception", "crew/rss/"]) {
    assert.deepEqual(candidates(`https://letterboxd.com/${path}`), [], `letterboxd:${path}`);
  }

  assert.deepEqual(candidates("https://staff.tumblr.com/"), ["https://staff.tumblr.com/rss"]);
  for (const url of [
    "https://www.tumblr.com/", "https://assets.tumblr.com/", "https://staff.tumblr.com/post/123", "https://staff.tumblr.com/rss",
  ]) {
    assert.deepEqual(candidates(url), [], url);
  }

  assert.deepEqual(candidates("https://arxiv.org/list/cs.AI/recent"), ["https://rss.arxiv.org/rss/cs.AI"]);
  assert.deepEqual(candidates("https://www.arxiv.org/list/astro-ph.CO/new/"), ["https://rss.arxiv.org/rss/astro-ph.CO"]);
  assert.deepEqual(candidates("https://arxiv.org/list/math"), ["https://rss.arxiv.org/rss/math"]);
  for (const path of ["", "abs/2501.00001", "pdf/2501.00001", "search/"]) {
    assert.deepEqual(candidates(`https://arxiv.org/${path}`), [], `arxiv:${path}`);
  }
});

test("HTML marker helpers detect Lemmy, self-hosted GitLab and Forgejo/Gitea pages", () => {
  const lemmyHtml = '<meta name="Description" content="Lemmy">';
  assert.equal(lemmyFeedFromHtml(lemmyHtml, new URL("https://lemmy.world/c/technology")), "https://lemmy.world/feeds/c/technology.xml?sort=Active");
  assert.equal(lemmyFeedFromHtml(lemmyHtml, new URL("https://lemmy.world/u/ruud/")), "https://lemmy.world/feeds/u/ruud.xml");
  assert.equal(lemmyFeedFromHtml(lemmyHtml, new URL("https://lemmy.world/u/alice@remote.example")), null);
  assert.equal(lemmyFeedFromHtml("<meta name=description content=Lemmy>", new URL("https://lemmy.world/c/linux")), "https://lemmy.world/feeds/c/linux.xml?sort=Active");
  assert.equal(lemmyFeedFromHtml("<meta name='description' content='Other'>", new URL("https://lemmy.world/c/tech")), null);

  const gitlabHtml = '<meta content="GitLab" property="og:site_name">';
  assert.equal(gitlabFeedFromHtml(gitlabHtml, new URL("https://gitlab.gnome.org/GNOME/gtk")), "https://gitlab.gnome.org/GNOME/gtk/-/releases.atom");
  assert.equal(gitlabFeedFromHtml('<meta name="apple-mobile-web-app-title" content="GitLab">', new URL("https://git.example.org/org/sub/app/-/releases")), "https://git.example.org/org/sub/app/-/releases.atom");
  assert.equal(gitlabFeedFromHtml("<title>Example</title>", new URL("https://git.example.org/org/app")), null);

  const forgejoHtml = '<html lang="en-US" data-theme="forgejo-auto"><head></head></html>';
  assert.equal(forgejoFeedFromHtml(forgejoHtml, new URL("https://git.example.org/team/tool")), "https://git.example.org/team/tool/releases.rss");
  assert.equal(forgejoFeedFromHtml('<html data-theme="gitea-dark">', new URL("https://gitea.example.org/team/cli/releases/")), "https://gitea.example.org/team/cli/releases.rss");
  assert.equal(forgejoFeedFromHtml("<script>window.config = { appSubUrl: '' };</script>", new URL("https://code.example.org/team/lib")), "https://code.example.org/team/lib/releases.rss");
  assert.equal(
    forgejoFeedFromHtml('<script type="application/json" id="global-window-config">{"appSubUrl":"","appUrl":"https://gitea.example.org/"}</script>', new URL("https://gitea.example.org/team/app")),
    "https://gitea.example.org/team/app/releases.rss",
  );
  assert.equal(forgejoFeedFromHtml(forgejoHtml, new URL("https://git.example.org/team/tool.xml")), null);
  assert.equal(forgejoFeedFromHtml(forgejoHtml, new URL("https://git.example.org/team/tool.json")), null);
  assert.equal(forgejoFeedFromHtml("<html data-theme='forgejo-auto'>", new URL("https://git.example.org/explore/repos")), null);
  assert.equal(forgejoFeedFromHtml("<title>Plain</title>", new URL("https://git.example.org/team/tool")), null);

  assert.deepEqual(
    htmlPlatformFeedCandidates(gitlabHtml, new URL("https://gitlab.example.org/org/app")),
    ["https://gitlab.example.org/org/app/-/releases.atom"],
  );
  assert.deepEqual(htmlPlatformFeedCandidates("<title>Plain</title>", new URL("https://example.org/team/tool")), []);
});

test("fediverse and YouTube handle helpers extract feed candidates", () => {
  assert.equal(fediverseFeedCandidate(new URL("https://mastodon.social/@gargron")), "https://mastodon.social/@gargron.rss");
  assert.equal(fediverseFeedCandidate(new URL("https://chaos.social/@user/123456")), "https://chaos.social/@user.rss");
  assert.equal(fediverseFeedCandidate(new URL("https://fosstodon.org/tags/rss")), "https://fosstodon.org/tags/rss.rss");
  assert.equal(fediverseFeedCandidate(new URL("https://medium.com/@kentcdodds")), null);
  assert.equal(fediverseFeedCandidate(new URL("https://www.youtube.com/@mkbhd")), null);
  assert.equal(fediverseFeedCandidate(new URL("https://bsky.app/@visualfusion")), null);
  assert.equal(fediverseFeedCandidate(new URL("https://www.reddit.com/@user")), null);
  assert.equal(fediverseFeedCandidate(new URL("https://x.com/@visualfusion")), null);

  assert.equal(
    youtubeChannelFeedFromHtml('<html><script>var x={"channelId":"UCBJycsmduvYEL83R_U4JriQ"};</script></html>', new URL("https://www.youtube.com/@mkbhd")),
    "https://www.youtube.com/feeds/videos.xml?channel_id=UCBJycsmduvYEL83R_U4JriQ",
  );
  assert.equal(
    youtubeChannelFeedFromHtml('<html><script>var x={"channelId":"UCBJycsmduvYEL83R_U4JriQ"};</script></html>', new URL("https://example.org/@mkbhd")),
    null,
  );
});

test("an Apple Podcasts address gives the show's id and the lookup answer its feed", () => {
  assert.equal(applePodcastId(new URL("https://podcasts.apple.com/de/podcast/lage-der-nation/id1204393114")), "1204393114");
  assert.equal(applePodcastId(new URL("https://podcasts.apple.com/us/podcast/x/id1204393114?i=1000")), "1204393114");
  assert.equal(applePodcastCountry(new URL("https://podcasts.apple.com/de/podcast/lage-der-nation/id1204393114")), "de");
  assert.equal(applePodcastCountry(new URL("https://podcasts.apple.com/podcast/x/id1204393114")), null);
  assert.equal(applePodcastId(new URL("https://example.org/podcast/id1204393114")), null);
  assert.equal(feedUrlFromAppleLookup('{"results":[{"kind":"podcast","feedUrl":"https://example.org/feed.xml"}]}'), "https://example.org/feed.xml");
  assert.equal(feedUrlFromAppleLookup('{"results":[]}'), null);
  assert.equal(feedUrlFromAppleLookup("not json"), null);
});

test("unsupported platforms (X, Reddit and Feedly pseudo-URLs) are identified for clear user feedback", () => {
  assert.equal(unsupportedPlatformReason(new URL("https://x.com/visualfusion")), "x");
  assert.equal(unsupportedPlatformReason(new URL("https://twitter.com/visualfusion")), "x");
  assert.equal(unsupportedPlatformReason(new URL("https://mobile.twitter.com/visualfusion")), "x");
  assert.equal(unsupportedPlatformReason(new URL("https://www.reddit.com/r/apple")), "reddit");
  assert.equal(unsupportedPlatformReason(new URL("https://old.reddit.com/r/swift")), "reddit");
  assert.equal(unsupportedPlatformReason(new URL("https://feedly.com/web/fc442ee6-e156-4777-afd4-a0d2a7e98bc5")), "feedly");
  assert.equal(unsupportedPlatformReason(new URL("https://feedly.com/f/alert/95406669-9967-4a76-92b6-b4b40a066b13")), "feedly");
  assert.equal(unsupportedPlatformReason(new URL("https://feedproxy.feedly.com/dba27ba2-e4b2-4f32-a0de-4e78ebebee90")), "feedly");
  assert.equal(unsupportedPlatformReason(new URL("https://www.feedly.com/i/subscription/feed/https://example.com")), "feedly");
  assert.equal(unsupportedPlatformReason(new URL("https://cloud.feedly.com/v3/streams/contents")), "feedly");
  assert.equal(unsupportedPlatformReason(new URL("https://blog.feedly.com/feed/")), null);
  assert.equal(unsupportedPlatformReason(new URL("https://tiktok.com/@creator")), "social");
  assert.equal(unsupportedPlatformReason(new URL("https://www.instagram.com/user/")), "social");
  assert.equal(unsupportedPlatformReason(new URL("https://www.facebook.com/page")), "social");
  assert.equal(unsupportedPlatformReason(new URL("https://fb.com/page")), "social");
  assert.equal(unsupportedPlatformReason(new URL("https://www.threads.net/@user")), "social");
  assert.equal(unsupportedPlatformReason(new URL("https://threads.com/@user")), "social");
  assert.equal(unsupportedPlatformReason(new URL("https://www.linkedin.com/in/user")), "social");
  assert.equal(unsupportedPlatformReason(new URL("https://engineering.linkedin.com/blog/rss")), null);
  assert.equal(unsupportedPlatformReason(new URL("https://engineering.fb.com/feed/")), null);
  assert.equal(unsupportedPlatformReason(new URL("https://about.fb.com/news/feed/")), null);
  assert.equal(unsupportedPlatformReason(new URL("https://about.instagram.com/blog/rss")), null);
  assert.equal(unsupportedPlatformReason(new URL("https://newsroom.tiktok.com/en-us/rss")), null);
  assert.equal(unsupportedPlatformReason(new URL("https://mastodon.social/@visualfusion")), null);
  assert.equal(unsupportedPlatformReason(new URL("https://bsky.app/profile/visualfusion.de")), null);
});

test("canonicalPlatformFeedUrl deterministically rewrites page URLs without touching direct feeds or article URLs", () => {
  assert.equal(
    canonicalPlatformFeedUrl(new URL("https://www.youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw")),
    "https://www.youtube.com/feeds/videos.xml?channel_id=UC_x5XG1OV2P6uZZ5FSM9Ttw",
  );
  assert.equal(
    canonicalPlatformFeedUrl(new URL("https://www.youtube.com/playlist?list=PLrEnWoR732-BHrPp_Pm8_VleD68f9s14-")),
    "https://www.youtube.com/feeds/videos.xml?playlist_id=PLrEnWoR732-BHrPp_Pm8_VleD68f9s14-",
  );
  assert.equal(
    canonicalPlatformFeedUrl(new URL("https://github.com/visualfusion/feedkeeper")),
    "https://github.com/visualfusion/feedkeeper/releases.atom",
  );
  assert.equal(
    canonicalPlatformFeedUrl(new URL("https://bsky.app/profile/bsky.app")),
    "https://bsky.app/profile/bsky.app/rss",
  );
  assert.equal(
    canonicalPlatformFeedUrl(new URL("https://substack.com/@platformer")),
    "https://platformer.substack.com/feed",
  );
  assert.equal(
    canonicalPlatformFeedUrl(new URL("https://platformer.substack.com/")),
    "https://platformer.substack.com/feed",
  );
  assert.equal(
    canonicalPlatformFeedUrl(new URL("https://gitlab.com/gitlab-org/gitlab")),
    "https://gitlab.com/gitlab-org/gitlab/-/releases.atom",
  );
  assert.equal(
    canonicalPlatformFeedUrl(new URL("https://gitlab.com/team/tools/reader.v2/-/releases")),
    "https://gitlab.com/team/tools/reader.v2/-/releases.atom",
  );
  assert.equal(
    canonicalPlatformFeedUrl(new URL("https://dev.to/reader_42")),
    "https://dev.to/feed/reader_42",
  );
  assert.equal(
    canonicalPlatformFeedUrl(new URL("https://dev.to/t/webdev")),
    "https://dev.to/feed/tag/webdev",
  );
  assert.equal(
    canonicalPlatformFeedUrl(new URL("https://my-blog.hashnode.dev/")),
    "https://my-blog.hashnode.dev/rss.xml",
  );
  assert.equal(canonicalPlatformFeedUrl(new URL("https://zenn.dev/topics/typescript")), "https://zenn.dev/topics/typescript/feed");
  assert.equal(canonicalPlatformFeedUrl(new URL("https://zenn.dev/p/cybozu_frontend")), "https://zenn.dev/p/cybozu_frontend/feed");
  assert.equal(canonicalPlatformFeedUrl(new URL("https://note.com/info")), "https://note.com/info/rss");
  assert.equal(canonicalPlatformFeedUrl(new URL("https://qiita.com/tags/typescript")), "https://qiita.com/tags/typescript/feed");
  assert.equal(canonicalPlatformFeedUrl(new URL("https://lobste.rs/t/rust")), "https://lobste.rs/t/rust.rss");
  assert.equal(canonicalPlatformFeedUrl(new URL("https://vimeo.com/channels/staffpicks")), "https://vimeo.com/channels/staffpicks/videos/rss");
  assert.equal(canonicalPlatformFeedUrl(new URL("https://letterboxd.com/crew/")), "https://letterboxd.com/crew/rss/");
  assert.equal(canonicalPlatformFeedUrl(new URL("https://staff.tumblr.com/")), "https://staff.tumblr.com/rss");
  assert.equal(canonicalPlatformFeedUrl(new URL("https://arxiv.org/list/cs.AI/recent")), "https://rss.arxiv.org/rss/cs.AI");

  // Direct feeds and article links stay untouched.
  assert.equal(canonicalPlatformFeedUrl(new URL("https://www.youtube.com/feeds/videos.xml?channel_id=UC_x5XG1OV2P6uZZ5FSM9Ttw")), null);
  assert.equal(canonicalPlatformFeedUrl(new URL("https://github.com/visualfusion/feedkeeper/releases.atom")), null);
  assert.equal(canonicalPlatformFeedUrl(new URL("https://platformer.substack.com/p/some-post")), null);
  assert.equal(canonicalPlatformFeedUrl(new URL("https://gitlab.com/team/repo/-/releases.atom")), null);
  assert.equal(canonicalPlatformFeedUrl(new URL("https://dev.to/feed/reader_42")), null);
  assert.equal(canonicalPlatformFeedUrl(new URL("https://dev.to/feed/tag/webdev")), null);
  assert.equal(canonicalPlatformFeedUrl(new URL("https://dev.to/reader_42/post")), null);
  assert.equal(canonicalPlatformFeedUrl(new URL("https://my-blog.hashnode.dev/rss.xml")), null);
  assert.equal(canonicalPlatformFeedUrl(new URL("https://my-blog.hashnode.dev/post")), null);
  assert.equal(canonicalPlatformFeedUrl(new URL("https://zenn.dev/zenn/articles/post-1")), null);
  assert.equal(canonicalPlatformFeedUrl(new URL("https://note.com/info/n/n12345678")), null);
  assert.equal(canonicalPlatformFeedUrl(new URL("https://qiita.com/Qiita/items/abc123")), null);
  assert.equal(canonicalPlatformFeedUrl(new URL("https://vimeo.com/123456789")), null);
  assert.equal(canonicalPlatformFeedUrl(new URL("https://letterboxd.com/crew/rss/")), null);
  assert.equal(canonicalPlatformFeedUrl(new URL("https://arxiv.org/abs/2501.00001")), null);
});
