import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cleanMastodonHtml,
  isMastodonFeedUrl,
  isMastodonPostUrl,
  parseMastodonFeedPayload,
  parseMastodonTarget,
  type MastodonAccount,
  type MastodonStatus,
} from "../src/feeds/mastodon.js";
import { detectFeedKind, isAvatarImageUrl } from "../src/feeds/feedParser.js";

test("parseMastodonTarget recognizes profiles, tags, and individual posts while excluding non-Mastodon hosts", () => {
  assert.deepEqual(parseMastodonTarget("https://mastodon.social/@visualfusion"), {
    kind: "profile",
    origin: "https://mastodon.social",
    host: "mastodon.social",
    acct: "visualfusion",
    feedUrl: "https://mastodon.social/@visualfusion.rss",
  });
  assert.deepEqual(parseMastodonTarget("https://chaos.social/@user.rss"), {
    kind: "profile",
    origin: "https://chaos.social",
    host: "chaos.social",
    acct: "user",
    feedUrl: "https://chaos.social/@user.rss",
  });
  assert.deepEqual(parseMastodonTarget("https://fosstodon.org/tags/rss"), {
    kind: "tag",
    origin: "https://fosstodon.org",
    host: "fosstodon.org",
    tag: "rss",
    feedUrl: "https://fosstodon.org/tags/rss.rss",
  });
  assert.equal(parseMastodonTarget("https://medium.com/@kentcdodds"), null);
  assert.equal(parseMastodonTarget("https://www.youtube.com/@mkbhd"), null);
  assert.equal(isMastodonFeedUrl("https://mastodon.social/@visualfusion/117738647166557081"), false);
  assert.equal(isMastodonPostUrl("https://mastodon.social/@visualfusion/117738647166557081"), true);
  assert.equal(isMastodonPostUrl("https://mastodon.social/users/visualfusion/statuses/117738647166557081"), true);
  assert.equal(isMastodonPostUrl("https://mastodon.social/@visualfusion"), false);
  assert.equal(isAvatarImageUrl("https://files.mastodon.social/accounts/avatars/117/712/443/original/avatar.png"), true);
});

test("cleanMastodonHtml unwraps .invisible and .ellipsis spans", () => {
  const raw = '<p><a href="https://feedkeeper.cloud/en/example-edition"><span class="invisible">https://</span><span class="ellipsis">feedkeeper.cloud/en/example-ed</span><span class="invisible">ition</span></a></p>';
  assert.equal(cleanMastodonHtml(raw), '<p><a href="https://feedkeeper.cloud/en/example-edition">https://feedkeeper.cloud/en/example-edition</a></p>');
});

