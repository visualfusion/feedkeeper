# Changelog

All notable changes to FeedKeeper are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [semantic versioning](https://semver.org/) for its releases. The full release notes, including upgrade notes, are on the [releases page](https://github.com/visualfusion/feedkeeper/releases).

## [0.69.0] - 2027-01-02

### Added
- Loaded nested discussion threads for Lobsters and Lemmy items alongside Hacker News, exposed `discussionProvider` on serialized items, and resolved external article links from Lemmy RSS enclosures.
- Discovered feeds from Zenn (profiles, topics, publications), note.com (profiles, magazines), Qiita (profiles, tags, organizations), Lobsters (front page, newest, tags), Vimeo (channels, users), Letterboxd, Tumblr, and arXiv category pages.
- Detected self-hosted GitLab, Forgejo, Gitea, and Lemmy feeds from page HTML markers during discovery and first-poll auto-healing.
- Reported `social_feeds_unsupported` with localized messages in the web UI when subscribing to closed social platforms (TikTok, Instagram, Facebook, Threads, and LinkedIn).

### Fixed
- Detected Gitea JSON configuration markers, Zenn `/p/` publication links, and unquoted HTML `<meta>` tags during platform feed discovery.

## [0.68.3] - 2027-01-01

### Added
- Discovered release feeds from GitLab.com projects (including nested group namespaces), profile and tag feeds from DEV (`dev.to`), publication feeds from `*.hashnode.dev`, and scoped channel or account feeds from PeerTube pages before falling back to instance-wide feeds (thanks @Bynlk, #114).
- Extended first-poll HTML auto-healing to resolve imported PeerTube channel and account pages to their scoped video feeds.

## [0.68.2] - 2027-01-01

### Changed
- Stretched background fallback polling to 24 hours for feeds with an active, unexpired WebSub push lease while keeping normal intervals for initial polls and expired leases.

### Fixed
- Expanded the semantic full-text extraction fallback to `[itemprop="articleBody"]`, `.instapaper_body`, and `[role="main"]` inside a clean `<article>` wrapper so pages behind hostile outer classes extract their full text.
- Preserved canonical YouTube `videos.xml?channel_id=...` URLs discovered from channel page HTML even when the first verification fetch hits a transient HTTP 503 or 429 error.
- Classified deleted or private Inoreader `/stream/` endpoints that return HTTP 200 `"Stream not found!"` as HTTP 404 instead of a parser failure.
- Removed trailing empty author headings together with their textless avatar blocks, compact inline newsletter promo boxes without forms, trailing editorial subscription appeals in German, English, and Japanese, and Arabic or thumbnail-only most-read sidebars from reader HTML.

## [0.68.1] - 2027-01-01

### Fixed
- Offloaded background lead backfill from the main thread to the worker pool so version bumps no longer stall HTTP requests or health checks on large databases.
- Served previously stored leads while a lead-version backfill is in progress instead of recomputing them synchronously during API sync requests or unchanged feed polls.

## [0.68.0] - 2027-01-01

### Added
- Converted Deezer (`widget.deezer.com`) embeds into audio media cards in reader HTML.
- Added a semantic `<article>` and `<main>` fallback during full-text extraction for pages whose outer wrapper classes confuse Readability.
- Weighted CJK text length at 2.5x during full-text extraction and feed-vs-fulltext comparisons so concise Japanese articles are kept instead of discarded as too short.

### Changed
- Updated starter feed list URLs for NHK, heise Developer, Swift by Sundell, and Creative Bloq to their current canonical addresses.
- Split reader cleanup passes and German, English, and Japanese boilerplate rules into modular per-language rule sets with automated idempotency checks.

### Fixed
- Detected German and Japanese JavaScript-cookie bot challenges as `bot_blocked` and short member-only gates as `paywall` so full-text extraction falls back to feed content.
- Removed interactive `<form>` elements, closed `<dialog>` elements, empty `<p><br></p>` spacers, ad and related-content custom elements, compact widget error notices, and trailing signup promo boxes from reader output.
- Stripped podcast ad-privacy footers (Megaphone, PodcastChoices, Simplecast, AdsWizz, Omny, ART19, Acast) in English, German, French, and Japanese along with trailing bare WordPress and Yoast footers.
- Removed Google Preferred Source callouts, Substack share and referral prompts, liked-article follow banners, orphan share/comment/continuation headings, and labelled WordPress taxonomy rows across German, English, and Japanese feeds.
- Stripped weekday datelines, reading-time lines, and parenthesized Japanese update timestamps near the top of articles, and skipped default WordPress theme logos as hero images.

## [0.67.19] - 2027-01-01

### Fixed
- Preserved table-of-contents lists inside `<details>` blocks and in-page `#fragment` anchor lists instead of dropping them as breadcrumbs, section chips, jump links, or repeated titles, and removed genuinely empty `<details>` elements with no body after `<summary>`.
- Resolved `<picture>` `<source>` fallbacks (preferring default `image/webp`, `image/png`, `image/jpeg`, or `image/avif` sources) when `<img src>` uses an unsupported format such as `.jxl`, `.heic`, or `.heif`.
- Removed standalone JavaScript-required placeholder notices in English, German, and Japanese without affecting editorial prose.
- Allowed digits after the first word in leading media prefix cleanup.

## [0.67.18] - 2027-01-01

### Changed
- Tightened `www.youtube.com` and `youtube.com` polling to a 10-second gap between requests and a 120-minute minimum interval.
- Escalated per-host cooldowns after consecutive HTTP 429 or 503 responses (doubling from the base cooldown up to 30 minutes) and reset the streak on the next successful 2xx or 304 response.
- Lowered the lead backfill batch size to 10 items with an adaptive pause (at least 400 ms, scaled to 4x the last batch duration up to 5 seconds) to avoid blocking the event loop on large databases.

### Fixed
- Deferred full-text cache repair and encoded-text repair into chunked background sweeps after startup so the HTTP server begins listening right away.

## [0.67.17] - 2027-01-01

### Fixed
- Removed Japanese Google Search preferred-source callouts, trailing related-article notices, series index links, and "other articles by" footers from reader HTML.
- Removed orphaned Japanese recommendation headings (`あなたにおすすめ`) and trailing orphaned author headings (`この記事の著者`, `About the author`, `Über den Autor`) when no list or biography follows them.
- Removed empty table-of-contents `<p>` labels (such as `<p>目次</p>`) when no list follows them, while keeping headings and labels followed by real lists.
- Stripped Japanese reading-time and publication datelines near the top of articles and skipped them in leads.
- Dropped standalone bracketed publisher tags near the start of an article when the tag matches the source host name.

## [0.67.16] - 2027-01-01

### Changed
- Tightened `news.google.com` polling to one request every 4 seconds and a 60-minute minimum interval to avoid HTTP 429 rate limits.
- Raised the decompressed feed download limit to 40 MB (while keeping 10 MB for HTML pages) and expanded the parser worker queue buffer to 48 MB so large podcast and full-text feeds load properly.
- Rejected `feedly.com/f/...` and `feedproxy.feedly.com/...` URLs as `feedly_feeds_unsupported`, and cleared queued backoff jobs for unsupported platforms immediately when seeding due polls.
- Checked for replacement feed URLs on repeated HTTP 404 responses (3 or more consecutive errors) for previously healthy feeds as well as feeds that have never succeeded.
- Inserted newly polled and WebSub-pushed items oldest-first so the latest articles and episodes appear first after an initial sync.

### Fixed
- Purged previously cached bot-challenge and comment login-gate full-text entries on startup so affected articles fall back to feed content.
- Stripped `<rt>` and `<rp>` ruby annotations from plain-text snippets while retaining ruby markup in reader HTML, skipped Gravatar avatars as article hero images, and recognized path-width CDN image variants (such as BBC `ichef`) and `WxH` named variants.
- Preserved mid-sentence links during boilerplate cleanup while removing trailing `appeared first on` syndication lines, BBC Simorgh byline lists, Arabic reading times, and empty filler paragraphs.
- Removed additional reader noise and lead boilerplate across feeds: Google Preferred Source callouts, orphan commerce headings, typo-report links, pure trailing newsletter signup boxes, empty related-item lists, bare `None` and `null` placeholders, unresolved inline `data:image/` URIs, NPR `hide caption` toggles, inline author/date/reading-time headers, wire-service photo credits, glued bylines, author affiliation headers, and leading `#ad` tags in snippets.

## [0.67.15] - 2026-12-31

### Changed
- Reject proprietary Feedly URLs (`feedly.com/web/...`, `feedly.com/i/...`, `cloud.feedly.com/v3/...`) as `feedly_feeds_unsupported` across OPML imports, `POST /subscriptions/batch`, and single-feed subscriptions, and stop polling already stored unsupported URLs without network traffic.
- Rewrite unambiguous platform page URLs (YouTube channels and playlists, GitHub and Codeberg repositories, Bluesky profiles, Substack roots and handles, Medium profiles) to their canonical feed URL during OPML and batch imports.
- Auto-discover and replace feed URLs on the first failed parse of a feed that has never succeeded by checking YouTube channel IDs, HTML alternate feed links, and Fediverse handles in the fetched response (or set `suggested_url` when another feed already owns that address), and check replacement feeds on HTTP 404 for feeds that have never succeeded.
- Extend maximum error backoff from 24 hours to 7 days for feeds that have never succeeded, while keeping the 24-hour cap for previously healthy feeds.

### Fixed
- Serialize deferred `retryAt` timestamps from the MCP `refresh_feed` tool as ISO-8601 strings (or `null`) to match its output schema.

## [0.67.14] - 2026-12-31

### Fixed
- Derived the plain HTTP 403 fallback user agent from `Mozilla/5.0 (compatible; ...)` `POLL_USER_AGENT` overrides instead of disabling the fallback when `POLL_USER_AGENT` is set.

## [0.67.13] - 2026-12-31

### Changed
- Added host pacing for `www.youtube.com` and `youtube.com` (one concurrent request, 3-second gap, 60-minute minimum poll interval) and applied the full rate-limit cooldown to HTTP 503 responses without a `Retry-After` header.
- Marked `news.google.com` item links as feed-only so full-text extraction skips Google News redirect pages.
- Fell back to stored article origins for feed icon discovery when a feed uses a proxy host such as FeedBurner, and probed `/favicon.svg` and `/favicon.png` alongside `/apple-touch-icon.png` and `/favicon.ico`.

### Fixed
- Stripped Japanese related-content lists headed by `関連コンテンツ` and ignored decorative leading bullets on sidebar headings in reader HTML.

## [0.67.12] - 2026-12-31

### Security
- Blocked `.onion`, `.i2p`, `.internal`, and `.home.arpa` hostnames in the SSRF guard before performing DNS lookups.

## [0.67.11] - 2026-12-31

### Fixed
- Stripped HTML comment nodes from reader HTML so commented-out scripts and SSR markers do not leak into cleaned articles.
- Removed newsletter skip-link remnants (`skip past newsletter promotion`, `after newsletter promotion`) and allowed standalone boilerplate links directly at the root of an HTML fragment.
- Extended trailing social-follow and copyright line filters to match `Found this article interesting?` prompts, LinkedIn mentions, and copyright notices without a leading `Copyright` word.
- Removed trailing bare `rel="tag"` link rows and empty trailing comment-section headings with no following content or media.
- Treated generic `social-card`, `og-card`, `share-card`, and `wide-card` placeholder images as non-editorial hero images.

## [0.67.10] - 2026-12-31

### Fixed
- Removed short UI toggle buttons without media or links from reader HTML while keeping buttons that wrap links or prose.
- Removed trailing `Read full article` links and standalone comment links in the second half of reader articles across German, English, and Japanese.
- Matched publication prefixes in feed author lines after stripping leading articles and comparing the feed hostname brand.

## [0.67.9] - 2026-12-31

### Fixed
- Moved the Hacker News item URL parser out of the database-backed discussions module so extractor worker threads no longer load server config or SQLite on startup.

## [0.67.8] - 2026-12-31

### Fixed
- Detected JavaScript bot checks, Anubis challenges, Cloudflare interstitials, and anti-scraper tarpits as `bot_blocked` during full-text extraction and cleared previously cached challenge pages automatically.
- Removed overlay dialogs and comment login gates before extraction so short linkblog posts keep their original feed text.
- Extracted nested MediaRSS thumbnails inside `<media:content>` video entries, classified Vimeo feeds as video, marked Vimeo video URLs as feed-only, and ignored generic Vimeo and social icon fallback images.
- Preserved Atom `<summary>` content for image-only webcomic feeds, turned standalone comic image `title` attributes into visible `<figcaption>` elements and snippets, and stripped HTML tags from JSON Feed fallback snippets.
- Cleaned Japanese publish-time labels, `SpecialPR` slots, `<br>`-separated copyright lines, textless trailing author headings, Medium cross-post footers, WordPress `first appeared on` suffixes, trailing multi-word `Read more` links, and glued license caption prefixes in reader HTML and derived leads.
- Stripped publication-and-section prefixes and trailing dashes from feed author lines.

## [0.67.7] - 2026-12-31

### Fixed
- Scanned the full HTML `<head>` up to 1 MB during on-demand feed icon discovery so sites with large inline styles or scripts still expose their icons.
- Detected German and English ad-consent modals during full-text extraction and kept existing feed content whenever cleaned extracted text drops below 200 characters.
- Resolved generic `data-*-src` and `data-*-srcset` lazy-loading image attributes during full-text extraction and reader cleanup.
- Converted Apple Podcasts and Spotify video embed iframes into native audio cards in extracted and reader HTML.
- Marked YouTube video links and Hacker News discussion items as feed-only so background full-text jobs skip them.
- Removed `0x0` tracking pixels, raw `<script>`, `<noscript>`, and `<template>` tags, icon-only buttons, empty headings, trailing empty paragraphs, article action toolbars, combined dateline-and-reading-time headers, Google follow prompts, trailing social-follow lines, podcast host privacy footers, and colon-suffixed related-article headings across German, English, and Japanese reader HTML.
- Upgraded same-host `http://` links, images, enclosures, chapter URLs, and HTML `src`/`href`/`poster`/`srcset` attributes to `https://` when the feed itself uses HTTPS.
- Ignored rotating `?itok=` image query tokens during feed refresh comparisons so unchanged articles do not overwrite stored content.

## [0.67.6] - 2026-12-31

### Changed
- Updated development dependency `minimatch` from 11.0.10 to 11.0.31 (#113).

### Fixed
- Removed English and German newsletter intro blocks, inline account login prompts, and Japanese related-article markers from extracted reader content and teasers.
- Dropped standalone single-word section kickers before article text, separated short subheading blocks without terminal punctuation, and trimmed leftover leading dashes from derived leads.
- Deduplicated repeated opening paragraphs from 25 characters onward near the start of extracted articles.
- Stripped Japanese book-excerpt reprint notices, `posted at` datelines, leading media prefixes (`Video`, `Audio`, `Liveticker`), broadcaster follow promos, agency photo captions, and inline reading-time bylines from teasers and reader HTML.

## [0.67.5] - 2026-12-30

### Changed
- Updated web and build dependencies (`dompurify`, `lucide-react`, `i18next-browser-languagedetector`, `tsx`, `@vitejs/plugin-react`).

### Fixed
- Cached oversized remote images as unsupported instead of failing image requests repeatedly.
- Stripped sidebar related-article headings followed by duration-only lists anywhere in extracted reader content.
- Restricted the Japanese publish date pattern to literal `/`, `-`, `年`, and `月` separators instead of an unintended Unicode character range.

## [0.67.4] - 2026-12-30

### Fixed
- Prevented lead truncation from splitting on 1-2 digit ordinal dates, single-letter initials, and common German and English abbreviations while keeping 4-digit years as valid sentence endings.
- Stripped leading Japanese parenthesized update timestamps and article repost notices from derived teasers and snippets.

## [0.67.3] - 2026-12-30

### Fixed
- Skipped `h1`-`h6` headings when deriving plain article leads so differing page titles and inline subheadings do not leak into teasers, and separated consecutive list items without terminal punctuation with a middle dot.
- Stripped standalone short `Von`/`By` byline blocks, leading German date-time byline heads, `Bildquelle:` caption prefixes, `hide caption` toggles, press/contract release headers, and APOD boilerplate from derived teasers and snippets.
- Ignored generic publisher fallback images such as `npr_generic_image_300.jpg` and `default-og-image.png` during feed and meta image extraction so articles without real photos stay text-only.

## [0.67.2] - 2026-12-30

### Fixed
- Decoded fetched article HTML using the response `Content-Type` header or HTML `<meta charset>` before falling back to UTF-8, preventing mojibake on Shift_JIS and other non-UTF-8 pages.
- Removed raw text iframe embeds, leading kicker-plus-headline duplicates, empty trailing metadata labels, broken voting-widget counters, copyright tails, and repeated `Buy PR` badges from extracted reader content and teasers, and stripped inline photo credits, `weiterlesen auf` links, trailing `more…`, and ethics disclaimers from teasers.
- Tightened the illustration-credit teaser pattern and kept the feed icon HTML discovery fallback strictly on demand so polling and batch subscriptions issue no extra requests.
- Applied the all-white PNG icon check only to icons at least 8x8 pixels so 1x1 test images remain valid.

## [0.67.1] - 2026-12-30

### Fixed
- Separated line breaks with spaces when deriving plain article leads and stripped raw iframe embeds, login prompts, audio placeholders, table-of-contents labels, image credits, leading author bios, and Japanese paywall boilerplate from teasers.
- Stripped trailing publisher names and single category breadcrumbs from feed item titles when they repeat the feed title.
- Discovered icons from site HTML during on-demand feed icon lookups when no icon URL is stored, and rejected completely white PNG icons alongside transparent ones.

## [0.67.0] - 2026-12-29

### Added
- Added edition layout v2 support with `section` header blocks, asymmetric 2/3 + 1/3 `spread` blocks, and up to 40 blocks per layout.
- Added `?layoutVersion=2` negotiation on `GET /api/v1/edition`, `GET /api/v1/edition/state`, `GET /api/v1/edition/archive/:editionId`, and `POST /api/v1/edition/generate` with deterministic v2-to-v1 downgrade for older clients.

## [0.66.0] - 2026-12-29

### Added
- Made `group` optional on host settings extensions so ungrouped sections appear directly in the main settings navigation.

## [0.65.0] - 2026-12-29

### Added
- Added a browser appearance setting to hide unread article counts in the sidebar and feeds overview while keeping the Unread view accessible.

### Fixed
- Matched the MCP access-level selector height in settings to the adjacent action buttons.

## [0.64.0] - 2026-12-29

### Added
- Added `PATCH /api/tokens/:tokenId` and `PATCH /api/oauth-grants/:grantId` to switch personal access tokens and connected OAuth apps between read-only and read-write access without generating a new token or re-authorizing.
- Added an inline access-level selector to each personal access token and connected AI assistant row in MCP settings.

## [0.63.0] - 2026-12-26

### Security
- Moved Japanese phrase segmentation inside DOM sanitization and removed the DOMPurify `USE_PROFILES` override so the explicit tag and attribute allowlist is enforced and reader links keep `target="_blank"`.
- Added strict dimension and decompressed output limits before inflating PNG favicons and site icons.
- Blocked WebSub hub redirects and rejected private IP literals directly inside the public HTTP dispatcher.
- Added signed 30-day expiry timestamps to browser session cookies, strict rate limits on `/api/auth/security/reauth` and `/api/auth/security/mfa`, and a 1,024-character limit on password inputs.
- Streamed OAuth Client ID Metadata Documents with a 32 KB cap and stopped persisting unapproved clients during `POST /oauth/token`.
- Kept application files read-only for the `node` runtime user in the container image, dropped Linux capabilities with `no-new-privileges` in Docker Compose, and switched the Coolify template default to `ALLOW_SIGNUP=false`.

### Changed
- Optimized `GET /api/v1/edition/candidates` to filter hidden folders in SQL and use precomputed article leads without DOM parsing on the main thread.
- Replaced backtracking regular expressions in feed discovery and image source scanning with bounded linear scans.
- Bounded the article extractor worker queue, decoupled fetch and parse timeouts, and stopped killing healthy workers when HTTP clients abort short reader requests.
- Made server shutdown stop cron jobs and HTTP listeners first, drain active queues and archives, and close SQLite last.
- Consolidated web extension event listeners, cached date formatters per language, and debounced disk image cache index writes.

### Fixed
- Protected articles referenced by the last 8 days of archived editions consistently across article access, icon loading, feed unsubscribes, blocked-source purges, and cleanup.
- Re-checked bookmark, note, edition, and unread guards inside each asynchronous cleanup batch transaction before deleting items.
- Deduplicated existing change-log sequence numbers on upgrade and enforced uniqueness per user so paginated sync does not skip entries.
- Validated folder IDs strictly on `POST /api/folders/:folderId/read` so invalid IDs never mark all feeds as read.
- Prevented transient database or disk errors from permanently stopping the push outbox, poll queue, or image cache, and removed the 250 ms polling spin-loop in the full-text queue.
- Returned JSON error responses across `/api/*`, rejected refreshes on the system inbox, clamped future media-position timestamps to 5 minutes of clock skew, and guarded Mastodon and Bluesky self-thread grouping against reply cycles.
- Isolated the web audio player, offline snapshot, local storage, and service worker caches per account on logout and login, and stopped the service worker from overwriting the SPA shell with non-app pages.
- Fixed offline queue races, unreading an open article in the reader, chapter jumps and episode switches in the audio player, drag-reorder cancellation on `Escape`, and offline filters for `publishedSince` and `has:audio`, `has:video`, and `has:notes`.

## [0.62.0] - 2026-12-25

### Added
- Added `leadTitle`, `leadImageUrl`, and `leadImageFocus` to `GET /api/v1/edition/archive` (supporting `images=proxy` and falling back to the first illustrated article when the lead story has no image).
- Documented `GET /api/v1/edition/archive` and `GET /api/v1/edition/archive/:editionId` in the OpenAPI specification.

### Changed
- Raised `edition_history` retention from 32 to 64 editions per account.
- Protected articles referenced by the last 8 days of `edition_history` during retention cleanup and after feed unsubscribes so archived editions keep their original layout.

## [0.61.0] - 2026-12-25

### Added
- Stored `period`, `title`, `summary`, `overview`, and `layout` in `edition_history` and backfilled the active edition on upgrade.
- Added `GET /api/v1/edition/archive?days=7` to list past curated editions from the last 1 to 30 days (excluding the active issue) with story counts, read counts, and topic previews.
- Added `GET /api/v1/edition/archive/:editionId` to fetch a full archived edition with its items while filtering out deleted articles and stale overview or layout references.
- Advertised `edition.archive` in `GET /api/v1/meta`.

## [0.60.4] - 2026-12-23

### Fixed
- Aligned card metadata rows in the newspaper grid so badges, timestamps, and reading times sit on a consistent baseline.
- Cropped YouTube `hqdefault` thumbnails in the web app to remove black letterbox bars at the top and bottom.

## [0.60.3] - 2026-12-22

### Changed
- Lowered the minimum poll interval for `hnrss.org` feeds from 30 to 15 minutes while keeping the 3-second request gap.
- Updated media badges in the web app to match the native app style and cropped black letterbox bars on YouTube thumbnails.

### Fixed
- Replaced `lead_version <> ?` with indexed `<` and `>` bounds in the background lead backfill query so large databases avoid repeated full table scans and event-loop stalls.

## [0.60.2] - 2026-12-22

### Changed
- Added host pacing for `hnrss.org` (30-minute minimum interval, 3-second request gap) and `news.ycombinator.com` (15-minute minimum interval, 2-second request gap) to prevent rate-limit lockouts when polling multiple Hacker News feeds.
- Stripped standalone `Comments` labels, inline `hnrss.org` metadata, Hacker News subtext headers, and Y Combinator footers from article snippets and leads, and bumped `LEAD_VERSION` so stored leads refresh automatically.

## [0.60.1] - 2026-12-22

### Fixed
- Set test environment variables before dynamically importing the discussions module so CI runs without a local `.env` file.

## [0.60.0] - 2026-12-22

### Added
- Extracted item discussion links (`commentsUrl`) from RSS `<comments>`, Atom `rel="replies"`, and JSON Feed `comments_url` fields and exposed them on serialized items in the native API.
- Added `GET /api/v1/items/:id/discussion` to fetch and cache Hacker News comment threads on demand via the Algolia HN API, returning sanitized HTML and nested comment trees.
- Resolved `news.ycombinator.com` section URLs (`/`, `/news`, `/newest`, `/best`, `/ask`, `/show`) to their corresponding RSS feeds during feed discovery.

### Changed
- Stripped boilerplate comment links and `hnrss.org` metadata footers from Hacker News RSS entries in reader HTML while preserving Ask HN and Show HN post bodies.

## [0.59.0] - 2026-12-20

### Added
- Added OAuth Client ID Metadata Documents (CIMD) support for remote MCP clients, advertised via `client_id_metadata_document_supported` in OAuth server metadata and fetched through the SSRF guard.
- Added `outputSchema` and `structuredContent` to JSON MCP tools along with server `title`, `websiteUrl`, and `icons` metadata.

### Changed
- Enabled open CORS with exposed `WWW-Authenticate`, `Mcp-Session-Id`, and `MCP-Protocol-Version` headers on `/mcp` for bearer-authenticated browser MCP clients.
- Removed repeated repository documentation links from individual MCP tool descriptions.

### Fixed
- Set `openWorldHint: true` on `import_opml` because importing an OPML file polls external feed URLs.
- Requested article pictures in the web app without sending a `Referer` header.
- Kept the request gate gap timer referenced while waiters exist so queued polls do not stall on exit.

## [0.58.0] - 2026-12-18

### Added
- Added `readingMinutes`, `layoutImageUrl` and `layoutImageFocus` to the articles of `GET /api/v1/edition`, advertised as `edition.reading-minutes`, `edition.layout-image` and `edition.layout-image-focus`. `readingMinutes` counts 220 words or 450 Japanese characters per minute. `layoutImageUrl` is the feed picture or, without one, the first picture of the article text. `layoutImageFocus` is the point a picture is cropped around when its address names one (`fp-x` and `fp-y`, or `_fpx` and `_fpy` in the file name). Clients use these fields to set the same newspaper layout. `imageUrl` is unchanged.

### Changed
- Limited polling of `news.google.com` to one request at a time, a 2 second gap between requests and at most one poll per feed every 30 minutes, to stay below its rate limit.
- Showed small publisher thumbnails on newspaper cards in the web app on a blurred backdrop instead of hiding them.

## [0.57.6] - 2026-12-18

### Added
- Added `queue` and `cooldowns` to the `feed_poll_host_metrics` log line. `queue` lists the hosts with the most due poll jobs and how long they have waited. `cooldowns` lists the hosts currently held back by a rate limit and the time remaining.

## [0.57.5] - 2026-12-18

### Added
- Added a `feed_poll_network_error` log line, at most once per host and minute, with the underlying cause of a failed fetch (for example `ECONNRESET` or `UND_ERR_CONNECT_TIMEOUT`) and the time until it failed. The per-host poll metrics now count errors by cause.

## [0.57.4] - 2026-12-18

### Added
- Added per-host poll metrics to the log (`feed_poll_host_metrics`) with success counts, error counts by code and the last retry time for the hosts with the most errors.
- Added a `feed_poll_throttled` log line, at most once per host and minute, for HTTP 429 and 503 responses. It records the status, the `Retry-After`, `Server` and `Via` headers and the remaining host cooldown.

## [0.57.3] - 2026-12-17

### Added
- Added a toggle under Settings > Appearance to hide the FeedKeeper logo in the top bar so header navigation aligns flush on the left.

### Changed
- Kept the library sidebar and its `B` keyboard shortcut available on `/settings`, loading feeds and sections on direct visits.
- Split the Reading settings card into separate Reading, Offline & Notifications, and Apps cards.
- Replaced the App Store text buttons in Reading & Appearance and Devices with the localized Apple App Store badge.
- Aligned settings card header descriptions to the same size as the section header subtitle and inset inner card dividers from the left and right edges.

## [0.57.2] - 2026-12-17

### Fixed
- Stopped the page from scrolling horizontally under the open library sidebar when the article search toolbar docks at the top.

## [0.57.1] - 2026-12-17

### Changed
- Moved the library sidebar toggle out of the article and feed toolbars onto a vertically centered handle attached to the sidebar edge so it stays reachable on every page, including registered extension pages.
- Replaced the newspaper icon on All Articles in the library sidebar and the list icon on the Articles tab in the mobile bottom bar with the custom card-stack icon from the native FeedKeeper app.

## [0.57.0] - 2026-12-17

### Added
- Added a collapsible library sidebar across `/items`, `/feeds`, and registered extension pages, collapsed by default on desktop and reachable with the `B` keyboard shortcut.
- Added Today (filtered via `publishedSince` on `GET /api/items`), Unread, and Saved views plus registered extension pages directly in the library sidebar.
- Added Lucide-based section icons and the custom `feedkeeper.logo` mark, mapped to the existing SF Symbol names stored in `folders.icon_symbol`.
- Added a searchable, categorized section icon picker when creating or editing sections, supported by optional `icon_symbol` fields on `POST /api/folders` and `PATCH /api/folders/:folderId`.

### Changed
- Replaced the feed and section scope dropdown in the article toolbar with the sidebar toggle and moved desktop feed management into the sidebar footer and profile menu.
- Hid the top desktop navigation tabs when no extension pages are registered so standalone Core instances show only the brand link and profile menu in the header.
- Aligned German section labels across the web app to `Ressort` and `Ressorts`.

## [0.56.0] - 2026-12-17

### Added
- Added an optional `iconFill` flag to settings extension sections so host products can render filled brand marks alongside outlined navigation icons.

### Changed
- Redesigned the web settings page with a framed sidebar navigation card, a unified right-hand section container with header bar, and matched card heights.
- Standardized buttons and form inputs across settings pages to a shared 36 px height and updated toggle switches to a pill-shaped glass style.
- Replaced hand-drawn settings, navigation, profile menu, and reader icons with consistent 1.75-stroke Lucide-style icons.

## [0.55.4] - 2026-12-17

### Changed
- Replaced raw page-copy SQLite backups in `feedkeeper backup` with `VACUUM INTO` using file-backed temp storage and a bounded cache so backups drop freelist pages without spiking memory.
- Enabled `auto_vacuum = INCREMENTAL` on newly created database files and expanded scheduled cleanup to reclaim up to 4096 freelist pages per run when incremental auto-vacuum is active.

## [0.55.3] - 2026-12-17

### Fixed
- Upgraded stored feed item images when a later feed poll or full-text extraction provides a larger variant of the same image.
- Ignored CDN signing and format query parameters (`s`, `sig`, `signature`, `auto`, `format`, `fm`) when comparing image variants while keeping social-card overlays separate from clean photos.
- Passed extracted Open Graph hero images into full-text updates so articles without inline images still receive a full-resolution hero image.

## [0.55.2] - 2026-12-17

### Fixed
- Selected the largest `media:content` and `media:thumbnail` image variant by width instead of stopping at the first small entry in Media RSS feeds.
- Retried HTTP 403 article extraction requests once with a plain `FeedKeeper/<version>` User-Agent so full-text content and Open Graph hero images load from sites that reject `Mozilla/5.0` from non-browser TLS clients.

## [0.55.1] - 2026-12-17

### Changed
- Unified the web app favicon assets (`favicon.svg`, `favicon.ico`, 96x96 and 32x32 PNGs) and head link order.
- Raised the minimum host cooldown for HTTP 429 responses without a `Retry-After` or `RateLimit-Reset` header to 60 seconds (configurable via `POLL_RATE_LIMIT_COOLDOWN_MS`).

### Fixed
- Retried HTTP 403 feed downloads once with a plain `FeedKeeper/<version>` User-Agent when `POLL_USER_AGENT` is not overridden so feeds behind CDNs that reject `Mozilla/5.0` from non-browser TLS clients load again.
- Rejected unsupported Reddit and X/Twitter URLs during OPML imports and `POST /api/v1/subscriptions/batch` with `reddit_feeds_unsupported` and `x_feeds_unsupported` instead of creating failing feeds.

## [0.55.0] - 2026-12-15

### Changed
- Converted the article reader drawer, keyboard shortcuts overlay, reauthentication dialog, and mark-all-read confirmation to native `<dialog>` elements with backdrop scroll containment, light-dismiss support, and keyboard-only focus rings on close buttons.
- Synchronized the theme toggle with `<meta name="color-scheme">` and cross-tab storage updates, replacing duplicated dark-mode color rules with CSS `light-dark()`.
- Updated passkey sign-in to prefer `PublicKeyCredential.getClientCapabilities()`, `parseRequestOptionsFromJSON()`, and `toJSON()` with fallbacks, and to call `signalUnknownCredential()` on HTTP 404 verification responses.

### Fixed
- Hid the internal read-it-later inbox from `/api/feeds`, `/feeds`, OPML exports, and MCP feed listings while keeping it available on `/api/v1/sync` and `/api/v1/subscriptions` for native clients, and rejected edits or manual refreshes against the system inbox.
- Guarded Enter-to-save in the folder rename input against active IME composition so Japanese and other CJK input does not blur prematurely.
- Added label associations and autofill attributes (`username`, `name`, `new-password`) to the initial onboarding form.

## [0.54.2] - 2026-12-14

### Changed
- Updated `jsdom` to 31.2.0 (#95), `i18next` to 27.2.11 (#93), and `@fontsource/manrope` to 5.3.2 (#94).
- Updated build and type tooling dependencies `vite` to 8.4.2 (#96) and `@types/node` to 26.6.12 (#97).

## [0.54.1] - 2026-12-14

### Added
- Added the optional `POLL_USER_AGENT` environment variable to override the `User-Agent` header sent for feed polls, discovery, icon checks, and WebSub hub requests.

### Fixed
- Changed the default polling `User-Agent` to `Mozilla/5.0 (compatible; FeedKeeper/<version>; +https://github.com/visualfusion/feedkeeper)` so publishers behind CloudFront or similar WAF rules no longer reject feed polls with HTTP 403 (#92, thanks `@Duvieusam`).

## [0.54.0] - 2026-12-13

### Added
- Added `GET /api/v1/items/:id/icon` to discover, rasterize, and cache website favicons by origin for saved inbox items, with `ETag` and `304 Not Modified` support.
- Accepted optional `pageHtml`, `imageUrl`, and `description` fields on `POST /api/v1/inbox` so browser and share extensions can pass rendered page markup and metadata when a site blocks server-side fetching.

### Fixed
- Extracted `og:image`, `twitter:image`, and `og:image:secure_url` metadata in article parsing so inbox items without inline body images keep their hero image.
- Added fallback extraction for `POST /api/v1/inbox` when the server hits a consent wall, paywall, or bot block: the server parses client-supplied `pageHtml`, reuses matching subscribed feed items, and falls back to supplied description and image metadata.

## [0.53.1] - 2026-12-13

### Fixed
- The service worker no longer aborts uncached API requests after four seconds, preventing fresh logins from failing when the first article list takes longer to warm on the server.
- Parallel API requests that race with a session cache reset now retry twice instead of failing after a single retry.
- The article list retries once automatically after a transient network error before showing the retry prompt.

## [0.53.0] - 2026-12-13

### Changed
- Replaced the bordered desktop navigation pill with iconless, left-aligned underline tabs next to the FeedKeeper logo and a compact two-icon list and newspaper switcher.
- Redesigned the floating mobile bottom tab bar using pure CSS with higher glass translucency, specular edge highlights, a borderless sliding active lens, stronger active icons, and compact labels in light and dark modes.
- Show read and star action buttons on article cards and list rows only on hover or focus on pointer devices (`@media (hover: hover)`), while touch devices stay unchanged.
- Styled the article list date header with the same accent rule and top spacing as Your Paper for consistent tab switching.

### Fixed
- Updated folder and feed unread badges in the scope dropdown immediately when articles are opened, toggled, or marked as read on scroll without a page reload.

## [0.52.2] - 2026-12-13

### Changed
- Renamed the browser install prompt to `Install web app` across all locales (`de`, `en`, `ja`, `ru`) and added App Store links for the native iPhone, iPad, and Mac app in General settings under Reading and in Settings under Devices.
- Formatted platform names (`macOS`, `iOS`, `iPadOS`) in Settings under Devices, added platform-specific device icons, replaced duplicate platform labels with a compact app version badge beside each device name, and updated the subtitle to include Mac (`iPhone, iPad, or Mac`).

## [0.52.1] - 2026-12-13

### Fixed
- Rendered the "Mark all read" confirmation dialog in `ItemsPage` via `createPortal(..., document.body)` with `autoFocus` on the confirm button so it stays centered in the viewport above scrolled article lists instead of being offset by `.animate-page-fade`.

## [0.52.0] - 2026-12-13

### Added
- Added an opt-in per-browser toggle in General settings under Reading to mark unread text articles as read automatically once they scroll past the top of the viewport, using a debounced batch request (`POST /api/items/mark-read`) with offline queue support. Podcast episodes, YouTube and video items, saved articles, and search results are excluded, and a `Mark all read` button appears at the bottom of the list when unread items remain.
- Added an optional confirmation setting in General settings under Reading for "Mark all read" (enabled by default across the toolbar button, list-end button, and `Shift+A` shortcut). Disabling it marks all displayed items as read immediately without a confirmation dialog.

## [0.51.7] - 2026-12-12

### Changed
- Rewrote Japanese UI strings in the web reader (`web/src/i18n/locales/ja.json`), OAuth authorization pages (`server/src/oauth/pages.ts`), and built-in feed recommendation descriptions (`server/src/feeds/feedListsData.ts`) for natural native phrasing, consistent katakana long-vowel orthography (`ブラウザー`, `フォルダー`, `フィルター`, `サーバー`, `プレーヤー`, `ユーザー`, `コネクター`), and unified `Web` notation, backed by automated locale terminology checks (`web/test/locales.test.mjs`).

## [0.51.6] - 2026-12-11

### Fixed
- Retained origin host permits across HTTP redirects in `ArticleWorkPool` so parallel jobs from the same source host do not collide on a shared redirect target (`source_busy`), and capped `deferred` retries in `fullTextQueue` with exponential backoff to prevent infinite retry loops from starving the queue.
- Added batched async deletion (`runCleanupAsync`) for the nightly 03:00 database cleanup scheduler and replaced blocking full `VACUUM;` calls on large databases with `PRAGMA optimize;` and `incremental_vacuum` so health checks stay responsive during housekeeping.

## [0.51.5] - 2026-12-08

### Changed
- Marked podcast and video items with a media enclosure (`enclosure_url`) as `feed_only` on ingest and excluded them from automatic background full-text scheduling so long episode transcripts are not fetched. Migration `0056_media_items_feed_only.sql` clears previously extracted `full_content_html` on enclosure items and bumps `content_revision` so clients refresh to the lighter feed show notes.

## [0.51.4] - 2026-12-08

### Fixed
- Replaced quadratic `range.toString()` offset scans (`charsBefore`) and nested `querySelector` calls (`leafBlocks`) in `contentNoise.ts` with linear `TreeWalker` passes, cutting processing time for large podcast transcripts and long articles from several seconds to under half a second.
- Added `warmReaderHtmlForResponse` so `/api/items` and `/api/v1` endpoints cancel queued or running worker cleaning tasks immediately when the client closes the connection.

## [0.51.3] - 2026-12-07

### Fixed
- Rewrote `listItemsForUser` and non-FTS `searchItemsForUser` to scope by user subscriptions, bookmarks, and notes via covering indexes (`idx_items_feed_eff_pub_v2`, `idx_items_feed_created` in `0055_items_query_indexes.sql`) instead of scanning all items across all accounts, and added `idx_items_fulltext_pending` for `scheduleFullTexts`.
- Persisted `extraction_status = 'feed_only'` on insert and when `cachedFullText` serves Bluesky and Mastodon posts so they do not re-enter `full_text_jobs` every 15 seconds.

### Changed
- Offloaded reader HTML cleaning and full-text post-processing to workers via `warmReaderHtml` (`ExtractorWorkerPool`) for uncached API item batches, raised `readerCache` capacity with a 32 MiB memory cap and 512 KB passthrough guard, and moved extracted plain-text length and lead/gallery calculation into the extraction worker.

## [0.51.2] - 2026-12-07

### Fixed
- Extracted the optional two-letter country code from Apple Podcasts URLs (`/de/podcast/...`) via `applePodcastCountry` and passed `country=...` to the iTunes lookup API so region-specific podcasts resolve reliably.
- Added SQLite triggers (`trg_changes_feed_icon_insert`, `trg_changes_feed_icon_update` in `0054_sync_feed_icons.sql`) so clients receive a `subscription` sync change whenever a feed's cached icon hash is stored or updated.
- Hardened HTML tag stripping in the Mastodon adapter (`stripHtmlTags`) and updated `README.md`.

## [0.51.1] - 2026-12-07

### Changed
- Removed the discontinued `.rss` URL rewrite for `reddit.com` from `platformFeedCandidates` and excluded `reddit.com`, `x.com`, and `twitter.com` from Fediverse discovery.
- Rejected direct subscription and feed-URL updates to `x.com` / `twitter.com` (`x_feeds_unsupported`) and `reddit.com` (`reddit_feeds_unsupported`) before creating empty feeds, with localized explanations in the web reader (`en`, `de`, `ja`, `ru`).
- Updated `feedErrorMessage` to show the Reddit discontinuation and blocking notice on HTTP `403`, `404`, `410`, and `429` for existing `reddit.com` subscriptions.
- Updated `README.md` to document why X and Reddit are not supported directly due to provider restrictions and noted external RSS bridge compatibility.

## [0.51.0] - 2026-12-07

### Added
- Added a native Mastodon and Fediverse API adapter that automatically resolves Mastodon profile feeds (`/@user.rss` or `/@user`) and hashtag feeds (`/tags/<tag>.rss` or `/tags/<tag>`) via the public `/api/v1` REST API, with RSS/Atom fallback on unsupported instances.
- Used the Mastodon account avatar (`account.avatar`) as the primary feed icon (syncing it synchronously when missing) instead of falling back to the instance favicon or assigning the avatar as article `artworkUrl`.
- Merged Mastodon self-reply threads chronologically in the reader, formatted polls with results, preserved content warnings (`spoiler_text`), and rendered link preview cards (`card`), quotes (`quote`), and boosts (`reblog`).
- Extracted Mastodon videos and `gifv` clips as `video/mp4` enclosures with `preview_url` thumbnails and duration, audio clips with artwork, and attached images with alt text.
- Marked Mastodon status URLs as `feed_only` so clients display the full post directly without attempting SPA full-text scraping or showing unavailable-article banners, and guarded RSS/Atom fallback feeds against treating Mastodon `/accounts/avatars/` images as hero artwork.

## [0.50.3] - 2026-12-07

### Fixed
- Resolve `cdn.bsky.app` avatar and post images to ATProto `getBlob` URLs (`bsky.social/xrpc/com.atproto.sync.getBlob`) so server-side icon, image proxy, and offline archive fetches avoid datacenter `403` blocks, and match image URLs between the article body and hero deduplication.
- Serve Bluesky video enclosures as `video/mp4` via ATProto `getBlob` (with `.m3u8` fallback), recognize `.m3u8` and `application/x-mpegurl` enclosures as video across the web app (`NewspaperGrid`, `ItemsPage`, `MediaPlayer`, `ArticleReaderModal`), and include `icon_hash` cache-busting on web feed icons.
- Trigger synchronous Bluesky avatar sync whenever `feed_icons` has no stored icon, and replace legacy `cdn.bsky.app` item hero URLs on poll.

## [0.50.2] - 2026-12-07

### Fixed
- Mark Bluesky posts (`bsky.app/profile/*/post/*`) as `feed_only` so clients display the full post directly without showing "The full article is not available right now" or attempting SPA extraction.
- Stop setting `artworkUrl` on Bluesky feeds and clear stale `artwork_url` values on poll so text-only posts do not inherit the profile avatar as an article hero image.
- Refresh Bluesky avatar icons synchronously on upgrade without waiting for HTML icon discovery so the profile avatar appears on the first sync.

## [0.50.1] - 2026-12-07

### Fixed
- Update `dompurify` from `3.4.17` to `3.5.1` to address two `SAFE_FOR_TEMPLATES` template-reassembly bypass advisories.

### Changed
- Update development dependencies `@types/react` (`19.3.3`), `vite` (`8.4.1`), and `globals` (`17.15.0`).

## [0.50.0] - 2026-12-07

### Added
- Add a native Bluesky feed adapter for profiles (`bsky.app/profile/<handle>` and `/rss`), custom feeds (`/profile/<handle>/feed/<rkey>`), and lists (`/profile/<handle>/lists/<rkey>`) via Bluesky's public ATProto AppView API (`public.api.bsky.app`), supporting profile avatars as feed icons, UTF-8 byte-offset facets (links, `@mentions`, `#hashtags`), images with alt text, external link preview cards, quote posts, HLS videos, repost labels, and chronological self-thread merging.
- Derive a headline from the first line or sentence of item text across RSS, Atom, and JSON Feeds when a feed item has no `<title>` (such as Bluesky, Mastodon, and microblog feeds).

### Changed
- Recognize `application/x-mpegurl`, `application/vnd.apple.mpegurl`, and `.m3u8` enclosures as video rather than audio in `detectFeedKind`.

## [0.49.0] - 2026-12-04

### Added
- Add the `feedkeeper setup` CLI command (`docker compose exec -it feedkeeper feedkeeper setup` or `npx feedkeeper setup`) to create the first admin account from the terminal, with a `feedkeeper` binary shipped in the Docker image and a FeedKeeper banner in the setup prompt.

### Changed
- Document how to create the first admin account from the terminal in Docker in the README quick start.

## [0.48.3] - 2026-12-03

### Changed
- Offload large feed payloads (`>= 32 KB`) and batch lead/gallery extraction for incoming articles (`>= 5` new items) to the worker pool instead of blocking the main HTTP event loop.
- Reduce `UPSERT_BATCH_SIZE` and the lead backfill batch size from `50` to `15`, and store precomputed leads during `INSERT` to avoid extra round-trips during large imports.

## [0.48.2] - 2026-12-02

### Changed
- Batch feed item upserts in a single SQLite transaction, cap items processed per poll cycle, and bound SQLite WAL growth for steadier polling under load.
- Add composite index migration `0053_items_feed_published_title_idx.sql` to speed up feed item lookups.

## [0.48.1] - 2026-12-02

### Fixed
- Add dedicated rate limits to `GET` and `POST /websub/callback/:token`, validate `hub.challenge` against a strict character allowlist, and set explicit `text/plain; charset=utf-8` and `X-Content-Type-Options: nosniff` response headers.
- Rewrite `parseDimension` in `feedParser.ts` to trim and bound input before matching, preventing polynomial regular expression backtracking on malformed dimension attributes.

### Changed
- Update `fast-xml-parser` to `5.12.1` (GHSA-7cfw-w2rf-f3jc) and the transitive development dependency `minimatch` from `11.0.5` to `11.0.10` (GHSA-cf2h-pxjq-68xw / CVE-2026-140008).

## [0.48.0] - 2026-12-01

### Added
- Add WebSub (PubSubHubbub) push subscriptions (migration `0052_websub.sql` creates `websub_subscriptions` on startup). Public HTTPS deployments discover `hub` and `self` links via HTTP `Link` headers, Atom/RSS markup, and JSON Feed `hubs`, subscribe with per-feed secrets, renew leases in the background, and ingest HMAC-verified pushes at `/websub/callback/:token`. Local deployments without a public HTTPS `PUBLIC_URL` keep WebSub inactive unless `WEBSUB_ENABLED=true` is set.

## [0.47.13] - 2026-12-01

### Fixed
- Avoid creating duplicate items when a feed changes an article's GUID while its title and publication timestamp remain the same.

### Changed
- Update React Router, SimpleWebAuthn, i18next, and development dependencies, and update the transitive `cross-spawn` dependency to address a Windows command injection vulnerability.

## [0.47.12] - 2026-11-26

### Changed
- Mark MCP edition publishing as potentially destructive because it replaces the active edition, and require clients to supply the current revision and an idempotency UUID (`expectedRevision` and `requestId`) and confirm replacement with the user.

### Upgrade notes
- MCP clients calling `publish_edition` must provide `expectedRevision` and `requestId`.

## [0.47.11] - 2026-11-26

### Added
- Add MCP Registry ownership metadata to the npm package for a separate self-hosted Core listing.

### Fixed
- Preserve `data-media` and `data-source` attributes on links during HTML sanitization (while stripping other `data-*` attributes when `ALLOW_DATA_ATTR: false` is set) so inline media cards and paywall links render in the web reader.

## [0.47.10] - 2026-11-26

### Fixed
- Normalized width, aspect-ratio, and focal-point filename suffixes (such as `_w960_r1.5_fpx…`) in `heroImage` and `sanitizeHtml`, and cleared empty `<picture>` wrappers to remove duplicate responsive hero images and their captions.
- Stripped sidebar headings in `<p>` elements followed by `<ul>` or `<ol>` lists that only contain reading-time tokens (such as `1 Min`, `4 Min`) in the second half of an article.
- Clicking an article card in the web reader list no longer activates the keyboard focus outline; the focus ring now appears only during keyboard navigation (`J`/`K`, arrow keys).

## [0.47.9] - 2026-11-26

### Added
- Clicking the source domain under a feed row on the Feeds page now opens the original publisher website in a new tab (`rel="nofollow noopener noreferrer"`), while clicking the feed name still opens its articles.
- Clicking an article headline inside the web reader drawer opens the original article URL in a new tab.

### Changed
- Notification and badge count toggles in feed settings now adapt their wording for podcast and video feeds instead of referring to articles.

### Fixed
- Unwrapped embedded original URLs from image proxies (`?url=…`, `?src=…`, `/https://…`) in `sanitizeHtml` and `comparableImageKey`, and removed orphaned `<figure>` elements with captions when a duplicate hero image is stripped.
- Added a `--c-link` CSS variable (`#7db3f5` in dark mode) for readable links inside `.reader-content`.
- Hid the reading time badge in `ArticleReaderModal` when the displayed text has fewer than 40 words.

## [0.47.8] - 2026-11-26

### Added
- Feeds in the article list scope dropdown (`CustomSelect`) now display their favicon next to the feed name in both the trigger and options list.
- Added support for an optional `<meta name="feedkeeper-languages">` tag to restrict available UI languages in `i18next` and `LanguageSwitcher` (defaults to all supported languages for self-hosting).

### Fixed
- Quick-filter chips (`Audio`, `Video`, `Notes`) now appear only when the search input is focused or active, align left-justified beneath the search field on desktop, and stay visible above the docked sticky toolbar backdrop.

## [0.47.7] - 2026-11-26

### Added
- Added English boilerplate patterns in `patterns/boilerplate/en.ts` to strip recurring newsletter footer chrome from platforms such as Substack, Ghost, and Beehiiv (action links like "View in browser", "Subscribe now", "Share this post", "Forwarded this email?", and subscription notices) across whole blocks, inline links, and `<br>`-separated footer lines (thanks to @TariQMah in #78).

### Fixed
- Moved consent and full-text extraction notices below the article excerpt in `ArticleReaderModal` and hid the reading time badge on media items, consent walls, and short excerpts to match the native app.
- Hid the list/newspaper view switcher on podcast and video feeds in `ItemsPage` since those feed kinds use dedicated media layouts.

## [0.47.6] - 2026-11-26

### Fixed
- Set `Referrer-Policy: strict-origin-when-cross-origin` on the server and YouTube `<iframe>` elements so `youtube-nocookie.com` embeds receive the origin header and play instead of showing Error 153.
- Automatic reader extraction no longer shows a red error banner on failure or runs on podcast and YouTube items; manual full-text failures now render a neutral notice matching the consent-wall style.
- Replaced chained `.replace()` calls in `plainDescription` with a single-pass entity map (resolves CodeQL `js/double-escaping`).

## [0.47.5] - 2026-11-26

### Added
- Opening a YouTube feed item in the web reader modal now displays a 16:9 thumbnail preview with a play button that loads `youtube-nocookie.com` inline on click, and marks YouTube items in list and newspaper cards.
- Added support for Atom `<link rel="enclosure">`, `<media:content>` arrays and `<media:group>` blocks, `.flac` audio files, and `application/ogg` MIME types.

### Fixed
- Added `media-src 'self' https: http:` and `frame-src 'self' https://www.youtube-nocookie.com https://www.youtube.com` to the Content Security Policy so external podcast and video streams and inline YouTube embeds play in Safari and other browsers.
- `PodcastEpisodeList` now falls back to show artwork or icons, `MediaShowHeader` strips HTML tags from show descriptions, `NewspaperGrid` renders media chips, and `AudioPlayerContext` reapplies playback speed on metadata load and clears playing state on media errors.

## [0.47.4] - 2026-11-26

### Fixed
- Recorded a 7-day failed extraction attempt when `SsrfBlockedError` is raised so article URLs resolving to non-public addresses no longer stay `pending` and re-enter the background queue every 15 seconds.
- Deduplicated subscribed feeds before scanning, capped per-feed background scheduling to 10 recent pending items per batch so high-volume feeds cannot monopolize the queue, and added a 5-second refill cooldown in `pump()` to prevent tight SQLite/JS rescanning loops.
- Applied exponential backoff (up to 24 hours) after 3 consecutive poll errors in `PollQueue.run()` and `seedDue()` so permanently broken or rate-limited feeds stop consuming poll slots every 15 minutes.

## [0.47.3] - 2026-11-25

### Fixed
- Unwrapped `rss-parser` array values in `extractXmlMediaDescription` so YouTube `<media:description>` text is stored, and stopped retaining legacy `youtube.com/v/...` Flash embed URLs over new `<media:thumbnail>` URLs on item updates.

## [0.47.2] - 2026-11-25

### Fixed
- Ignored non-image `<media:content>` types (such as legacy `application/x-shockwave-flash` video embeds) so `<media:thumbnail>` is stored as the item image, and extracted `<media:description>` from `<media:group>` as `contentSnippet` and `contentHtml`.

## [0.47.1] - 2026-11-25

### Fixed
- Extended `trg_changes_feed_update` (database migration `0051_sync_feed_media_metadata.sql`, applied automatically on startup) to emit subscription sync updates when `description`, `artwork_url`, or `detected_kind` change, and skipped conditional `ETag` and `Last-Modified` validators once for feeds still missing both show artwork and description.

## [0.47.0] - 2026-11-25

### Added
- Added automatic `detected_kind` classification (`article`, `audio`, `video`) with optional per-feed `kind_override`, show `description` and `artwork_url` extraction (`<itunes:image>`, YouTube channel `og:image` and `og:description`), and episode-level `<itunes:image>` support for podcast artwork (database migration `0050_feed_media_metadata.sql`, applied automatically on startup).
- Added a persistent mini and full web audio player with playback speed, 15s/30s skip, and position resume, plus a dedicated podcast episode list (`PodcastEpisodeList`), a 16:9 `VideoFeedGrid` with equal-height cards, and feed-kind-adapted filter labels and counts.

## [0.46.1] - 2026-11-25

### Fixed
- Replaced the regular expression tokenizer in `searchQuery.ts` with a linear character scanner to eliminate potential regex backtracking on malformed quoted inputs.

## [0.46.0] - 2026-11-25

### Added
- Track per-user audio and video playback positions in `item_media_positions` with last-write-wins timestamp resolution, automatic reset to `0` (`completed`) at the end of an episode, `PUT /api/v1/items/:id/media-position` and `PUT /api/items/:itemId/media-position` endpoints, and automatic resume and save in the web player.
- Support `has:audio`, `has:video`, `has:media`, `has:notes`, `is:unread`, `is:read`, `is:starred`, and `feed:` operators in article search (including operator-only queries without free text) plus quick filter chips (`Audio`, `Video`, `Notes`) in the web app.
- Update feed URLs automatically on unambiguous permanent redirects (`301` and `308` leading to a valid feed), and run best-effort feed auto-discovery on `410 Gone` responses to surface a one-click `accept-move` suggestion in the API and web app.
- Apply database migration `0049_media_positions_and_feed_moves.sql` automatically on startup.

## [0.45.0] - 2026-11-25

### Added
- Add web reader keyboard shortcuts for list navigation (`J`/`K` or `↓`/`↑`), opening articles (`Enter`/`O`), list actions (`M` for read/unread, `S` for save, `V` for open in browser), search focus (`/`), feed refresh (`R`), mark all read (`Shift+A`), and a `?` shortcuts modal (also available from the account menu) in English, German, Japanese, and Russian.
- Add read-only CLI diagnostics (`npx feedkeeper doctor`, `npm run doctor`) to check Node.js version, `SESSION_SECRET`, `PUBLIC_URL`, writable data/archive/cache paths, free disk space, and SQLite integrity (`PRAGMA quick_check` and applied migrations).

### Changed
- Bind browser opening in the article modal to `V` to match the native apps (keeping `O` as a fallback), and ignore shortcuts when modifier keys or editable fields are active.

## [0.44.3] - 2026-11-25

### Changed
- Load social and video embed host and URL schemes from a versioned snapshot of the [oEmbed provider registry](https://oembed.com/providers.json) (`server/src/feeds/content/patterns/providers.json`, refreshable via `npm run update:oembed-providers`) alongside custom rules for Threads, Facebook, `twitter.com`, and Mastodon, and add Flickr support, contributed by [@Aaqibhafeezkhan](https://github.com/Aaqibhafeezkhan) in [#70](https://github.com/visualfusion/feedkeeper/pull/70).

## [0.44.2] - 2026-11-25

### Fixed
- Stop immediate 3-attempt retries on `could_not_extract_content` results, raise background cooldowns for `failed`, `bot_blocked`, and `timeout` items to 7 days, and limit the background full-text planner to `pending` items (within the last 14 days for standard auto-mode subscriptions).
- Add a 256 MB V8 old-space limit (`resourceLimits`) to article extraction workers and recycle each worker thread after 250 tasks (`EXTRACTOR_WORKER_MAX_TASKS`).

## [0.44.1] - 2026-11-23

### Fixed
- Update `better-sqlite3` from `13.0.3` to `13.2.0` in [#75](https://github.com/visualfusion/feedkeeper/pull/75) to fix `process.report.getReport()` hangs on Linux musl, and update `@modelcontextprotocol/sdk` from `1.32.1` to `1.32.2` in [#74](https://github.com/visualfusion/feedkeeper/pull/74).
- Defer module imports in `mediaEnclosures.test.ts` until `SESSION_SECRET` is configured so the test suite passes without a `.env` file.

### Changed
- Update `eslint` from `10.14.0` to `10.15.0` in [#71](https://github.com/visualfusion/feedkeeper/pull/71) and `typescript-eslint` from `8.72.1` to `8.73.0` in [#72](https://github.com/visualfusion/feedkeeper/pull/72).

## [0.44.0] - 2026-11-23

### Added
- Extract audio and video enclosures (`<enclosure>`, `itunes:duration`, JSON Feed `attachments`) and `podcast:chapters` (`GET /api/items/:id/chapters`), display episode durations in article lists, and embed an HTML5 audio/video player with clickable chapter markers in the web reader.
- Add `enclosure_url`, `enclosure_type`, `enclosure_duration_seconds`, and `chapters_url` columns to `items` via migration `0048_item_media_enclosures.sql`.

### Fixed
- Update `express` from `5.2.1` to `5.3.0` in [#73](https://github.com/visualfusion/feedkeeper/pull/73) to include upstream `qs` security fixes (`CVE-2026-2391` / `GHSA-w7fw-mjwx-w883`).

## [0.43.0] - 2026-11-22

### Added
- Add Russian localization (`ru`) for the web reader, settings, onboarding, OAuth sign-in and consent screens, and push test notifications, contributed by [@SadmL](https://github.com/SadmL) in [#69](https://github.com/visualfusion/feedkeeper/pull/69).
- Add `ru` translations for built-in feed list titles, list descriptions, and feed descriptions alongside English, German, and Japanese, and accept `ru` in `GET /api/v1/feed-lists` (including `N+1` in Science).

## [0.42.6] - 2026-11-22

### Added
- Exempt at least the newest `30` entries per feed (`RETENTION_MIN_ITEMS_PER_FEED` / `retentionMinItemsPerFeed`) from age-based cleanup (`retentionReadDays` and `retentionMaxDays`), expose `minItemsPerFeed` in `/api/v1/meta`, and set the default `retention_min_items_per_feed = '30'` via migration `0047_retention_min_items.sql`.

### Fixed
- Extract `<media:thumbnail>` and `<media:content>` from `<media:group>` in Atom feeds so YouTube channels and similar Media RSS feeds keep their preview images.

## [0.42.5] - 2026-11-22

### Fixed
- Ignore `media:content`, `media:thumbnail`, and inline feed `<img>` tags smaller than `100 px`, `avatars.githubusercontent.com` URLs, and avatar, icon, or emoji classes as article hero images so GitHub release, commit, and activity feeds do not display stretched profile avatars.
- Clear stored `avatars.githubusercontent.com` hero URLs from existing items and bump `content_revision` via migration `0046_drop_avatar_hero_images.sql` so synced clients update automatically.

### Changed
- Pass `ARCHIVE_PATH`, `CLIENT_IP_HEADER`, and `OAUTH_ALLOWED_REDIRECT_HOSTS` through `compose.yaml`, and document plural rules and server localization touchpoints in `docs/translating.md`.

## [0.42.4] - 2026-11-22

### Added
- Display feed fetch errors directly inside empty or failing feed views (`ItemsPage`) and clarify Reddit `429` blocks in English, German, and Japanese instead of claiming automatic retries will succeed soon.

### Fixed
- Bound batch subscription array iteration to `MAX_SUBSCRIPTION_BATCH` and replace a dynamic `console.warn` format string in `archive.ts` with a fixed format string.
- Remove a redundant variable initialization in `extractorParser.ts`.

## [0.42.3] - 2026-11-21

### Changed
- Run JSDOM, content cleanup rules, and Readability parsing in a dedicated worker-thread pool (`EXTRACTOR_WORKERS`, default `2`, 15s parse watchdog) so heavy pages and bulk imports do not stall the HTTP event loop.
- Limit `subscribeToFeed` to wait up to `POLL_SUBSCRIBE_WAIT_MS` (default `8000`ms) for the initial feed poll and return immediately while slow publishers finish in the background queue.
- Increase the in-memory cleaned reader HTML cache from 300 to 600 entries.

## [0.42.2] - 2026-11-21

### Added
- Unwrap Reddit Atom feed layout tables into standard reader paragraphs and thumbnails, remove the forum footer chrome (`submitted by /u/…`, `[link]`, `[comments]`), and preserve external link targets for link posts.
- Evaluate `X-RateLimit-Remaining` and `X-RateLimit-Reset` headers across feed responses (including `200 OK` and `304`) to defer hosts before hitting `429` limits.

### Fixed
- Pass the feed list label when subscribing during onboarding.

## [0.42.1] - 2026-11-20

### Fixed
- Feed summaries no longer show leading image filenames or copyright credits after update labels, including credits with abbreviated names.

## [0.42.0] - 2026-11-20

### Added
- FeedKeeper now discovers, validates, and polls JSON Feed v1 and v1.1 (`application/feed+json`), including feed icons, authors, HTML/text content, summaries, and cover/attachment images.
- Paste links to YouTube channels (`/channel/UC...` and `/@handle`), Bluesky profiles, Mastodon/Fediverse handles (`/@user`), GitHub repositories/releases/commits, Substack profiles/publications, and Codeberg repositories to subscribe directly.

## [0.41.0] - 2026-11-19

### Added
- Per-feed notification and app icon count settings stay visible in browsers without Web Push or Badging API support. You can manage notification preferences from any browser.
- Hosted integrations can add native devices to the same feed notification queue used by Web Push.

## [0.40.0] - 2026-11-19

### Added
- Web hosts can register signed-in pages in the desktop navigation and mobile tab bar. Pages can open articles in the built-in reader and use the web app's Japanese line breaking.

## [0.39.0] - 2026-11-19

### Added
- Curated editions now support reader feedback via `GET`, `POST`, and `DELETE /api/v1/edition/feedback` (feature `edition.feedback`). The endpoint stores per-article up/down votes (`+1`, `-1`, `0`) with denormalized feed and title-keyword signals that survive retention cleanups and decay with a 30-day half-life.
- The `get_edition_candidates` MCP tool now returns `readerPreferences` (`likedSources`, `dislikedSources`, `likedTopics`, `dislikedTopics`), and candidate scoring applies bounded feedback multipliers without modifying chronological feed timelines.

## [0.38.6] - 2026-11-19

### Fixed
- Edition selection now filters out rephrased follow-ups and duplicate coverage of the same developing story using significant title-word overlap, with stricter matching within the same source.

## [0.38.5] - 2026-11-17

### Fixed
- Article extraction no longer mistakes a "most read" ranking block, marked by its analytics label, for the article on pages whose story is short.
- Reader cleanup removes more page chrome at the start of a story: numeric dates (`2026-11-17`, `2026.11.17 Tue`, `2026年11月17日 17時54分`, also printed twice), relative ages (`4 minutes ago`, `vor 4 Minuten`, `4分前`), section kickers (`NEWS | Sound`), pager counts (`1 / 1`), a date followed by its category link, and a link that only repeats the headline with a label or time.
- Reader cleanup removes the tag cloud at the foot of a page (`Tags`, `Schlagwörter`, `注目ワード`) together with the navigation below it.
- A video link saved with a player's technical name as its label (`vimeo-player`, `YouTube video player`) now shows the platform name instead.

## [0.38.4] - 2026-11-17

### Fixed
- Articles removed by retention no longer come back as new, unread articles (with a push notification) on the next poll while their feed still lists them. The server remembers removed articles per feed and forgets them once the feed stops listing them for 90 days or loses its last subscriber.
- A subscriber's poll interval now applies to their own subscription only. A shared feed polls at the shortest interval any of its subscribers chose, so one account can no longer slow a feed down for everyone else on the instance.
- Saving an article now works for every article a person may open, such as an article of their edition or one with their note from a feed they have left. Before, the save was confirmed but not stored.
- Changing a subscription's feed URL no longer fails with a server error when another account adds the same feed while the new address is being checked.

### Security
- Account signup is limited to five attempts per address and hour on instances with open registration.

## [0.38.3] - 2026-11-16

### Fixed
- Article extraction now converts single-paragraph consent notices containing embedded video or social links into marked media cards, strips `<a-opt-in>` wrappers and "with your consent" embed notices, and removes Google News / Google Play badge images and trailing app-download calls.
- Reader cleanup now removes orphaned newsletter signup boxes, standalone ad-label sections, leading author profile avatars, orphaned recommendation headings with adjacent horizontal rules, standalone media type labels (`Bildbeitrag`, `Bild`, `Photo`, `写真`), and standalone image filenames shown as headings or links.

## [0.38.2] - 2026-11-16

### Changed
- Updated runtime and build dependencies (`otpauth` `9.6.0`, `jsdom` `31.0.1`, `i18next` `27.1.3`, `vite` `8.3.8`, `@tailwindcss/vite` `4.3.5`).

## [0.38.1] - 2026-11-15

### Fixed
- Article extraction removes trailing author social follow lines (`Follow …: X/Twitter, Bluesky, …`), orphaned trailing recommendation headings (`Top Stories`, `Topaktuell`, `関連記事`, and related titles), leading author bio cards when the feed already names the author, and empty leading bylines that only contain a date and a comment link.

## [0.38.0] - 2026-11-15

### Added
- Japanese text across the web app (headlines, excerpts, newspaper cards, and reader view) is now segmented into natural phrases with BudouX and `Intl.Segmenter`, so lines wrap without breaking words apart on WebKit and Safari.
- Included third-party open-source license attributions (`THIRD-PARTY-LICENSES.md`, including the full Apache License 2.0 notice for BudouX) in the repository, Docker image, and npm package.

### Fixed
- Article extraction removes leftover gutted lists, wrapped sidebar headings, and inline breadcrumb trails near the start of articles, and matches hidden state declarations without dynamic regular expressions.
- Normalized remaining English web terminology (`canceled`) and updated `fast-xml-parser` to `5.12.0`.

## [0.37.0] - 2026-11-15

### Changed
- Japanese localization across the web app and OAuth consent pages uses consistent terminology and punctuation (`ログイン` / `ログアウト` for sign-in and sign-out, `フォルダー` for folders, `購読` for subscriptions, `二要素認証` for two-factor authentication, `ワードフィルター` for word filters, and full-width Japanese punctuation without stray ASCII spaces).

### Fixed
- Background full-text extraction pauses a source host for 30 minutes after three HTTP 401/403 responses within five minutes and drops already queued background jobs for that host, so sources that block automated fetches do not occupy the extraction queue. On-demand extraction in the reader remains unaffected.

## [0.36.11] - 2026-11-13

### Fixed
- Article extraction removes hover cards shown only on mouseover (such as author boxes with a "Read Full Bio" link), empty table-of-contents headings meant for client-side scripts, and comment-box headings ("What do you think so far?"). It also removes "preferred source on Google" prompts written without the site name, including links inside short lines or in front of images. Already stored articles are cleaned when they are fetched again.

## [0.36.10] - 2026-11-11

### Fixed
- The article list falls back to all feeds instead of staying empty when a remembered or linked feed or folder filter points to a deleted feed or folder.

## [0.36.9] - 2026-11-11

### Changed
- Reissued 0.36.8 from GitHub-verified commits with a new npm package version and matching image provenance. No application behavior changed.

## [0.36.8] - 2026-11-11

### Changed
- Web app typography follows Japanese typesetting rules: texts with kana carry `lang="ja"` in the article reader, the interface uses Japanese system fonts, lines break without leading punctuation and by whole phrases where the browser supports it, and letter spacing is not narrowed.

### Fixed
- Long Japanese leads and excerpts truncate at a sentence end or comma instead of mid-word. Stored leads are re-derived once.

## [0.36.7] - 2026-11-09

### Fixed
- Hardened lazy-image attribute URL sanitization with URI encoding in article extraction.
- Added parameter type guards against tampering on avatar upload endpoints.
- Switched challenge token digests to keyed HMAC SHA-256 to isolate ephemeral high-entropy tokens.

## [0.36.6] - 2026-11-09

### Fixed
- Resolved GitHub CodeQL security scanning alerts across request routing, XML/HTML content sanitization, and workflow automation.
- Hardened lazy-image loading and iframe link card conversions against DOM-based XSS through strict URL protocol validation.
- Replaced polynomial regular expressions in OAuth resource checks and tag strippers with iterative, deterministic string processing.
- Added explicit rate limiters to MCP endpoint handlers and OAuth consent routes.
- Enforced origin and cross-site request validation (CSRF defense) for cookie-authenticated state-changing requests.
- Added runtime buffer type validation for avatar upload handling.
- Restricted top-level GitHub Actions permissions in CI to read-only content access.

## [0.36.5] - 2026-11-09

### Added
- Declared explicit MCP tool annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) across all 34 tools for client permission safety and directory compliance.
- Added automated regression tests that verify all registered MCP tools expose a title, description, and safety hints.

### Changed
- Updated descriptions for web-fetching and subscription tools with explicit references to the target API documentation.

## [0.36.4] - 2026-11-09

### Added
- Added the `get_feed` MCP tool for single-feed inspection, which returns subscription settings, polling health, and unread counts by feed ID.

### Changed
- Updated all MCP tool definitions and parameter schemas with usage guidelines, explicit `.describe()` parameter documentation, return structures, and disambiguation between reading paths (`get_digest`, `get_new_items`, `list_items`, `search_items`, `get_edition_candidates`).
- Clarified the distinction between `get_item` (cached content retrieval) and `fetch_full_text` (on-demand web extraction via Readability).
- Removed the redundant `generate_edition` compatibility alias and app-only client preference tools (`get_native_preferences`, `update_native_preferences`) from the MCP toolset.

## [0.36.3] - 2026-11-09

### Added
- Added local stdio MCP transport mode via the `feedkeeper mcp` command and direct entrypoint `server/dist/mcp-stdio.js` for local MCP clients (such as Claude Desktop) and containerized MCP proxies without HTTP configuration.
- Added support for `pnpm` workspaces and flat dependency hoisting via `pnpm-workspace.yaml` and `.npmrc`.
- Added the `glama.json` ownership verification manifest for MCP registry maintainer verification.

### Changed
- Redirected server log output to stderr automatically when running in stdio MCP mode or inside Glama containers so stdout carries only JSON-RPC protocol traffic.
- Updated npm dependencies (`i18next`, `i18next-browser-languagedetector`, `vite`, `@vitejs/plugin-react`, `eslint`).

## [0.36.2] - 2026-11-08

### Added
- Added a Coolify service template and deployment documentation in `deploy/coolify/` with support for Coolify's reverse proxy, automated SSL/TLS certificates, dynamic session secret generation, and persistent SQLite storage.

### Changed
- Added Coolify alongside Unraid, CasaOS, and Portainer in the self-hosting documentation.

## [0.36.1] - 2026-11-08

### Changed
- Renamed the `remove_muted_keyword` MCP tool to `unmute_keyword` to match the reversible action pattern across FeedKeeper tools (`mark_read`/`mark_unread`, `bookmark_item`/`unbookmark_item`).
- Clarified tool descriptions for `delete_folder` and `unsubscribe_feed` to state explicitly that deleting a folder keeps subscribed feeds intact and unsubscribing only affects the current user's subscription.
- Removed the administrative `cleanup_database` tool from the MCP surface, as scheduled background tasks handle database retention and `VACUUM` automatically.

## [0.36.0] - 2026-11-04

### Added
- `POST /api/v1/subscriptions/batch` subscribes to up to `limits.maxSubscriptionBatch` (200) feeds in one request (longer lists are rejected as a whole so clients split them), advertised as `subscriptions.batch` in `/meta.features`. It validates addresses like a single subscription, stores each feed, and enqueues its first fetch in the durable poll queue instead of reading the feed inline. The endpoint returns `added`, `exists`, or `invalid` (with a reason) for each address within seconds even if the client disconnects. Unreachable feeds record their error on the subscription and retry on the normal schedule, folders match by name, and resubmitting a list is idempotent.
- `GET /api/v1/subscriptions/status?ids=…` returns `loaded`, `failed`, and `waiting` counts for batch subscriptions so clients can poll progress during large imports.

### Changed
- Feed icon checks (fetching the publisher's home page and icon files) now run after the poll returns instead of inside it. This frees poll slots sooner and speeds up bulk subscriptions and OPML imports in the web interface.
- Interactive polls (new subscriptions and manual refreshes) take priority over scheduled polls, and their downloads jump ahead of scheduled polls and icon downloads in the shared request limit and evict the newest background download when the queue is full.

### Fixed
- `POLL_REQUEST_TIMEOUT_MS` now starts when a download enters the shared request limit instead of counting queue wait time, while `POLL_ATTEMPT_TIMEOUT_MS` still limits how long a download waits for a slot.

### Upgrade notes
- Check `POLL_REQUEST_TIMEOUT_MS` and `POLL_ATTEMPT_TIMEOUT_MS` in your environment: `POLL_REQUEST_TIMEOUT_MS` now measures only the active download after acquiring a slot in the shared request limit, so keep it within `POLL_ATTEMPT_TIMEOUT_MS`.

## [0.35.8] - 2026-11-04

### Fixed
- The new `page-chrome` content rule removes publisher `<header>` elements that contain navigation (`<nav>`, `role="navigation"`, `<menu>`, or `<main>`) as well as standalone navigation elements from reader articles. Article headers with a headline and byline, and any element containing a paragraph of 200 characters or more, stay untouched. The rule runs both on fetch and when serving stored articles.

## [0.35.7] - 2026-11-03

### Fixed
- Image tag parsing now respects quoted attributes, so `<picture>` `<source>` tags with `>` inside attributes like `media="(resolution >= 3x)"` no longer leak trailing tag fragments such as `= 3x)" type="image/avif">` into article text.
- The new language-independent `permalink-glyphs` content rule strips trailing blocks that contain only a single-symbol permalink (such as `★`), while leaving symbols inside sentences, links with text, and longer blocks intact.

## [0.35.6] - 2026-11-03

### Fixed
- Item titles strip inline formatting tags (such as `<b>` tags added by Google Alerts around search terms) while keeping literal angle brackets in real titles.
- Google redirect links (`google.com/url?...&url=<article>`) resolve to the target article URL for full-text fetches and client links. Existing stored items with title markup or redirect links are repaired once automatically on startup.

## [0.35.5] - 2026-11-02

### Fixed
- OPML imports accept more export variants, preserve source metadata and nested folder membership, and avoid storing URL fallbacks as custom labels. Exports keep custom labels distinct from source titles, and the server accepts common OPML content types.
- Unchanged feed polls no longer rewrite every existing article. Feed title, website, and error changes (including cleared errors) reach native clients through delta sync (database migration `0041_sync_feed_metadata.sql` runs automatically on startup).
- Native and MCP imports, feed discovery, subscription creation, URL changes, and explicit refreshes enforce sync capabilities. Invalid `Authorization` headers no longer fall back to browser sessions, and signup and onboarding sessions include the account security version.
- Repeated folder creation returns accurate counts and applies explicitly supplied icons, and conflicting renames return a conflict response in both APIs.
- Annotated articles remain in article lists after unsubscribing, curated editions keep access to their feed icons, and inbox deletion avoids creating an inbox or emitting intermediate note or state changes.
- Responsive and lazy images, including relative addresses and `<picture>` fallbacks, survive extraction and use local image URLs in archive and proxy responses.
- The web reader ignores late extraction results for other articles and preserves newer saved and read state. Unread and saved pagination no longer skips articles after local state changes.

## [0.35.4] - 2026-11-02

### Added
- Metadata-only video landing pages (a poster image and broadcast metadata without editorial prose) convert into a video card in the reader and keep attribution lines intact.
- Content rule `lazy-images` replaces missing image sources, `data:` placeholders, and inline `onerror` script fragments (`this.src=…`) with the real lazy-loaded image URL during extraction and in the reader.
- Feed summaries and derived leads (`LEAD_VERSION` 3) strip leading timestamped bylines, standalone image filenames, and copyright notices before choosing the lead text, and remove repeated section-plus-`<time>` datelines at the start of articles in German, English, and Japanese. Stored leads are re-derived in the background.
- The built-in MCP server now provides server instructions describing FeedKeeper's capabilities to connected AI clients and refines the `save_to_inbox` tool title.

## [0.35.3] - 2026-11-02

### Added
- Content rules support Japanese patterns across boilerplate footers, calls to action, consent notices, script loading placeholders, play-button labels, and recommendation sidebars.
- Reader cleaning strips consent walls, cookie banners, tracking choices, and tail topic lists at the end of articles.
- Script loading placeholders and tracking pixels are stripped in reader HTML as well as during full-text extraction.

## [0.35.2] - 2026-11-01

### Fixed
- Online backups transfer all remaining database pages in a single step instead of small default batches. This stops SQLite from restarting page copying from the beginning and timing out during concurrent background writes on larger databases.

## [0.35.1] - 2026-10-28

### Added
- Feed entries that contain only a poster linking to a video page (the title with "[mehr]" beside it) render as a video card in the reader and report `feed_only` with `content.isVideo`, so previews show "Video" instead of an empty or missing-article state. Blocks that hold a picture are no longer removed as repeated headlines.

## [0.35.0] - 2026-10-28

### Added
- Summaries and leads strip generator placeholders ("None", "null"), headline datelines ("Wed, 10/28/2026 - 15:00"), leading picture credits ("Source: Apple."), journal reference lines ("Published online: …; doi:…"), Medium's "Continue reading on … »", and affiliate-link disclosures. Leads derived from article text use the same cleanup, entries consisting only of headline, author, and datestamp produce no lead, and stored leads are re-derived in the background.
- Content rule `teaser-links` removes trailing "more" or "continue reading" links with their brackets ("Titel[mehr]") in both the reader and the lead, and summaries that contain only the title and such a link no longer appear as text.
- Feed discovery resolves feed URLs for platforms that do not advertise them on the page: subreddits and Reddit users, Medium writers and publications, YouTube playlists, and Apple Podcasts shows (via Apple's lookup service).

### Changed
- Built-in feed lists dropped stale or textless and imageless feeds (A List Apart, 朝日新聞, シネマカフェ, Game*Spark) and Hacker News (titles only).

### Fixed
- Feeds with an empty `<guid/>` element (such as NASA) no longer fail to save because the parser read it as an object; these items now fall back to their link or title as an identifier.

## [0.34.0] - 2026-10-28

### Added
- Curated feed lists by interest (news, technology, Apple, development, science, design, gaming, business, sport, culture; [how to suggest a feed](docs/feed-lists.md)) with short descriptions in English, German, and Japanese are served at `GET /api/v1/feed-lists` (advertised as `feed-lists` in `/meta`) for native app onboarding. Embedders can override them with `setFeedListsProvider`.
- The web app lets users select and subscribe to feeds from multiple lists at once into per-list folders, with an "All languages" option for feeds in other languages.

### Changed
- Built-in starter packs moved from the web bundle to `feedListsData.ts` on the server. `extensions.starterPacks` continues to work and now accepts a `description` per feed.

## [0.33.0] - 2026-10-28

### Added
- Content rules remove common publisher clutter from newly fetched articles:
  - `boilerplate` removes standalone site promos (including "★ … bei Google bevorzugen ★" and calls to follow on Google), App Store and Google Play button text, image filenames shown as text, "This article first appeared on …" and "Discuss this article" footers, MacRumors related links, The Verge's "Follow topics and authors" box, and bare-text footers between line breaks.
  - `loading-placeholders` removes blocks that contain only loading labels ("wird geladen …", "Loading…").
  - `tracking-pixels` removes 1x1 counting pixels (such as VG Wort).
  - `embed-headings` removes headings that repeat the title of an immediately following video or post card.
  - `media-elements` converts native `<audio>` and `<video>` elements into marked links (`data-media="audio"` or `"video"`) or removes them when they have no source URL.
- Site welcome headings ("Willkommen bei …", "Welcome to …") followed by trailing links are treated as related-article lists.

### Fixed
- When a site serves a consent or bot page without icon tags, `apple-touch-icon.png` and `favicon.ico` now rank above the RSS channel `<image>` logo (which is often a wide or transparent banner), while feed `<icon>` elements keep their priority.

## [0.32.0] - 2026-10-27

### Added
- `BLOCKED_FEED_HOSTS` lists domains (including subdomains) that the server never subscribes to, polls, or fetches articles and images from. Existing feeds for blocked domains stop updating and lose their articles (except saved articles, articles with notes, and articles in a published edition), while their subscriptions remain with the `feed_blocked` error. Subscribing to a blocked source returns `feed_blocked` with "This source is not available on this server."
- Embedded server hosts can supply a dynamic blocklist at runtime with `setBlockedHostsProvider` and apply it to stored feeds with `purgeBlockedFeeds`.

## [0.31.0] - 2026-10-27

### Added
- Native apps can read and update the signed-in account's profile via token-authenticated endpoints: `PATCH /api/v1/me` updates the display name, `GET`, `PUT`, and `DELETE /api/v1/me/avatar` manage the profile photo, and `GET /api/v1/me` returns `avatarUpdatedAt` as the photo version. Name and photo match the web app, `/meta` advertises the capability as `account-profile`, and write operations require a token with write scope.

## [0.30.1] - 2026-10-26

### Changed
- Updated React and React DOM to 19.3.1, Vite to 8.3.5, `@vitejs/plugin-react` to 6.1.2, and ESLint to 10.13.0.

## [0.30.0] - 2026-10-23

### Added
- `clientSettings` stores one opaque JSON document per client namespace (such as `de.example.reader`) so clients can sync their own settings across devices without exposing their structure to the server. Each document is limited to 16 KB, an account supports up to 8 namespaces, sending `null` removes a namespace, and `/meta` advertises the feature as `native-preferences.client-settings`.

## [0.29.0] - 2026-10-23

### Added
- Embedded Mastodon iframes (`/@user/<id>/embed` on any instance) are converted into links to the original post, matching other social platforms.
- Full-text extraction delivers articles marked `isAccessibleForFree: false` when the page contains at least 2,500 characters of text, appending a `data-media="paywall"` link to the original page (shown in the web reader and apps as "Read the full article · paywall"); shorter texts remain paywalled.
- Full-text extraction removes in-container lists of other articles ("Popular Stories", "Related articles", "Mehr zum Thema", and plugin blocks such as `.yarpp-related`) before selecting article content.
- Consent-gated video wrappers (Embed Privacy, Borlabs, Complianz, Real Cookie Banner, and similar plugins) are resolved from scripts, attributes, or encoded payloads into a single marked video link using the embed's title, or removed if no video URL exists; plain WordPress embed blocks and `youtu.be` or `watch?v=` URLs are also recognized.
- Embedded posts from Instagram, X/Twitter, TikTok, Bluesky, Threads, Reddit, and Facebook, along with Spotify and SoundCloud players, are converted into plain links marked `data-media="social"` or `"audio"` with `data-source` set to the platform name (or dropped if no reachable URL exists), which the web reader renders as cards alongside `data-media="video"`.

### Changed
- Embed handling in the reader and full-text extraction now lives in language-specific content rules under `server/src/feeds/content/`, each backed by fixtures and an automatic idempotency check (documented in `docs/content-rules.md`).

### Fixed
- Full-text extraction now converts embeds into marked links before stripping scripts, frames, and `noscript` blocks so YouTube, Vimeo, and social posts survive extraction as cards.

## [0.28.12] - 2026-10-22

### Changed
- Failed feeds in the feed list and refresh messages now display localized explanations in English, German, and Japanese (such as "The source is not reachable right now (error 503). FeedKeeper tries again automatically." or "The feed was not found (error 404). Its address may have changed.") instead of the raw status code, while the API continues to return the stored code.

## [0.28.11] - 2026-10-21

### Fixed
- The notification bell next to a feed now appears only in the installed web app where notification settings exist, and stays hidden in regular browser tabs.
- Articles known to be paywalled (where full-text extraction failed for that reason) are no longer offered as candidates for automatic or curated editions.

## [0.28.10] - 2026-10-21

### Fixed
- The drag handle for reordering feeds in the feed list is visible again (including on touch screens without hover) and sits in front of the feed icon.
- Reordering feeds on a tablet uses a feed-specific drag data type, ignores drops outside feed rows, and prevents row links from being dragged accidentally so dropping a feed no longer triggers a web search.
- Feeds without an icon display their first letter on a colored tile in the feed list using the same color the apps assign to that source.

## [0.28.9] - 2026-10-21

### Added
- Article lists automatically fetch the next page with a loading spinner when you scroll near the end instead of requiring a "Load more" button, and display a retry button if loading fails.
- When adding a site that offers multiple feeds, feed titles wrap across lines in full and already-subscribed feeds appear with a disabled "Already subscribed" button.

### Fixed
- Feature cards in the newspaper view below the three-column breakpoint (portrait tablets and phones) now match regular cards in image size, headline, text, and spacing while keeping their existing layout on wide screens.
- `npm run setup` echoes characters typed at the email and name prompts again after raw mode previously disabled terminal echo.

## [0.28.8] - 2026-10-20

### Fixed
- In-flight requests started before a login resets the offline cache are retried under the new session instead of being rejected by the service worker and reported as "No connection", while responses from the old session remain uncached.
- Vector images (`.svg`) in articles keep their original URL instead of routing through the image proxy, preventing `415` errors in the browser console.

## [0.28.7] - 2026-10-19

### Fixed
- Reader hero image deduplication now matches aspect-ratio crop path variants (such as `/16x9-big/` vs `/16x7/` or numeric preset directories) across `webp`, `avif`, `jpg`, and `png` when upgrading feed thumbnails, archiving saved articles, and filtering duplicate lead images in reader HTML.
- Removing a duplicate hero image also strips leftover `<picture>` and `<source>` wrappers, orphaned `<p>` captions matching the removed image's `alt` text, and standalone prefixed datelines (such as `Stand: 19.10.2026 • 14:34 Uhr`) near the start of an article even when not wrapped in `<time>`.

## [0.28.6] - 2026-10-19

### Fixed
- Feed icon discovery falls back to the site's origin root when `<channel><link>` points to the feed path itself, includes feed-declared `<icon>` and `<image><url>` elements, probes `/apple-touch-icon.png` before `/favicon.ico`, and rejects completely transparent icons so blank 1-bit favicons never overwrite real feed artwork.

## [0.28.5] - 2026-10-19

### Fixed
- Cap OPML imports at 2,000 feed entries to prevent memory exhaustion and excessive queue pressure on oversized outline files (thanks @yesheng-oss).
- Resolve `react-hooks/exhaustive-deps` linter warnings across web client components so effects and callbacks track stable references without stale closures (thanks @lb1192176991-lab).
- Convert `data-lazy-src`, `data-src`, `data-original`, `data-lazy-srcset`, and `data-srcset` attributes to standard `src` and `srcset` attributes before readability extraction so lazy-loaded inline images are preserved.
- Log upstream fetch errors (such as publisher WAF challenges or network timeouts) in the article image proxy for troubleshooting without exposing internal network details to clients.

## [0.28.3] - 2026-10-18

### Fixed
- Continue probing alternate common feed paths when feed auto-discovery encounters network or HTTP errors (such as Cloudflare challenges on website landing pages).
- Probe `/feed/`, `/rss/`, and trailing-slash URL variants during feed discovery when direct feed inspection returns no result.
- Return specific poll failure errors (such as HTTP 403 or network errors) during initial subscription instead of generic no-feeds-found errors.

## [0.28.2] - 2026-10-18

### Fixed
- Exclude textless media and read-more-only entries from edition candidates and publication regardless of publisher, while keeping short reports and transcripts eligible and leaving library entries and existing editions unchanged.
- Strip repeated author and date lines wrapped in standalone inline elements from reader content, while keeping author attribution when no separate author is available and preserving inline mentions in the story.

## [0.28.1] - 2026-10-17

### Fixed
- Remove orphan product-card headers and empty ad-slot labels (including wrappers left by full-text extraction) using German, English, and Japanese label recognition, while preserving actual advertising, affiliate disclosures, and sponsored-article labels.
- Collapse identical adjacent desktop and mobile image copies in reader HTML while preserving distinct sources, links, responsive sources, captions, and repetitions separated by text. Stored publisher HTML remains unchanged.

## [0.28.0] - 2026-10-17

### Added
- Classify items with a gallery term in the URL path and empty or read-more-only feed or body text as empty galleries (migration `0040_empty_gallery.sql`). Lists, search, notifications, and edition curation omit these entries, while short articles, photo captions, and bookmarked or annotated items remain visible, and direct reads and sync keep the original data.
- Expose `content.isEmptyGallery` (advertised via `item.empty-gallery`) to native clients; reclassification advances the content revision and emits a standard `item_content` sync update rather than a deletion. Existing entries are classified gradually after startup while subscription unread counts keep their raw-count semantics.

### Fixed
- Isolate web offline article snapshots and queued changes by authenticated account, clear private service-worker responses on login, expired sessions, and account switches, prevent late responses from refilling a later session's cache, and refresh account bindings across browser tabs.

### Upgrade notes
- Sign in online once after updating to download a fresh account-bound offline copy; legacy web offline copies without account ownership are discarded.

## [0.27.2] - 2026-10-16

### Changed
- Configure SQLite WAL pragmas (`synchronous = NORMAL`, `busy_timeout = 5000`, `temp_store = MEMORY`, `cache_size = -65536`) on database connections to reduce disk latency during concurrent writes.
- Batch change-log entity lookups for item content, read and bookmark states, and notes into single queries, and preserve monotonic sequence numbers across change-log pruning via triggers and `sync_state.last_seq`.
- Rank and paginate article IDs in a common table expression before joining full HTML columns during search, and remove correlated JSON-array subqueries from unused feed and retention cleanup queries.
- Add composite indexes for cascade deletes, housekeeping, item pagination, and full-text candidates, plus monotonic sync-state sequence floor triggers (migration `0039_performance_indexes.sql`).
- Short-circuit leading character counting in reader cleanup once past the article start, apply adaptive backoff to full-text worker queues, and reject known missing images in cache lookups before queueing.

### Fixed
- Align the FTS5 update trigger with the virtual table schema to prevent index inconsistencies during article updates.
- Throttle access token and OAuth grant `last_used_at` database writes in memory to at most once every 5 minutes.
- Stop putting an entire publisher host on cooldown for internal full-text queue deferrals so other queued items from the same host keep running.

## [0.27.1] - 2026-10-16

### Fixed
- Advance an item's content revision when a feed poll adds or updates its author (via migration `0038_author_revision.sql`) so synced clients receive the author on the next poll without re-fetching full text.
- Handle English bylines (`Posted by`, `Words by`), comment-rule headings (`Community guidelines`, `House rules`), and ad labels (`Ad`, `Sponsored content`, `Paid content`) the same way as their German counterparts.

## [0.27.0] - 2026-10-16

### Added
- Extract and store feed item authors from `dc:creator`, RSS `author`, and Atom `author` (migration `0037_item_author.sql`, advertised as `item.author`), joining multiple authors with commas, turning `staff@site.test (Anna Muster)` into `Anna Muster`, and stripping bare email addresses (`staff@site.test`), generic names (`admin`, `editorial staff`), and the publication name. The API, legacy item API, and MCP return `author`, the web reader displays it beside the date, and polls preserve existing authors when a feed omits them.

### Changed
- Strip article bylines that only repeat the feed author (`by Anna Muster | 15.10.2026`) from reader HTML since clients now show the author beside the date.

### Fixed
- Remove shop product cards that use a CSS background image alongside a label (such as `Produkthinweis`), product name, and price from reader HTML while keeping the article's own links and affiliate disclosures.
- Remove broken script-driven video play-button images (`Video starten`, `Abspielen`, `play_icon.svg`) and addressless button players from reader HTML, and convert playable video links, `<video>` elements with sources, and YouTube, Vimeo, and Dailymotion embeds into single plain `data-media="video"` links while leaving other site embeds unchanged.
- Strip trailing dates from author bylines (`by Anna Muster | 15.10.2026 - 11:41`), remove trailing comment-rule sections (`Comment rules`, `Comment policy`) and everything below them, and drop empty ad-slot labels (`Advertisement`, `Sponsored`, and German equivalents) while keeping actual sponsored content and its label.

## [0.26.6] - 2026-10-16

### Changed
- Update `ipaddr.js` to 2.5.0 for feed host address checks so additional special-purpose IP ranges are treated as non-public and short forms like `127.1` parse as loopback (#20).

### Fixed
- Strip JSON-LD structured data rendered inside arbitrary elements (`<component type="application/ld+json">`) or standalone blocks from reader HTML.
- Drop standalone date and reading-time lines (`15. Oktober 2026, 10:51 Uhr`, `2 min`, `4 min read`) near the start of an article (with German and English month recognition) while keeping matching lines further into the story.
- Collapse links that contain only multiple identically labeled images for light and dark themes into their label text (or the first image if unlabeled) while preserving the call to action.
- Upgrade small feed thumbnail URLs (such as `…__wide__148` or `…-720x405.jpg`) to the matching larger image from the article (up to 2,000 px wide) for new items and newly stored full text.

## [0.26.5] - 2026-10-15

### Added
- Add a reverse-proxy guide ([docs/reverse-proxy.md](docs/reverse-proxy.md)) covering HTTPS setup with Caddy, nginx, and Traefik, `PUBLIC_URL`, HSTS, `TRUST_PROXY`, `CLIENT_IP_HEADER`, nginx request-body limits for OPML imports, and buffering settings for the stateless MCP endpoint, linked from the README and Raspberry Pi guide (thanks @Aaqibhafeezkhan, #32).

## [0.26.4] - 2026-10-14

### Fixed
- Replace placeholder `<img>` elements wrapped in `<a-img src="…">` tags with the wrapper's `src` URL and unwrap the custom element in reader HTML.

## [0.26.3] - 2026-10-14

### Changed
- Drop standalone date lines and short section links (up to three words) that appear before the first paragraph in reader HTML.

## [0.26.2] - 2026-10-14

### Changed
- Curated editions stay readable between publications, even after their publication window expires. Edition reads and legacy ensure requests return the last curated issue, and candidates remain available for producers to publish a new selection.
- Reader HTML strips tracking and scripting attributes (`data-*` hooks, `aria-*`, `role`, `on*` handlers, microdata) and unreferenced `id` attributes. Links keep `href`, `rel` (including `sponsored`), and `target`, images keep their lazy-load sources, and `id` targets referenced by in-article links stay intact.

### Fixed
- Raw item output from MCP tools and the web app item list no longer exposes the internal `content_lead` and `lead_version` columns; the native API serves the lead as `lead`.

### Upgrade notes
- Editions now serve curated publications only. Legacy `POST /edition/generate` and MCP `generate_edition` calls act as read-only compatibility endpoints and never publish a replacement, even with `force`. Producers must publish through `publish_edition`, and `edition.automatic` is no longer advertised. Migration 0036 retires active legacy automatic slots without modifying existing curated issues.

## [0.26.1] - 2026-10-14

### Added
- Items now include a `lead` field containing the opening of the article as a single plain-text line (up to about 600 characters) without breadcrumbs, credits, or calls to action. FeedKeeper advertises this as the `item.lead` feature, derives it from downloaded full text when available or the cleaned feed summary otherwise, and refreshes it when content changes so clients can render teasers without parsing HTML.

### Changed
- Reader HTML (`contentHtml`, `fullTextHtml`) strips in-body page chrome such as breadcrumbs, in-page jump links, standalone date lines, repeated opening headlines, media labels, language switchers, and consent placeholders for embedded posts, while keeping credits, disclosures, and sponsored or affiliate content. Snippets, the text output of MCP `get_item`, and edition curation text also strip credit lines, tag lists, calls to action, ad notices, and recommendation tails, and snippets drop appended feed-plugin footers. Existing articles get these rules without re-storing content (see `docs/full-text.md`).
- Reader HTML strips publisher typography (fonts, sizes, colors, alignment, classes, and presentational tags) so clients control typography. Document structure (headings, paragraphs, lists, quotes, tables, links, images) and emphasis (bold and italic, including inline-style emphasis) remain intact.

### Fixed
- Items whose feed provides a URL in `guid` without a `link` element now use that `guid` as the article URL for full-text fetching. Existing items pick this up on the next poll.
- Feeds that alternate between full and shortened variants of an item no longer rewrite stored content and bump its content revision on every poll; the summary stays paired with its longer body.

## [0.26.0] - 2026-10-14

### Added
- Curated editions can now include a presentation plan (`layout`) published through `publish_edition` and advertised as `edition.layout`. The plan describes the day's character (one dominant topic, a calm day, or many short items) and ordered blocks (`lead`, `dossier`, `feature`, `standard`, `briefs`, `photo`, and `quote`) so clients can arrange what matters and what belongs together. FeedKeeper validates the plan against the issue, returns it in edition and sync responses, and leaves issues without a plan and older clients unaffected.

## [0.25.1] - 2026-10-13

### Changed
- The edition candidate shortlist (`get_edition_candidates` and curating agents) allocates a fair share to each source instead of filling with only the newest items. Each source receives at most the shortlist size divided by the number of sources, rotated based on recent editions, while quiet sources keep all their articles and a single active source can still fill the list. Automatic editions are unchanged.

## [0.25.0] - 2026-10-13

### Changed
- On narrow screens, settings now render as a grouped list of pages instead of a row of chips. Each section displays its icon, name, and description under a group heading, opens as its own page with a back link, and automatically includes sections added by a hosting product (`shortLabel` is still accepted but no longer displayed). Wide-screen side navigation is unchanged.

## [0.24.1] - 2026-10-13

### Changed
- Connected clients under MCP in Settings are now labeled AI assistants instead of apps to avoid confusion with FeedKeeper apps.
- The welcome card now starts with its heading, and the introduction card uses the same icons as the controls it describes.

### Fixed
- Opening FeedKeeper over plain `http://` (such as `http://localhost:3000` or a local network address) in Safari no longer shows a blank page; the server now sends `upgrade-insecure-requests` and HSTS only when `PUBLIC_URL` starts with `https://`.

## [0.24.0] - 2026-10-13

### Changed
- Full-text preparation continuously fills available workers, and reader requests share article jobs with background work under configurable concurrency, host limits, and bounded waiting.
- Standard proxied article images now expire after at most six hours and support conditional requests, while archived images keep their fixed version.

### Fixed
- Broad relevance searches compute article rankings once so the API stays responsive while feeds update.
- Slow sources and retry delays no longer block unrelated full-text jobs; HTTP 429 and 503 responses honor `Retry-After`, and interrupted jobs resume after shutdown.
- The web offline cache now refreshes standard article images instead of retaining them indefinitely.

### Upgrade notes
- Migration 0033 extends the existing full-text queue. Stop the old process before upgrading and run only one process per database (see [full-text fetching](docs/full-text.md) for settings and rollback).

## [0.23.1] - 2026-10-13

### Changed
- Documentation now notes that `SESSION_SECRET` also protects two-factor keys and should be backed up with your data.

### Fixed
- Articles with unreadable publish dates (such as localized weekday names, "gestern", or empty values) or placeholder dates like `1970-01-01` now fall back to the time FeedKeeper stored them instead of sticking to the top of lists or getting purged during overnight cleanup; a migration repairs existing entries.
- Articles without a publish date no longer sort below all dated articles in lists and search results.
- Changing a password now signs out all other browser sessions while keeping access tokens, paired devices, and connected apps active.
- Sign-in attempts for unregistered email addresses now take the same time as wrong-password attempts so response timing does not reveal registered accounts.
- Search queries mixing Latin words with Japanese, Cyrillic, or Greek words now require every word to match instead of searching only the Latin terms.
- Malformed client IDs in OAuth token request credentials now return an unknown-client error instead of a server error.

## [0.23.0] - 2026-10-13

### Added
- Added the `feedkeeper` CLI command to run the server from npm (`npx feedkeeper` or global install). It stores the database, archive, and generated session secret in a single data directory (`~/.feedkeeper` by default), accepts `--port`, `--public-url`, and `--data-dir`, and provides `feedkeeper backup <file>` and `feedkeeper restore <file> --force` (`npm run pack:npm` builds the package).
- The Docker image and `feedkeeper` command now generate and persist a `SESSION_SECRET` in the data directory on first start when none is configured, without overwriting an environment-supplied secret.
- Added Unraid, CasaOS, and Portainer templates in `deploy/` (see [Running FeedKeeper on Unraid, CasaOS and Portainer](docs/deployment-homelab.md)).
- Added deployment guides for [Raspberry Pi](docs/deployment-raspberry-pi.md) and [Node.js without Docker](docs/deployment-npm.md), plus a deployment overview in the README.

### Changed
- The Docker image now starts through the `feedkeeper` command while keeping environment variables, ports, data volumes, and explicit `node server/dist/server.js` command overrides unchanged.
- Updated the README Docker backup and restore examples to use `feedkeeper backup` and `feedkeeper restore`, which also work with auto-generated secrets.

### Fixed
- Restoring a backup from a read-only location, such as a single file mounted into a container, no longer fails with `attempt to write a readonly database`.

## [0.22.1] - 2026-10-13

### Added
- Hosts can now set the web app page title and description per language through `window.feedkeeperExtensions.meta`, matching footer link configuration (see [Extending the web app](docs/extending-the-web-app.md#page-title-and-description)).

### Changed
- Moved the hosted edition link in the README from a top banner above the screenshots into its own short section.

## [0.22.0] - 2026-10-12

### Added
- Added browser-autofill passkey sign-in directly from the email field; supporting browsers hide the separate passkey button while other WebAuthn browsers keep a text link.
- Added an on-demand modal reauthentication dialog for protected security actions (passkey registration and removal, authenticator setup and removal, and recovery code generation) so users can confirm with passkey biometrics instead of typing a password.
- Feeds with active notifications now display a bell icon in the feed list row.
- Added a welcome onboarding flow for accounts without feeds, offering starter packs, single-website subscription, and OPML import.
- Added support for a custom `loginSubtitle` in public configuration.

### Changed
- Replaced emojis in the onboarding flow, starter pack categories, and view navigation with inline SVG icons.
- Updated the newspaper view toggle icon in the articles page top bar to match the new newspaper icon.

### Fixed
- Mounted the reauthentication modal to the document body via a React portal so it centers across the viewport with a full-screen backdrop.
- Formatted security status and alert messages inside structured banners with card padding, theme-aware styling, and status icons.
- Raised rate-limiting and security challenge attempt budgets to 15 attempts per 5-minute window to prevent accidental lockouts.
- The articles page now shows the welcome onboarding flow whenever an account has zero feeds, regardless of route query filters, and strips stale `?folder=` and `?feed=` parameters.
- Aligned passkey names and removal controls on small screens and stacked responsive forms on mobile.
- Authenticator setup now stays pending until the confirmation code is accepted, with localized feedback in German, English, and Japanese.

## [0.21.0] - 2026-10-11

### Changed
- Article lists now select a page before loading full article content to reduce database work on larger libraries.
- Article images share a bounded disk cache and concurrent downloads within each feed; missing images are cached briefly, and saved articles reuse cached files while keeping their permanent copies.

### Upgrade notes
- The image cache defaults to 256 MiB next to the database. Keep it separate from the archive and run only one process per cache directory (see [Article images](README.md#article-images) for settings and rollback guidance).

## [0.20.0] - 2026-10-09

### Changed
- Feeds update in parallel with configurable limits for the server and each source. Scheduled and manual refreshes, subscriptions, and OPML imports share the same queue so a slow feed no longer holds up the rest.
- Temporary failures retry with backoff, and the poller honors `Retry-After` headers from sources. Pending updates survive a restart.
- Push notifications run separately from feed updates and resume after a restart. Concurrent refreshes of the same feed share one fetch and do not send duplicate notifications.
- The web reader displays pending refresh status in English, German, and Japanese.

### Added
- Polling settings and queue metrics; see [Feed polling](docs/feed-polling.md) for configuration and upgrade guidance.

### Upgrade notes
- Back up the database before updating; the two new migrations run automatically. Use one application process per database and allow 45 seconds for shutdown. The supplied Docker Compose file includes the new settings and shutdown grace period.

## [0.19.0] - 2026-10-09

### Added
- Passkeys are available for every installation: register and name multiple credentials in Settings under Account, sign in without a password, and remove credentials individually. WebAuthn checks the configured origin and requires device PIN or biometric verification.
- Optional two-factor authentication with an authenticator app (TOTP) supports QR or manual setup, ten single-use recovery codes, and protected security settings. Password and OAuth sign-ins honor the second factor, while a user-verified passkey can sign in on its own.
- Local operator recovery command `npm run security:recover -- --email reader@example.org --confirm` handles a lost authenticator and recovery codes. It removes the factor and revokes access without changing the password or passkeys.
- [Account security guide](docs/account-security.md) covers HTTPS, stable domains, backups, recovery, and the shared authentication API.

### Security
- Enabling or disabling TOTP revokes other browser sessions, device and API tokens, OAuth grants, pairing codes, and pending sign-ins. The current browser stays open to save recovery codes. Security changes require fresh identity confirmation; API and read-only tokens cannot change factors.
- Authenticator secrets are encrypted, and recovery codes and short-lived, purpose-bound challenge handles are hashed. Accepted authenticator codes and recovery codes cannot be reused.

### Upgrade notes
- Back up the database and `SESSION_SECRET` before updating. The secret also protects encrypted authenticator keys; rotating it requires authenticator recovery and re-enrollment. Migration `0029` runs automatically, and existing accounts keep their current login until they opt in.
- Set `PUBLIC_URL` to the stable external HTTPS origin before enrolling passkeys. Localhost works for development, while ordinary HTTP LAN addresses cannot use passkeys.

## [0.18.0] - 2026-10-08

### Added
- Extension point `articlesNotice` lets a host display one card above the article list (for example, what a plan includes). It appears for accounts that already have feeds and only after the reader has closed the short tour, so one card is shown at a time. `applies(user)` decides whether to show it; closing it is up to the host's content.
- Accounts whose plan excludes the `sync` feature (a hosted service after the trial) can no longer add, import, or update feeds: the API returns `403 capability_not_available` (with `manageUrl`) when adding a feed, discovering feeds, importing OPML, refreshing one or all feeds, or creating a folder. Reading, exporting, and deleting stay available. The web app disables the buttons for these actions (add, import, refresh, pull to refresh, new folder), explains why in a notice on the articles and feeds pages (and in place of the welcome card for an account without feeds), and links to the plan when the server provides a management URL. Self-hosted instances send no limits and are not affected.

### Changed
- The poller skips feeds that only accounts without the `sync` feature subscribe to; feeds with at least one `sync`-enabled subscriber are fetched as before.

## [0.17.0] - 2026-10-08

### Added
- A welcome card for accounts without feeds appears on the articles and feeds pages: add a website by its address, pick a starter pack (news, technology, Apple, science, design; feeds in the app language first, or Japanese feeds only for Japanese readers), or import an OPML file. A pack subscribes its feeds into a folder with the pack's name.
- A short introduction ("A short tour") on the articles page covers the list and newspaper views, the unread filter, the star for saving, and folders. Every account sees it once as soon as it has feeds, including existing accounts. Closing it is stored on the account (`POST /api/auth/me/intro`, `intro_dismissed_at` on the user, migration `0028`) so it stays closed across devices.
- Extension point `passwordCard` lets a host that signs users in another way (such as single sign-on or Sign in with Apple) replace the password card on the account page, for everyone or only for users without a password via `applies`.
- Extension points `starterPacks` and `onboarding` let a host add packs, replace the list, and show its own content above the first steps.
- Footer links support a small `icon` and `placements` (`login`, `menu`, `page`), so hosts can place or hide links without custom style rules.

### Changed
- The articles page distinguishes five empty states: no feeds (welcome card), feeds not fetched yet (an auto-updating waiting message), everything read ("All caught up" with a button to show all), no search results, and a load error with a retry button.
- The app now stores a language (in the `fk_lang` cookie and local storage) only when the user picks one; otherwise it follows the system language. Previously, the browser's reported language was stored as if chosen. A language choice made on another page of the same site, such as a hosted service's landing page, applies in the app too.
- When the language changes, host scripts are notified to reload their settings sections and footer links, and the content they render into the page (settings sections, sign-in form, password card, welcome content) rebuilds in the new language.
- The "Add feed" button on the feeds page no longer appears twice when there are no feeds.

### Fixed
- Feed and article titles with line breaks or runs of spaces (such as "A List Apart: The Full Feed" with a leading line break) are normalized on fetch and displayed on one line, which also fixes spacing in the unsubscribe dialog.
- Shortened the Japanese "Follow system" label in the theme switch to "システム" so it no longer wraps across three lines.

## [0.16.2] - 2026-10-07

### Security
- The service worker previously cached every GET request outside `/api/` and served it cache-first. While FeedKeeper itself serves no user-specific data there, a product built on it that adds pages or APIs under another path could have exposed one account's data to another in the same browser. The worker now caches only the app's static files (next to `index.html`) and `/assets/`; all other paths go to the network.

## [0.16.1] - 2026-10-06

### Changed
- Settings under MCP now presents OAuth sign-in step by step as the recommended way to connect ChatGPT, Claude, and other apps. Tokens are documented as a secondary option for scripts and clients without connector support.
- The README now opens with a quick start and a "Why FeedKeeper?" section, documents OAuth sign-in for MCP clients, and trims the changelog.
- ESLint now runs in `npm run lint` and CI; unused code and unnecessary regex escapes flagged by it were removed.

### Security
- Updated `source-map-js` and the MCP SDK (`1.32.1`) to resolve an `npm audit` finding.

## [0.16.0] - 2026-10-06

### Added
- Added extension points for the web app so operators and products built on FeedKeeper can inject settings sections, add footer links (such as a legal notice), and replace the sign-in form (for example with single sign-on). See [Extending the web app](docs/extending-the-web-app.md).

## [0.15.1] - 2026-10-06

### Fixed
- Connectors can now complete the OAuth consent form; previously the form POST was rejected as cross-site. The origin check now uses `Sec-Fetch-Site`.

### Changed
- The web app displays the new FeedKeeper wordmark next to the logo.

## [0.15.0] - 2026-10-06

### Added
- Added OAuth 2.1 sign-in for the remote MCP endpoint so connectors such as ChatGPT and Claude can connect without manual tokens: discovery metadata, dynamic client registration, authorization code flow with PKCE, refresh-token rotation, and revocation. The consent page prompts on every request and lets users choose read-only or read-and-write access. OAuth tokens expire (access 1 hour, refresh 30 days) and only work on `/mcp`; existing `fk_` tokens are unchanged. `OAUTH_ALLOWED_REDIRECT_HOSTS` optionally restricts which hosts can register.
- Settings under MCP lists apps signed in through OAuth and lets users disconnect them.

## [0.14.2] - 2026-10-06

### Fixed
- Visitors behind a CDN edge no longer share a single rate limit. `TRUST_PROXY` now accepts a list of trusted proxies (addresses, CIDR ranges, `loopback`, `linklocal`, `uniquelocal`) or a hop count, and `CLIENT_IP_HEADER` (such as `CF-Connecting-IP`) reads the client address from the CDN header, as needed on Uberspace. Invalid values stop the server at startup.

## [0.14.1] - 2026-10-05

### Fixed
- Fixed a memory leak during full-text extraction in long-running processes, and sped up extraction and background queue queries on small servers.

## [0.14.0] - 2026-10-05

### Added
- Background article preparation for every reader now tracks persistent jobs, per-article extraction outcomes with retry times, and content changes in native sync. Selected articles can be prepared through `POST /api/v1/items/prepare`.
- MCP clients can read long articles in parts (HTML or plain text) with revision checks so content is not silently truncated.

### Changed
- Full-text preparation prioritizes active editions, saved articles, and notes, using at most two concurrent requests and one per host.
- Paywalls and consent walls are remembered per article instead of disabling an entire feed, and richer stored content is not replaced by shorter extracts.
- All article images load through the server's image proxy with SSRF and ownership checks.

### Fixed
- Full-text search stays in sync when only an article's metadata changes.

## [0.13.0] - 2026-10-05

### Added
- Save web pages, URLs, and notes to a personal Universal Inbox (`POST /api/v1/inbox`, MCP tool `save_to_inbox`) with automatic text and image archiving; inbox items are exempt from cleanup.
- Add edition overviews with up to five topics and validated article links for MCP publishers and native clients.

### Fixed
- Setting section preferences no longer overrides the default article count of an edition.

## [0.12.0] - 2026-10-04

### Added
- List account features on `GET /api/v1/me` and `GET /api/auth/me` so clients can adapt. Hosted or downstream distributions can plug in custom capability rules, while the open-source server grants all features.
- Include a ready-made Claude Desktop and Cowork configuration with a token in MCP settings.

### Changed
- Disabling a feature no longer deletes stored content; notes and editions stay readable, and notes can still be exported or deleted.

## [0.11.0] - 2026-10-04

### Added
- Generate automatic morning, midday, and evening editions for native apps with up to 24 unread stories selected by freshness, preferred sections, source diversity, and duplicate detection.
- Sync app-only reading preferences (`/api/v1/native-preferences`) for section order, newspaper visibility, and edition size without affecting the web reader.
- Add edition endpoints and MCP tools (`get_edition`, `get_edition_candidates`, `generate_edition`, `dismiss_edition`, `get_native_preferences`, `update_native_preferences`) so agents can inspect, curate, and publish issues with revision checks and safe retries.

### Changed
- Prioritize curated editions over automatic ones until they expire (24 hours by default, up to seven days).
- Prefer SVG and the largest declared feed icons, including web app manifests, and store SVG icons as 512-pixel PNGs.

## [0.10.1] - 2026-10-03

### Changed
- Store SVG and ICO feed icons as PNG so web and native clients share one image.

### Fixed
- Detect edits from another device when deleting a note.
- Recheck feed icons about once a week, even when the feed returns 304.

## [0.10.0] - 2026-10-03

### Added
- Add diacritic-insensitive full-text search with SQLite FTS5 (`GET /api/v1/search`) over titles, snippets, cached full text, and notes with BM25 ranking and phrase support.
- Support Markdown article notes that sync across devices, export as files, and remain exempt from cleanup.
- Add a curated daily edition (`GET /api/v1/edition`) that MCP clients can assemble with `publish_edition`.
- Serve feed icons from the server with hashes and ETags, and add SF Symbols for folders.
- Expose retention rules in `GET /api/v1/meta` so offline clients can mirror server cleanup.

## [0.9.0] - 2026-10-02

### Added
- Add native app groundwork: `GET /api/v1/meta`, QR code device pairing (in Settings under Devices), and revocable per-device tokens (see `docs/design/native-api.md`).
- Add incremental sync (`GET /api/v1/sync`), idempotent offline mutations (`POST /api/v1/mutations`), and `/api/v1` endpoints for subscriptions, folders, muted keywords, articles, full text, images, OPML, and overview (documented in `docs/openapi.yaml`).
- Extend MCP with `get_digest`, `get_overview`, `maxChars` in `get_item`, shorter `get_new_items` results, push settings in `update_feed`, prompts (`daily_briefing`, `catch_up_on_topic`, `saved_reading_list`, `triage_unread`), and resources.

## [0.8.0] - 2026-10-02

### Added
- Add a service worker so the installed app starts offline and shows the last loaded articles, feeds, and images with an offline notice; cached account data is removed on logout.
- Keep an offline copy of up to 300 saved articles and the 100 newest unread articles with full text and images for offline reading, searching, and filtering (can be disabled in settings); proxy non-archived article images through the server only when referenced by the article.
- Queue mark-read and save actions offline and sync them when the connection returns.
- Add Web Push notifications per feed (in Feeds under Edit) and per device (in Settings) with a test button; skip muted keywords and a feed's first fetch, and open the article on tap when there is one new item or the feed otherwise.
- Show per-feed unread counts on the app icon (off by default) and add home screen shortcuts for saved articles and adding a feed.
- Open the add-feed dialog prefilled when sharing a URL from another app on Android or desktop Chromium.
- Deliver feed icons through the server so they display offline without contacting third-party sites.
- Add a database migration for notification settings, icon badge settings, and registered devices; generate server push keys on first start.
- Publish prebuilt multi-architecture Docker images (`amd64` and `arm64`) to the GitHub Container Registry so FeedKeeper runs without cloning or building.
- Add translation contribution guides, a code of conduct, and a check verifying matching text keys across all languages.

### Changed
- Serve built files with long-lived cache headers.
- Pull the published image in `compose.yaml` and move source builds to `compose.build.yaml`.

### Fixed
- Show the article source only once in the reader header.

### Security
- Validate every outbound push delivery connection so registered notification endpoints cannot reach the server's local network.

## [0.7.0] - 2026-10-01

### Added
- Archive saved articles with full text and images stored next to the database (`ARCHIVE_PATH`).
- Exempt saved articles from cleanups, unsubscribes, and word filters, and index their full text for search.
- Include the archive folder in backups and restores.

### Changed
- Rename saving an article to "Save for later" across the UI and MCP tool descriptions.
- Sort the saved view by save order and show both read and unread articles.
- Add iPhone and iPad screenshots to the README.

## [0.6.1] - 2026-10-01

### Added
- Add a refresh button to the article list on tablets and desktops that reports checked feeds and new articles.

### Fixed
- Restore pull-to-refresh on phones, including when starting the gesture on a newspaper card.

## [0.6.0] - 2026-10-01

### Added
- Redesign the feeds page with search, category and error filters, and an action menu.
- Organize settings into sections with a desktop sidebar and add an MCP client connection guide.
- Add a per-feed full-text toggle and remember sites that return a cookie or subscription wall.
- Extend MCP with `fetch_full_text`, `update_feed`, `rename_folder`, `delete_folder`, batch updates for up to 200 items, and `since`/`until` filters.
- Display a splash screen while the app starts.

### Changed
- Check every candidate during feed discovery before subscribing and detect feeds listed on overview pages.
- Always use the newspaper layout on phones and make the reader header translucent.

### Fixed
- Fix HTML entities in titles and feed names, missing site icons, and flickering images while scrolling.

## [0.5.0] - 2026-09-30

### Added
- Add a newspaper view alongside the list view and redesign the header with an account menu.
- Support per-account display names and profile photos.
- Add pull-to-refresh, a home screen install option, and new app icons.
- Add `npm run db:backup` and `npm run db:restore` for verified online backups.
- Add read-only personal access tokens and MCP tools (`list_items`, `get_item`, `mark_unread`, `mark_all_read`) with cursor paging.

### Changed
- Stop identifying as Googlebot during full-text fetching.

## [0.4.1] - 2026-09-29

### Changed
- Require an instance-specific `SESSION_SECRET` in Docker Compose and expose more configuration options for Docker installs.
- Support `ALLOW_PRIVATE_FEEDS=true` to allow feeds on private networks for trusted instances.

### Fixed
- Load articles beyond the first 50 and fix literal search, muted keywords, and feed ordering.

### Security
- Validate the resolved IP of every feed and article connection, including redirects, so DNS changes cannot bypass the private-network guard.
- Sanitize article HTML with DOMPurify and tighten the script policy.

## [0.4.0] - 2026-09-29

### Added
- Feed folders with custom ordering and unread counts, preserved across OPML import and export.
- In-app article reader with on-demand full-text fetching and keyboard navigation.
- Mobile tab navigation and a home-screen manifest.
- MCP tools `list_folders`, `create_folder`, and `move_feed_to_folder`.

### Changed
- Require Node.js 22.22.2+, 24.15+, or 26+.

## [0.3.0] - 2026-09-28

### Added
- Feed auto-discovery from website addresses, with a picker when a site offers multiple feeds.
- Retention settings and automated daily housekeeping with SQLite `VACUUM`.
- Bookmarks protected from cleanup, with a saved filter.
- Per-user muted keywords.
- MCP tools `discover_feeds`, `bookmark_item`, `unbookmark_item`, `cleanup_database`, and muted keyword tools.

## [0.2.0] - 2026-09-27

### Added
- OPML 2.0 import and export.
- Feed health badges, error details, and manual refresh.
- Docker and Docker Compose support with a health endpoint.
- MCP tools `export_opml`, `import_opml`, and `refresh_feed`.

## [0.1.0] - 2026-09-17

### Added
- Initial public release of the RSS and Atom reader with a single-file SQLite database.
- Remote MCP server and multi-user accounts.
- Trilingual interface (English, German, Japanese).
- SSRF-guarded feed fetching.

[Unreleased]: https://github.com/visualfusion/feedkeeper/compare/v0.36.5...HEAD
[0.36.5]: https://github.com/visualfusion/feedkeeper/compare/v0.36.4...v0.36.5
[0.36.4]: https://github.com/visualfusion/feedkeeper/compare/v0.36.3...v0.36.4
[0.36.3]: https://github.com/visualfusion/feedkeeper/compare/v0.36.2...v0.36.3
[0.36.2]: https://github.com/visualfusion/feedkeeper/compare/v0.36.1...v0.36.2
[0.36.1]: https://github.com/visualfusion/feedkeeper/compare/v0.36.0...v0.36.1
[0.36.0]: https://github.com/visualfusion/feedkeeper/compare/v0.35.8...v0.36.0
[0.35.8]: https://github.com/visualfusion/feedkeeper/compare/v0.35.7...v0.35.8
[0.35.7]: https://github.com/visualfusion/feedkeeper/compare/v0.35.6...v0.35.7
[0.35.6]: https://github.com/visualfusion/feedkeeper/compare/v0.35.5...v0.35.6
[0.35.5]: https://github.com/visualfusion/feedkeeper/compare/v0.35.4...v0.35.5
[0.35.4]: https://github.com/visualfusion/feedkeeper/compare/v0.35.3...v0.35.4
[0.35.3]: https://github.com/visualfusion/feedkeeper/compare/v0.35.2...v0.35.3
[0.35.2]: https://github.com/visualfusion/feedkeeper/compare/v0.35.1...v0.35.2
[0.35.1]: https://github.com/visualfusion/feedkeeper/compare/v0.35.0...v0.35.1
[0.35.0]: https://github.com/visualfusion/feedkeeper/compare/v0.34.0...v0.35.0
[0.34.0]: https://github.com/visualfusion/feedkeeper/compare/v0.33.0...v0.34.0
[0.33.0]: https://github.com/visualfusion/feedkeeper/compare/v0.32.0...v0.33.0
[0.32.0]: https://github.com/visualfusion/feedkeeper/compare/v0.31.0...v0.32.0
[0.31.0]: https://github.com/visualfusion/feedkeeper/compare/v0.30.1...v0.31.0
[0.30.1]: https://github.com/visualfusion/feedkeeper/compare/v0.30.0...v0.30.1
[0.30.0]: https://github.com/visualfusion/feedkeeper/compare/v0.29.0...v0.30.0
[0.29.0]: https://github.com/visualfusion/feedkeeper/compare/v0.28.12...v0.29.0
[0.28.12]: https://github.com/visualfusion/feedkeeper/compare/v0.28.11...v0.28.12
[0.28.11]: https://github.com/visualfusion/feedkeeper/compare/v0.28.10...v0.28.11
[0.28.10]: https://github.com/visualfusion/feedkeeper/compare/v0.28.9...v0.28.10
[0.28.9]: https://github.com/visualfusion/feedkeeper/compare/v0.28.8...v0.28.9
[0.28.8]: https://github.com/visualfusion/feedkeeper/compare/v0.28.7...v0.28.8
[0.28.7]: https://github.com/visualfusion/feedkeeper/compare/v0.28.6...v0.28.7
[0.28.6]: https://github.com/visualfusion/feedkeeper/compare/v0.28.5...v0.28.6
[0.28.5]: https://github.com/visualfusion/feedkeeper/compare/v0.28.4...v0.28.5
[0.28.4]: https://github.com/visualfusion/feedkeeper/compare/v0.28.3...v0.28.4
[0.28.3]: https://github.com/visualfusion/feedkeeper/compare/v0.28.2...v0.28.3
[0.28.2]: https://github.com/visualfusion/feedkeeper/compare/v0.28.1...v0.28.2
[0.28.1]: https://github.com/visualfusion/feedkeeper/compare/v0.28.0...v0.28.1
[0.28.0]: https://github.com/visualfusion/feedkeeper/compare/v0.27.2...v0.28.0
[0.27.2]: https://github.com/visualfusion/feedkeeper/compare/v0.27.1...v0.27.2
[0.27.1]: https://github.com/visualfusion/feedkeeper/compare/v0.27.0...v0.27.1
[0.27.0]: https://github.com/visualfusion/feedkeeper/compare/v0.26.6...v0.27.0
[0.26.6]: https://github.com/visualfusion/feedkeeper/compare/v0.26.5...v0.26.6
[0.26.5]: https://github.com/visualfusion/feedkeeper/compare/v0.26.4...v0.26.5
[0.26.4]: https://github.com/visualfusion/feedkeeper/compare/v0.26.3...v0.26.4
[0.26.3]: https://github.com/visualfusion/feedkeeper/compare/v0.26.2...v0.26.3
[0.26.2]: https://github.com/visualfusion/feedkeeper/compare/v0.26.1...v0.26.2
[0.26.1]: https://github.com/visualfusion/feedkeeper/compare/v0.26.0...v0.26.1
[0.26.0]: https://github.com/visualfusion/feedkeeper/compare/v0.25.1...v0.26.0
[0.25.1]: https://github.com/visualfusion/feedkeeper/compare/v0.25.0...v0.25.1
[0.25.0]: https://github.com/visualfusion/feedkeeper/compare/v0.24.1...v0.25.0
[0.24.1]: https://github.com/visualfusion/feedkeeper/compare/v0.24.0...v0.24.1
[0.24.0]: https://github.com/visualfusion/feedkeeper/compare/v0.23.1...v0.24.0
[0.23.1]: https://github.com/visualfusion/feedkeeper/compare/v0.23.0...v0.23.1
[0.23.0]: https://github.com/visualfusion/feedkeeper/compare/v0.22.1...v0.23.0
[0.22.1]: https://github.com/visualfusion/feedkeeper/compare/v0.22.0...v0.22.1
[0.21.0]: https://github.com/visualfusion/feedkeeper/compare/v0.20.0...v0.21.0
[0.20.0]: https://github.com/visualfusion/feedkeeper/compare/v0.19.0...v0.20.0
[0.19.0]: https://github.com/visualfusion/feedkeeper/compare/v0.18.0...v0.19.0
[0.18.0]: https://github.com/visualfusion/feedkeeper/compare/v0.17.0...v0.18.0
[0.17.0]: https://github.com/visualfusion/feedkeeper/compare/v0.16.2...v0.17.0
[0.16.2]: https://github.com/visualfusion/feedkeeper/compare/v0.16.1...v0.16.2
[0.16.1]: https://github.com/visualfusion/feedkeeper/compare/v0.16.0...v0.16.1
[0.16.0]: https://github.com/visualfusion/feedkeeper/compare/v0.15.1...v0.16.0
[0.15.1]: https://github.com/visualfusion/feedkeeper/compare/v0.15.0...v0.15.1
[0.15.0]: https://github.com/visualfusion/feedkeeper/compare/v0.14.2...v0.15.0
[0.14.2]: https://github.com/visualfusion/feedkeeper/compare/v0.14.1...v0.14.2
[0.14.1]: https://github.com/visualfusion/feedkeeper/compare/v0.14.0...v0.14.1
[0.14.0]: https://github.com/visualfusion/feedkeeper/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/visualfusion/feedkeeper/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/visualfusion/feedkeeper/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/visualfusion/feedkeeper/compare/v0.10.1...v0.11.0
[0.10.1]: https://github.com/visualfusion/feedkeeper/compare/v0.10.0...v0.10.1
[0.10.0]: https://github.com/visualfusion/feedkeeper/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/visualfusion/feedkeeper/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/visualfusion/feedkeeper/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/visualfusion/feedkeeper/compare/v0.6.1...v0.7.0
[0.6.1]: https://github.com/visualfusion/feedkeeper/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/visualfusion/feedkeeper/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/visualfusion/feedkeeper/compare/v0.4.1...v0.5.0
[0.4.1]: https://github.com/visualfusion/feedkeeper/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/visualfusion/feedkeeper/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/visualfusion/feedkeeper/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/visualfusion/feedkeeper/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/visualfusion/feedkeeper/releases/tag/v0.1.0