test("parseMastodonFeedPayload handles self-threads, gifv/video MP4s, cards, polls, boosts, quotes, and filters replies", () => {
  const account: MastodonAccount = {
    id: "acc-1",
    username: "visualfusion",
    acct: "visualfusion",
    display_name: "visualfusion",
    avatar_static: "https://files.mastodon.social/accounts/avatars/117/original/avatar.png",
  };
  const other: MastodonAccount = {
    id: "acc-2",
    username: "reader",
    acct: "reader@chaos.social",
    display_name: "Reader",
  };

  const statuses: MastodonStatus[] = [
    // Reply to someone else: should be filtered out for profile timeline
    {
      id: "100",
      url: "https://mastodon.social/@visualfusion/100",
      created_at: "2026-12-06T12:00:00Z",
      account,
      in_reply_to_id: "99",
      in_reply_to_account_id: "acc-2",
      content: "<p>@reader Thanks!</p>",
    },
    // Self-thread part 2 (arrives newest-first)
    {
      id: "102",
      url: "https://mastodon.social/@visualfusion/102",
      created_at: "2026-12-06T10:01:00Z",
      account,
      in_reply_to_id: "101",
      in_reply_to_account_id: "acc-1",
      content: "<p>Second part of thread.</p>",
      media_attachments: [
        {
          type: "image",
          url: "https://files.mastodon.social/media_attachments/files/img1.png",
          preview_url: "https://files.mastodon.social/media_attachments/files/img1_small.png",
          description: "Screenshot",
        },
      ],
    },
    // Self-thread root
    {
      id: "101",
      url: "https://mastodon.social/@visualfusion/101",
      created_at: "2026-12-06T10:00:00Z",
      account,
      content: "<p>First part of thread.</p>",
      card: {
        url: "https://feedkeeper.cloud/en/",
        title: "FeedKeeper",
        description: "Chronological RSS reader",
        image: "https://feedkeeper.cloud/og.png",
      },
    },
    // gifv video with thumbnail & duration
    {
      id: "103",
      url: "https://mastodon.social/@visualfusion/103",
      created_at: "2026-12-05T10:00:00Z",
      account,
      content: "<p>Check out this demo clip.</p>",
      media_attachments: [
        {
          type: "gifv",
          url: "https://files.mastodon.social/media_attachments/files/demo.mp4",
          preview_url: "https://files.mastodon.social/media_attachments/files/demo.png",
          description: "Demo animation",
          meta: { original: { duration: 8.4 } },
        },
      ],
    },
    // Boost with CW, poll, and quote
    {
      id: "104",
      url: "https://mastodon.social/@visualfusion/104",
      created_at: "2026-12-04T10:00:00Z",
      account,
      reblog: {
        id: "204",
        url: "https://chaos.social/@reader/204",
        created_at: "2026-12-04T09:00:00Z",
        account: other,
        spoiler_text: "Feed poll",
        content: "<p>Which reader mode do you prefer?</p>",
        poll: {
          votes_count: 10,
          expired: false,
          options: [
            { title: "Chronological", votes_count: 8 },
            { title: "Newspaper", votes_count: 2 },
          ],
        },
        quote: {
          quoted_status: {
            id: "199",
            url: "https://mastodon.social/@visualfusion/199",
            account,
            content: "<p>Original announcement.</p>",
          },
        },
      },
    },
  ];

  const parsed = parseMastodonFeedPayload(
    {
      title: "visualfusion (@visualfusion@mastodon.social)",
      description: "Building FeedKeeper",
      link: "https://mastodon.social/@visualfusion",
      avatar: account.avatar_static,
    },
    statuses,
    { host: "mastodon.social", profileAccountId: account.id },
  );

  assert.equal(parsed.artworkUrl, undefined);
  assert.deepEqual(parsed.icons, [account.avatar_static]);
  // 100 filtered, 101+102 merged, 103, 104 => 3 items
  assert.equal(parsed.items.length, 3);

  const threadItem = parsed.items[0];
  assert.equal(threadItem.guid, "https://mastodon.social/@visualfusion/101");
  assert.equal(threadItem.title, "First part of thread.");
  assert.equal(threadItem.imageUrl, "https://feedkeeper.cloud/og.png");
  assert.match(threadItem.contentHtml ?? "", /First part of thread\./);
  assert.match(threadItem.contentHtml ?? "", /Second part of thread\./);
  assert.match(threadItem.contentHtml ?? "", /<figcaption>Screenshot<\/figcaption>/);
  assert.match(threadItem.contentHtml ?? "", /<strong>FeedKeeper<\/strong>/);

  const videoItem = parsed.items[1];
  assert.equal(videoItem.imageUrl, "https://files.mastodon.social/media_attachments/files/demo.png");
  assert.equal(videoItem.enclosureUrl, "https://files.mastodon.social/media_attachments/files/demo.mp4");
  assert.equal(videoItem.enclosureType, "video/mp4");
  assert.equal(videoItem.enclosureDurationSeconds, 8);
  assert.equal(detectFeedKind("https://mastodon.social/@visualfusion.rss", [videoItem]), "video");

  const boostItem = parsed.items[2];
  assert.equal(boostItem.title, "Feed poll");
  assert.match(boostItem.contentHtml ?? "", /<em>Boosted by visualfusion<\/em>/);
  assert.match(boostItem.contentHtml ?? "", /<strong>CW: Feed poll<\/strong>/);
  assert.match(boostItem.contentHtml ?? "", /Chronological — 80%/);
  assert.match(boostItem.contentHtml ?? "", /Original announcement\./);
});
