# Changelog

All notable changes to FeedKeeper are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [semantic versioning](https://semver.org/) for its releases. The full release notes, including upgrade notes, are on the [releases page](https://github.com/visualfusion/feedkeeper/releases).

## [0.53.0] - 2026-12-13

### Changed
- **Editorial desktop header navigation & compact view switcher:** Replaced the bordered desktop navigation pill with iconless, left-aligned underline tabs next to the FeedKeeper logo, paired with a compact 2-icon list/newspaper switcher.
- **Pure-CSS Liquid Glass mobile tab bar:** Redesigned the floating mobile bottom bar with higher glass translucency, specular edge highlights, a borderless sliding active lens, stronger active icons, and compact labels in both light and dark modes.
- **Cleaner article cards on pointer devices:** Show read and star action buttons on article cards and list rows only on hover or focus on pointer devices (`@media (hover: hover)`), keeping touch devices unchanged.
- **Aligned editorial date header:** Styled the article list date header with the same accent rule and top spacing as Your Paper so switching tabs feels seamless.

### Fixed
- **Live unread counts in scope dropdown:** Folder and feed unread badges now update immediately when articles are opened, toggled, or marked as read on scroll without requiring a page reload.

## [0.52.2] - 2026-12-13

### Changed
- **Clarify web app installation & link to the native app (`General → Reading`, `Devices`):** Renamed the browser install prompt to **Install web app** across all locales (`de`, `en`, `ja`, `ru`) and added clean App Store links for the native iPhone, iPad, and Mac app under both **General → Reading** and **Settings → Devices**.
- **Devices list polish (`Settings → Devices`):** Properly formats platform names (`macOS`, `iOS`, `iPadOS`), adds platform-specific device icons, removes duplicate platform labels by displaying the app version as a compact badge alongside the device name, and updates the subtitle to include Mac (`iPhone, iPad, or Mac`).

## [0.52.1] - 2026-12-13

### Fixed
- **Center the "Mark all read" confirmation dialog in the viewport:** Render the confirmation dialog in `ItemsPage` via `createPortal(..., document.body)` with `autoFocus` on the confirm button so it stays centered above scrolled article lists instead of being offset by `.animate-page-fade`.

## [0.52.0] - 2026-12-13

### Added
- **Optional mark as read on scroll (`General → Reading`):** Opt-in per-browser toggle that automatically marks unread text articles as read once they scroll past the top of the viewport, using a debounced batch request (`POST /api/items/mark-read`) with offline queue support. Podcast episodes, YouTube/video items, saved articles, and search results are excluded; an unobtrusive **Mark all read** button appears at the bottom of the list when unread items remain.
- **Optional confirmation for "Mark all read" (`General → Reading`):** Enabled by default across the toolbar button, list-end button, and `Shift+A` shortcut. Turn it off to mark all displayed items as read immediately without a confirmation dialog.

## [0.51.7] - 2026-12-12

### Changed
- **Natural Japanese localization & terminology consistency:** Rewrote Japanese UI strings in the web reader (`web/src/i18n/locales/ja.json`), OAuth authorization pages (`server/src/oauth/pages.ts`), and built-in feed recommendation descriptions (`server/src/feeds/feedListsData.ts`) for idiomatic native phrasing, consistent katakana long-vowel orthography (`ブラウザー`, `フォルダー`, `フィルター`, `サーバー`, `プレーヤー`, `ユーザー`, `コネクター`), unified `Web` notation, and automated locale terminology checks (`web/test/locales.test.mjs`).

## [0.51.6] - 2026-12-11

### Fixed
- **Eliminate `source_busy` full-text retry loops:** `ArticleWorkPool` now retains origin host permits across HTTP redirects so parallel jobs from the same source host do not collide on a shared redirect target, and `fullTextQueue` caps `deferred` retries with exponential backoff instead of looping indefinitely and starving the queue.
- **Make scheduled database cleanup non-blocking:** Added batched async deletion (`runCleanupAsync`) for the nightly 03:00 scheduler and replaced blocking full `VACUUM;` calls on large databases with `PRAGMA optimize;` / `incremental_vacuum`, keeping health checks responsive during housekeeping.

## [0.51.5] - 2026-12-08

### Changed
- **Skip automatic full-text extraction for media enclosures (`0056_media_items_feed_only.sql`):** Podcast and video items with a media enclosure (`enclosure_url`) are now marked `feed_only` on ingest and skipped by background/automatic full-text scheduling so long episode transcripts are not fetched. Migration `0056_media_items_feed_only.sql` clears previously extracted `full_content_html` on enclosure items and bumps `content_revision` so clients refresh to the lighter feed show notes.

## [0.51.4] - 2026-12-08

### Fixed
- **Eliminate quadratic DOM walks in reader cleaning:** Replaced `range.toString()` offset scans (`charsBefore`) and nested `querySelector` calls (`leafBlocks`) in `contentNoise.ts` with linear `TreeWalker` passes, cutting processing time for large podcast transcripts and long articles from several seconds to under half a second.
- **Abort worker cleaning on client disconnect:** Added `warmReaderHtmlForResponse` so `/api/items` and `/api/v1` endpoints cancel queued or running worker cleaning tasks immediately when the client closes the connection.

## [0.51.3] - 2026-12-07

### Fixed
- **Eliminate item table scans (`0055_items_query_indexes.sql`):** Rewrote `listItemsForUser` and non-FTS `searchItemsForUser` to scope by user subscriptions, bookmarks, and notes via covering indexes (`idx_items_feed_eff_pub_v2`, `idx_items_feed_created`) instead of scanning all items across all accounts, and added `idx_items_fulltext_pending` for `scheduleFullTexts`.
- **Stop Bluesky/Mastodon full-text re-queue loops:** Persist `extraction_status = 'feed_only'` on insert and when `cachedFullText` serves social posts so pending items do not re-enter `full_text_jobs` every 15 seconds.

### Changed
- **Offload reader HTML cleaning and full-text post-processing to workers:** Added `warmReaderHtml` (`ExtractorWorkerPool`) for uncached API item batches, raised `readerCache` capacity with a 32 MiB memory cap and 512 KB passthrough guard, and moved extracted plain-text length and lead/gallery calculation into the extraction worker.

## [0.51.2] - 2026-12-07

### Fixed
- **Apple Podcasts storefront lookup:** Extract the optional two-letter country code from Apple Podcasts URLs (`/de/podcast/...`) via `applePodcastCountry` and pass `country=...` to the iTunes lookup API so region-specific podcasts resolve reliably.
- **Sync feed icon updates (`0054_sync_feed_icons.sql`):** Added SQLite triggers (`trg_changes_feed_icon_insert`, `trg_changes_feed_icon_update`) so clients receive a `subscription` sync change whenever a feed's cached icon hash is stored or updated.
- **Mastodon HTML tag stripping:** Hardened HTML tag stripping in the Mastodon adapter (`stripHtmlTags`) and updated `README.md`.

## [0.51.1] - 2026-12-07

### Changed
- **Explicit X & Reddit feed rejection and platform notes:**
  - Removed the discontinued `.rss` URL rewrite for `reddit.com` from `platformFeedCandidates` and excluded `reddit.com`, `x.com`, and `twitter.com` from Fediverse discovery.
  - Reject direct subscription and feed-URL updates to `x.com` / `twitter.com` (`x_feeds_unsupported`) and `reddit.com` (`reddit_feeds_unsupported`) before creating empty feeds, with localized explanations in the web reader (`en`, `de`, `ja`, `ru`).
  - Updated `feedErrorMessage` to show the Reddit discontinuation/blocking notice on HTTP `403`, `404`, `410`, and `429` for existing `reddit.com` subscriptions.
  - Updated `README.md` to document why X and Reddit are not supported directly due to provider restrictions while noting external RSS bridge compatibility.

## [0.51.0] - 2026-12-07

### Added
- **Native Mastodon & Fediverse API adapter:** Automatically resolves Mastodon profile feeds (`/@user.rss` or `/@user`) and hashtag feeds (`/tags/<tag>.rss` or `/tags/<tag>`) via the public `/api/v1` REST API (with RSS/Atom fallback on unsupported instances):
  - **Profile avatars as feed icons:** Uses the account avatar (`account.avatar`) as the primary feed icon (and syncs it synchronously when missing) instead of falling back to the instance favicon or assigning the avatar as article `artworkUrl`.
  - **Self-threads & rich post types:** Merges self-reply threads chronologically in the reader, formats polls with results, preserves content warnings (`spoiler_text`), renders link preview cards (`card`), quotes (`quote`), and boosts (`reblog`).
  - **Media & native MP4 enclosures:** Extracts videos and `gifv` clips as `video/mp4` enclosures with `preview_url` thumbnails and duration, audio clips with artwork, and attached images with alt text.
  - **Clean reader presentation:** Marks Mastodon status URLs (`feed_only`) so clients display the full post directly without attempting SPA full-text scraping or showing unavailable-article banners, and guards RSS/Atom fallback feeds against Mastodon `/accounts/avatars/` images being treated as hero artwork.

## [0.50.3] - 2026-12-07

### Fixed
- **Bluesky media & avatar CDN bypass:** Resolve `cdn.bsky.app` avatar and post images to ATProto `getBlob` URLs (`bsky.social/xrpc/com.atproto.sync.getBlob`) so server-side icon, image proxy, and offline archive fetches do not hit datacenter `403` blocks, and ensure image URLs match between article body and hero deduplication.
- **Bluesky MP4 videos & web video detection:** Serve Bluesky video enclosures directly as `video/mp4` via ATProto `getBlob` (with `.m3u8` fallback), recognize `.m3u8`/`application/x-mpegurl` enclosures as video across the web app (`NewspaperGrid`, `ItemsPage`, `MediaPlayer`, `ArticleReaderModal`), and include `icon_hash` cache-busting on web feed icons.
- **Bluesky icon refresh & stale image replacement:** Trigger synchronous Bluesky avatar sync whenever `feed_icons` has no stored icon, and replace legacy `cdn.bsky.app` item hero URLs on poll.

## [0.50.2] - 2026-12-07

### Fixed
- **Bluesky reader & icon polish:**
  - Mark Bluesky posts (`bsky.app/profile/*/post/*`) as `feed_only` so clients display the full post directly without showing "The full article is not available right now" or attempting SPA extraction.
  - Stop setting `artworkUrl` on Bluesky feeds (and clear stale `artwork_url` values on poll) so text-only posts do not inherit the profile avatar as an article hero image.
  - Refresh Bluesky avatar icons synchronously on upgrade without waiting for HTML icon discovery so the profile avatar appears immediately on the first sync.

## [0.50.1] - 2026-12-07

### Fixed
- **DOMPurify security updates:** Updated `dompurify` from `3.4.17` to `3.5.1` to address two `SAFE_FOR_TEMPLATES` template-reassembly bypass advisories.

### Changed
- Updated development dependencies `@types/react` (`19.3.3`), `vite` (`8.4.1`), and `globals` (`17.15.0`).

### Upgrade notes
- No database migrations.

## [0.50.0] - 2026-12-07

### Added
- **Native Bluesky feed adapter:** Profiles (`bsky.app/profile/<handle>` and `/rss`), custom feeds (`/profile/<handle>/feed/<rkey>`), and lists (`/profile/<handle>/lists/<rkey>`) now fetch structured posts via Bluesky's public ATProto AppView API (`public.api.bsky.app`), including profile avatars as feed icons, UTF-8 byte-offset facets (links, `@mentions`, `#hashtags`), images with alt text, external link preview cards, quote posts, HLS videos, repost labels, and chronological self-thread merging.
- **Automatic headline fallback:** Feed items without a `<title>` (such as Bluesky, Mastodon, and microblog feeds) now derive a clean headline from the first line or sentence of their text across RSS, Atom, and JSON Feeds.

### Changed
- **HLS video enclosure detection:** `detectFeedKind` now recognizes `application/x-mpegurl`, `application/vnd.apple.mpegurl`, and `.m3u8` enclosures as video rather than audio.

### Upgrade notes
- No database migrations.

## [0.49.0] - 2026-12-04

### Added
- **`feedkeeper setup` command:** Create the first admin account from the terminal with `docker compose exec -it feedkeeper feedkeeper setup` or `npx feedkeeper setup`. The Docker image now ships a `feedkeeper` command for this, and the setup prompt shows a FeedKeeper banner.

### Changed
- The README quick start explains how to create the first admin from the terminal in Docker.

### Upgrade notes
- No database migrations.

## [0.48.3] - 2026-12-03

### Changed
- **Worker-offloaded feed parsing and lead computation:** Large feed payloads (`>= 32 KB`) and batch lead/gallery extraction for incoming articles (`>= 5` new items) now run in the worker pool instead of blocking the main HTTP event loop.
- **Smaller upsert batches:** Reduced `UPSERT_BATCH_SIZE` and lead backfill batch size from `50` to `15` and store precomputed leads directly during `INSERT` to eliminate extra round-trips and keep API requests responsive during large imports.

### Upgrade notes
- No database migrations.

## [0.48.2] - 2026-12-02

### Changed
- Batch feed item upserts in a single SQLite transaction, cap items processed per poll cycle, and bound SQLite WAL growth for steadier polling under load.
- Add composite index migration `0053_items_feed_published_title_idx.sql` to speed up feed item lookups.

## [0.48.1] - 2026-12-02

### Fixed
- **WebSub callback hardening:** Added dedicated rate limits to `GET` and `POST /websub/callback/:token`, validated `hub.challenge` against a strict character allowlist, and added explicit `text/plain; charset=utf-8` and `X-Content-Type-Options: nosniff` response headers.
- **Feed media dimension parsing:** Rewrote `parseDimension` in `feedParser.ts` to trim and bound input before matching, eliminating polynomial regular expression backtracking on malformed dimension attributes.

### Changed
- Updated `fast-xml-parser` to `5.12.1` (resolving GHSA-7cfw-w2rf-f3jc) and the transitive development dependency `minimatch` from `11.0.5` to `11.0.10` (resolving GHSA-cf2h-pxjq-68xw / CVE-2026-140008).

### Upgrade notes
- No database migrations.

## [0.48.0] - 2026-12-01

### Added
- **WebSub (PubSubHubbub) push subscriptions:** Public HTTPS deployments automatically discover `hub` and `self` links (via HTTP `Link` headers, Atom/RSS markup, and JSON Feed `hubs`), subscribe with per-feed secrets, renew leases in the background, and ingest HMAC-verified pushes at `/websub/callback/:token` as soon as publishers send updates.

### Upgrade notes
- Migration `0052_websub.sql` adds the `websub_subscriptions` table automatically on startup. Local deployments without a public HTTPS `PUBLIC_URL` keep WebSub inactive unless `WEBSUB_ENABLED=true` is set.

## [0.47.13] - 2026-12-01

### Fixed
- **Duplicate feed articles:** Avoid creating duplicate items when a feed changes an article's GUID while its title and publication timestamp remain the same.

### Changed
- Updated React Router, SimpleWebAuthn, i18next, and development dependencies. Updated the transitive `cross-spawn` dependency to address a Windows command injection vulnerability.

### Upgrade notes
- No database migrations.

## [0.47.12] - 2026-11-26

### Changed
- **MCP edition publishing:** Mark publishing as potentially destructive because it replaces the active edition. Clients must supply the current revision and an idempotency UUID, and should confirm replacement with the user. Existing MCP clients must supply both fields.

### Upgrade notes
- No database migrations. MCP clients calling `publish_edition` must provide `expectedRevision` and `requestId`.

## [0.47.11] - 2026-11-26

### Added
- **MCP Registry metadata:** Prepared a separate self-hosted Core listing and added the required ownership identifier to the npm package.

### Fixed
- **Media and paywall cards in web reader:** Kept `data-media` and `data-source` attributes on links during HTML sanitization (instead of letting `ALLOW_DATA_ATTR: false` strip them) while still removing any other `data-*` attributes, so inline media cards and paywall links render properly again.

### Upgrade notes
- No database migrations.

## [0.47.10] - 2026-11-26

### Fixed
- **Responsive hero image variants:** Normalized width, aspect-ratio, and focal-point filename suffixes (such as `_w960_r1.5_fpx…`) in `heroImage` and `sanitizeHtml`, and cleared empty `<picture>` wrappers so duplicate responsive hero images and their captions are cleanly removed.
- **Orphaned related reading-time lists:** Stripped sidebar headings in `<p>` elements followed by `<ul>`/`<ol>` lists that only contain reading-time tokens (such as `1 Min`, `4 Min`) in the second half of an article.
- **Keyboard focus ring in article list:** Clicking an article card in the web reader list no longer activates the keyboard focus outline; the ring is now shown only for keyboard navigation (`J`/`K`, arrow keys).

### Upgrade notes
- No database migrations.

## [0.47.9] - 2026-11-26

### Added
- **Publisher website links in feed list:** Clicking the source domain under a feed row on the Feeds page now opens the original publisher website in a new tab (`rel="nofollow noopener noreferrer"`), while clicking the feed name continues to open its articles.
- **Clickable reader headlines:** Clicking an article's headline inside the web reader drawer opens the original article URL in a new tab.

### Changed
- **Media feed labels for notifications and badge counts:** Notification and badge count toggles in feed settings now adapt their wording for podcast and video feeds instead of referring to articles.

### Fixed
- **Proxied hero image deduplication & orphaned captions:** Unwrapped embedded original URLs from image proxies (`?url=…`, `?src=…`, `/https://…`) in both `sanitizeHtml` and `comparableImageKey`, and removed orphaned `<figure>` elements with captions when the duplicate hero image is stripped.
- **Dark mode link contrast in web reader:** Added a dedicated `--c-link` variable (`#7db3f5` in dark mode) for readable links inside `.reader-content`.
- **Short teaser reading time:** Hid the reading time badge in `ArticleReaderModal` when the displayed text has fewer than 40 words.

### Upgrade notes
- No database migrations.

## [0.47.8] - 2026-11-26

### Added
- **Feed favicons in scope selector:** Feeds in the article list's scope dropdown (`CustomSelect`) now display their favicon next to the feed name in both the trigger and options list.
- **Configurable UI language list:** Added support for an optional `<meta name="feedkeeper-languages">` tag to restrict available UI languages in `i18next` and `LanguageSwitcher` (defaults to all supported languages for self-hosting).

### Fixed
- **Search filter chips visibility & alignment:** Quick-filter chips (`Audio`, `Video`, `Notes`) now appear only when the search input is focused or active, align left-justified beneath the search field on desktop, and stay visible above the docked sticky toolbar backdrop.

### Upgrade notes
- No database migrations.

## [0.47.7] - 2026-11-26

### Added
- **Newsletter boilerplate cleanup:** Added English boilerplate patterns in `patterns/boilerplate/en.ts` to strip recurring newsletter footer chrome from platforms such as Substack, Ghost, and Beehiiv (action links like "View in browser", "Subscribe now", "Share this post", "Forwarded this email?", and subscription notices) across whole blocks, inline links, and `<br>`-separated footer lines (thanks to @TariQMah in #78).

### Fixed
- **Web reader notice placement & reading time:** Moved consent and full-text extraction notices below the article excerpt in `ArticleReaderModal` and hid the reading time badge on media items, consent walls, and short excerpts to match the native app.
- **Podcast & video view switcher:** Hid the list/newspaper view switcher on podcast and video feeds in `ItemsPage` since those feed kinds use dedicated media layouts.

### Upgrade notes
- No database migrations.

## [0.47.6] - 2026-11-26

### Fixed
- **YouTube embed Error 153 (`Referrer-Policy`):** Set `Referrer-Policy: strict-origin-when-cross-origin` on the server and YouTube `<iframe>` so `youtube-nocookie.com` embeds receive the origin header and play cleanly instead of showing Error 153.
- **Calm full-text notice in web reader:** Automatic reader extraction no longer shows a red error banner on failure (nor runs on podcast/YouTube items); manual full-text failures now render a calm, neutral notice matching the consent-wall style.
- **HTML entity decoding in show descriptions:** Replaced chained `.replace()` calls in `plainDescription` with a single-pass entity map (resolves CodeQL `js/double-escaping`).

### Upgrade notes
- No database migrations.

## [0.47.5] - 2026-11-26

### Added
- **Inline YouTube player in web reader:** Opening a YouTube feed item in the reader modal now displays a 16:9 thumbnail preview with a play button that loads `youtube-nocookie.com` inline on click, and marks YouTube items in list and newspaper cards.
- **Extended media enclosure parsing:** Added support for Atom `<link rel="enclosure">`, `<media:content>` arrays and `<media:group>` blocks, `.flac` audio files, and `application/ogg` MIME types.

### Fixed
- **Web audio & video playback CSP:** Added `media-src 'self' https: http:` and `frame-src 'self' https://www.youtube-nocookie.com https://www.youtube.com` to the Content Security Policy so external podcast/video streams and inline YouTube embeds play in Safari and other browsers.
- **Web podcast show views & playback:** `PodcastEpisodeList` now falls back to show artwork/icons, `MediaShowHeader` strips HTML tags from show descriptions, `NewspaperGrid` renders media chips, and `AudioPlayerContext` reapplies playback speed on metadata load and clears playing state on media errors.

### Upgrade notes
- No database migrations.

## [0.47.4] - 2026-11-26

### Fixed
- **Full-text SSRF retry loop:** Recorded a 7-day failed extraction attempt when `SsrfBlockedError` is raised so article URLs resolving to non-public addresses no longer stay `pending` and re-enter the background queue every 15 seconds.
- **Background full-text fairness & scheduler throttling:** Deduplicated subscribed feeds before scanning, capped per-feed background scheduling to 10 recent pending items per batch so high-volume firehose feeds cannot monopolize the queue, and added a 5-second refill cooldown in `pump()` to prevent tight SQLite/JS rescanning loops.
- **Exponential feed poll backoff on repeated failures:** Applied exponential backoff (up to 24 hours) after 3 consecutive poll errors in both `PollQueue.run()` and `seedDue()` so permanently broken or rate-limited feeds stop consuming poll slots every 15 minutes.

### Upgrade notes
- No database migrations.

## [0.47.3] - 2026-11-25

### Fixed
- **YouTube `media:description` & thumbnail replacement:** Unwrapped `rss-parser` array values in `extractXmlMediaDescription` so YouTube `<media:description>` text is stored, and stopped retaining legacy `youtube.com/v/...` Flash embed URLs over new `<media:thumbnail>` URLs on item updates.

### Upgrade notes
- No database migrations.

## [0.47.2] - 2026-11-25

### Fixed
- **YouTube descriptions & thumbnails:** Ignored non-image `<media:content>` types (such as legacy `application/x-shockwave-flash` video embeds) so `<media:thumbnail>` is stored as the item image, and extracted `<media:description>` from `<media:group>` as `contentSnippet` and `contentHtml`.

### Upgrade notes
- No database migrations.

## [0.47.1] - 2026-11-25

### Fixed
- **Show metadata delta sync & backfill:** Extended `trg_changes_feed_update` to emit subscription sync updates when `description`, `artwork_url`, or `detected_kind` change, and skipped conditional `ETag`/`Last-Modified` validators once for feeds still missing both show artwork and description.

### Upgrade notes
- Includes database migration `0051_sync_feed_media_metadata.sql` (applied automatically on startup).

## [0.47.0] - 2026-11-25

### Added
- **Podcast & video feed kinds and show metadata:** Added automatic `detected_kind` classification (`article`, `audio`, `video`) with optional per-feed `kind_override`, show `description` and `artwork_url` extraction (`<itunes:image>`, YouTube channel `og:image` / `og:description`), and episode-level `<itunes:image>` support for podcast artwork.
- **Persistent web media player & dedicated layouts:** Added a persistent mini/full web audio player with playback speed, 15s/30s skip, and position resume, plus a dedicated podcast episode list (`PodcastEpisodeList`), a 16:9 `VideoFeedGrid` with equal-height cards, and feed-kind-adapted filter labels and counts.

### Upgrade notes
- Includes database migration `0050_feed_media_metadata.sql` (applied automatically on startup).

## [0.46.1] - 2026-11-25

### Fixed
- **Search query tokenization:** Replaced the regular expression tokenizer in `searchQuery.ts` with a linear character scanner to eliminate potential regex backtracking on malformed quoted inputs.

### Upgrade notes
- No database migrations.

## [0.46.0] - 2026-11-25

### Added
- **Media playback position sync:** Added per-user audio and video playback position tracking (`item_media_positions`) with last-write-wins timestamp resolution, automatic reset to `0` (`completed`) at the end of an episode, `PUT /api/v1/items/:id/media-position` and `PUT /api/items/:itemId/media-position` endpoints, and automatic resume/save in the web player.
- **Search filter operators & chips:** Added `has:audio`, `has:video`, `has:media`, `has:notes`, `is:unread`, `is:read`, `is:starred`, and `feed:` operators to article search (including operator-only queries without free text) plus quick filter chips (`Audio`, `Video`, `Notes`) in the web app.
- **Automatic & suggested feed moves:** Permanent feed redirects (`301`/`308` leading to a valid feed) now update the feed URL automatically when unambiguous, while `410 Gone` responses trigger best-effort feed auto-discovery and surface a one-click `accept-move` suggestion in the API and web app.

### Upgrade notes
- Includes database migration `0049_media_positions_and_feed_moves.sql` (applied automatically on startup).

## [0.45.0] - 2026-11-25

### Added
- **Web reader keyboard shortcuts:** Added list navigation (`J`/`K` or `↓`/`↑`), opening articles (`Enter`/`O`), list-level actions (`M` for read/unread, `S` for save, `V` for open in browser), search focus (`/`), feed refresh (`R`), mark all read (`Shift+A`), and a `?` keyboard shortcuts modal (also accessible from the account menu) across English, German, Japanese, and Russian.
- **CLI diagnostics (`feedkeeper doctor`):** Added a read-only diagnostic command (`npx feedkeeper doctor`, `npm run doctor`) checking Node.js version, `SESSION_SECRET`, `PUBLIC_URL`, writable data/archive/cache paths, free disk space, and SQLite integrity (`PRAGMA quick_check` and applied migrations).

### Changed
- **Article modal shortcuts:** Aligned browser opening with the native apps on `V` (keeping `O` as a fallback) and ignored shortcut triggers while modifier keys or editable fields are active.

### Upgrade notes
- No database migrations.

## [0.44.3] - 2026-11-25

### Changed
- **oEmbed provider patterns:** Social and video embed recognition now loads host and URL schemes from a versioned snapshot of the [oEmbed provider registry](https://oembed.com/providers.json) (`server/src/feeds/content/patterns/providers.json`, refreshable via `npm run update:oembed-providers`) alongside custom rules for Threads, Facebook, `twitter.com`, and Mastodon, and adds Flickr support, contributed by [@Aaqibhafeezkhan](https://github.com/Aaqibhafeezkhan) in [#70](https://github.com/visualfusion/feedkeeper/pull/70).

### Upgrade notes
- No database migrations.

## [0.44.2] - 2026-11-25

### Fixed
- **Full-text extraction retry loops:** Stopped immediate 3-attempt retries on `could_not_extract_content` results, raised background cooldowns for `failed`, `bot_blocked`, and `timeout` items to 7 days, and limited the background full-text planner to `pending` items (within the last 14 days for standard auto-mode subscriptions).
- **Extractor worker memory growth:** Added a 256 MB V8 old-space limit (`resourceLimits`) to article extraction workers and automatically recycled each worker thread after 250 tasks (`EXTRACTOR_WORKER_MAX_TASKS`).

### Upgrade notes
- No database migrations.

## [0.44.1] - 2026-11-23

### Fixed
- **SQLite & MCP dependencies:** Updated `better-sqlite3` (`13.0.3` → `13.2.0` in [#75](https://github.com/visualfusion/feedkeeper/pull/75), avoiding `process.report.getReport()` hangs on Linux musl) and `@modelcontextprotocol/sdk` (`1.32.1` → `1.32.2` in [#74](https://github.com/visualfusion/feedkeeper/pull/74)).
- **Test environment isolation:** Deferred module imports in `mediaEnclosures.test.ts` until `SESSION_SECRET` is configured so the test suite passes in clean environments without a `.env` file.

### Changed
- **Tooling dependencies:** Updated `eslint` (`10.14.0` → `10.15.0` in [#71](https://github.com/visualfusion/feedkeeper/pull/71)) and `typescript-eslint` (`8.72.1` → `8.73.0` in [#72](https://github.com/visualfusion/feedkeeper/pull/72)).

### Upgrade notes
- No database migrations.

## [0.44.0] - 2026-11-23

### Added
- **Podcast & media enclosures:** Extracts audio and video enclosures (`<enclosure>`, `itunes:duration`, JSON Feed `attachments`) and `podcast:chapters` (`GET /api/items/:id/chapters`), shows episode durations in article lists, and embeds an HTML5 audio/video player with clickable chapter markers in the web reader.

### Fixed
- **Security dependencies:** Bumped `express` from `5.2.1` to `5.3.0` in [#73](https://github.com/visualfusion/feedkeeper/pull/73), bringing in upstream `qs` security fixes (`CVE-2026-2391` / `GHSA-w7fw-mjwx-w883`).

### Upgrade notes
- Migration `0048_item_media_enclosures.sql` adds `enclosure_url`, `enclosure_type`, `enclosure_duration_seconds`, and `chapters_url` columns to `items`.

## [0.43.0] - 2026-11-22

### Added
- **Russian web interface:** Full Russian localization (`ru`) for the web reader, settings, onboarding, OAuth sign-in and consent screens, and push test notifications, contributed by [@SadmL](https://github.com/SadmL) in [#69](https://github.com/visualfusion/feedkeeper/pull/69).
- **Localized starter lists:** Built-in feed list titles, list descriptions, and feed descriptions now support `ru` alongside English, German, and Japanese, and `GET /api/v1/feed-lists` accepts `ru` (including `N+1` in Science).

## [0.42.6] - 2026-11-22

### Added
- **Minimum items per feed in retention:** Keeps at least the newest `30` entries per feed (`RETENTION_MIN_ITEMS_PER_FEED` / `retentionMinItemsPerFeed`) exempt from age-based cleanup (`retentionReadDays` and `retentionMaxDays`), and exposes `minItemsPerFeed` in `/api/v1/meta` so apps apply the same rule.

### Fixed
- **YouTube feed thumbnails:** Extracts `<media:thumbnail>` and `<media:content>` from `<media:group>` in Atom feeds so YouTube channels and similar Media RSS feeds keep their preview images.

### Upgrade notes
- Migration `0047_retention_min_items.sql` adds the default `retention_min_items_per_feed = '30'` setting.

## [0.42.5] - 2026-11-22

### Fixed
- **Skip avatars and tiny icons as article hero images:** Ignores `media:content`, `media:thumbnail`, and inline feed `<img>` tags smaller than `100 px`, `avatars.githubusercontent.com` URLs, and avatar/icon/emoji classes so GitHub release, commit, and activity feeds no longer show stretched profile avatars instead of clean text cards or embedded screenshots.

### Changed
- **Docker Compose & translation guide:** Passes `ARCHIVE_PATH`, `CLIENT_IP_HEADER`, and `OAUTH_ALLOWED_REDIRECT_HOSTS` through `compose.yaml`, and expands `docs/translating.md` with plural rules and server localization touchpoints.

### Upgrade notes
- Migration `0046_drop_avatar_hero_images.sql` clears stored `avatars.githubusercontent.com` hero URLs from existing items and bumps `content_revision` so synced clients update automatically.

## [0.42.4] - 2026-11-22

### Added
- **Clearer feed error display in the web reader:** Shows feed fetch errors directly inside empty or failing feed views (`ItemsPage`) and clarifies Reddit `429` blocks in English, German, and Japanese instead of claiming automatic retries will succeed soon.

### Fixed
- **Security hardening:** Bounded batch subscription array iteration to `MAX_SUBSCRIPTION_BATCH` and replaced a dynamic `console.warn` format string in `archive.ts` with a fixed format string.
- **Lint:** Removed a redundant variable initialization in `extractorParser.ts`.

### Upgrade notes
- No database migrations.

## [0.42.3] - 2026-11-21

### Changed
- **Offloaded full-text HTML extraction:** Runs JSDOM, content cleanup rules, and Readability parsing in a dedicated worker-thread pool (`EXTRACTOR_WORKERS`, default `2`, 15s parse watchdog) so heavy pages and bulk imports no longer stall the HTTP event loop.
- **Bounded initial subscribe wait:** `subscribeToFeed` waits up to `POLL_SUBSCRIBE_WAIT_MS` (default `8000`ms) for the initial feed poll and returns immediately while slow publishers finish in the background queue.
- **Reader HTML cache:** Increases the in-memory cleaned reader HTML cache from 300 to 600 entries.

### Upgrade notes
- No database migrations.

## [0.42.2] - 2026-11-21

### Added
- **Clean Reddit RSS posts:** Unwraps Reddit Atom feed layout tables into standard reader paragraphs and thumbnails while removing the forum footer chrome (`submitted by /u/…`, `[link]`, `[comments]`), preserving external link targets for link posts.
- **Proactive rate-limit pacing:** Evaluates `X-RateLimit-Remaining` and `X-RateLimit-Reset` headers across feed responses (including `200 OK` and `304`) to defer hosts before hitting `429` limits.

### Fixed
- Passes the feed list label when subscribing during onboarding.

### Upgrade notes
- No database migrations. Existing stored articles are refreshed on re-poll or re-clean.

## [0.42.1] - 2026-11-20

### Fixed
- Feed summaries no longer show leading image filenames or copyright credits after update labels, including credits with abbreviated names.

### Upgrade notes
- No database migrations. Stored leads are refreshed with the updated cleanup rules.

## [0.42.0] - 2026-11-20

### Added
- **JSON Feed support:** FeedKeeper now discovers, validates, and polls JSON Feed v1 and v1.1 (`application/feed+json`), including feed icons, authors, HTML/text content, summaries, and cover/attachment images.
- **Extended platform discovery:** Paste links to YouTube channels (`/channel/UC...` and `/@handle`), Bluesky profiles, Mastodon/Fediverse handles (`/@user`), GitHub repositories/releases/commits, Substack profiles/publications, and Codeberg repositories to subscribe directly.

## [0.41.0] - 2026-11-19

### Added
- Per-feed notification and app icon count settings stay visible in browsers without Web Push or Badging API support. Notification preferences can be managed from any browser.
- Hosted integrations can add native devices to the same feed notification queue used by Web Push.

### Upgrade notes
- Migration `0045_native_push.sql` preserves existing Web Push registrations and pending delivery cursors.

## [0.40.0] - 2026-11-19

### Added
- Web hosts can register signed-in pages in the desktop navigation and mobile tab bar. Pages can open articles in the built-in reader and use the web app's Japanese line breaking.

### Upgrade notes
- No database migrations. The new navigation entries appear when a host registers them.

## [0.39.0] - 2026-11-19

### Added
- Reader feedback for curated editions: `GET`, `POST`, and `DELETE /api/v1/edition/feedback` (feature `edition.feedback`) store per-article up/down votes (`+1`, `-1`, `0`) with denormalized feed and title-keyword signals that survive retention cleanups and decay with a 30-day half-life.
- MCP curation enrichment: `get_edition_candidates` now returns `readerPreferences` (`likedSources`, `dislikedSources`, `likedTopics`, `dislikedTopics`), and candidate scoring applies bounded feedback multipliers without modifying chronological feed timelines.

### Upgrade notes
- One database migration (`0044_edition_feedback.sql`) runs automatically on start.

## [0.38.6] - 2026-11-19

### Fixed
- Edition selection now filters out rephrased follow-ups and duplicate coverage of the same developing story using significant title-word overlap, with stricter matching within the same source.

### Upgrade notes
- No migrations. The next edition selection uses the stricter deduplication rules automatically.

## [0.38.5] - 2026-11-17

### Fixed
- Article extraction no longer mistakes a "most read" ranking block, marked by its analytics label, for the article on pages whose story is short.
- Reader cleanup removes more page chrome at the start of a story: numeric dates (`2026-11-17`, `2026.11.17 Tue`, `2026年11月17日 17時54分`, also printed twice), relative ages (`4 minutes ago`, `vor 4 Minuten`, `4分前`), section kickers (`NEWS | Sound`), pager counts (`1 / 1`), a date followed by its category link, and a link that only repeats the headline with a label or time.
- Reader cleanup removes the tag cloud at the foot of a page (`Tags`, `Schlagwörter`, `注目ワード`) together with the navigation below it.
- A video link saved with a player's technical name as its label (`vimeo-player`, `YouTube video player`) now shows the platform name instead.

### Upgrade notes
- No migrations. Stored articles are cleaned when they are served; articles whose stored text is only a ranking block are corrected when they are fetched again.

## [0.38.4] - 2026-11-17

### Fixed
- Articles removed by retention no longer come back as new, unread articles (with a push notification) on the next poll while their feed still lists them. The server remembers removed articles per feed and forgets them once the feed stops listing them for 90 days or loses its last subscriber.
- A subscriber's poll interval now applies to their own subscription only. A shared feed polls at the shortest interval any of its subscribers chose, so one account can no longer slow a feed down for everyone else on the instance.
- Saving an article now works for every article a person may open, such as an article of their edition or one with their note from a feed they have left. Before, the save was confirmed but not stored.
- Changing a subscription's feed URL no longer fails with a server error when another account adds the same feed while the new address is being checked.

### Security
- Account signup is limited to five attempts per address and hour on instances with open registration.

### Upgrade notes
- Two database migrations run automatically on start. Existing subscriptions keep the poll interval their feed has today; new subscriptions start at the server default.

## [0.38.3] - 2026-11-16

### Fixed
- Article extraction now converts single-paragraph consent notices containing embedded video or social links into marked media cards, strips `<a-opt-in>` wrappers and "with your consent" embed notices, and removes Google News / Google Play badge images and trailing app-download calls.
- Reader cleanup now removes orphaned newsletter signup boxes, standalone ad-label sections, leading author profile avatars, orphaned recommendation headings with adjacent horizontal rules, standalone media type labels (`Bildbeitrag`, `Bild`, `Photo`, `写真`), and standalone image filenames shown as headings or links.

### Upgrade notes
- Articles that are already stored are cleaned when they are fetched again.

## [0.38.2] - 2026-11-16

### Changed
- Updated runtime and build dependencies (`otpauth` `9.6.0`, `jsdom` `31.0.1`, `i18next` `27.1.3`, `vite` `8.3.8`, `@tailwindcss/vite` `4.3.5`).

## [0.38.1] - 2026-11-15

### Fixed
- Article extraction removes trailing author social follow lines (`Follow …: X/Twitter, Bluesky, …`), orphaned trailing recommendation headings (`Top Stories`, `Topaktuell`, `関連記事`, and related titles), leading author bio cards when the feed already names the author, and empty leading bylines that only contain a date and a comment link.

### Upgrade notes
- Articles that are already stored are cleaned when they are fetched again.

## [0.38.0] - 2026-11-15

### Added
- Japanese text across the web app (headlines, excerpts, newspaper cards, and reader view) is now segmented into natural phrases with BudouX and `Intl.Segmenter` so lines wrap cleanly without breaking words apart on WebKit and Safari.
- Bundled third-party open-source license attributions (`THIRD-PARTY-LICENSES.md`, including the full Apache License 2.0 notice for BudouX) in the repository, Docker image, and npm package.

### Fixed
- Article extraction removes leftover gutted lists, wrapped sidebar headings, and inline breadcrumb trails near the start of articles, and matches hidden state declarations without dynamic regular expressions.
- Normalized remaining English web terminology (`canceled`) and updated `fast-xml-parser` to `5.12.0`.

## [0.37.0] - 2026-11-15

### Changed
- Japanese localization across the web app and OAuth consent pages now uses consistent terminology and punctuation (`ログイン` / `ログアウト` for sign-in and sign-out, `フォルダー` for folders, `購読` for subscriptions, `二要素認証` for two-factor authentication, `ワードフィルター` for word filters, and full-width Japanese punctuation without stray ASCII spaces).

### Fixed
- Background full-text extraction pauses a source host for 30 minutes after three HTTP 401/403 responses within five minutes and drops already queued background jobs for that host, preventing sources that block automated fetches from occupying the extraction queue. On-demand extraction in the reader remains unaffected.

## [0.36.11] - 2026-11-13

### Fixed
- Article text no longer keeps a hover card that a page shows only on mouseover (an author box with a "Read Full Bio" link), the heading of a table of contents that a script was meant to fill, or the heading of a comment box ("What do you think so far?"). A "preferred source on Google" call written without the site's name is removed, too, also as a link inside a short line or in front of a picture.

### Upgrade notes
- Articles that are already stored are cleaned when they are fetched again.

## [0.36.10] - 2026-11-11

### Fixed
- The article list no longer stays empty when a remembered or linked feed or folder filter points to a feed or folder that was deleted. The filter falls back to all feeds.

## [0.36.9] - 2026-11-11

### Changed
- Reissued 0.36.8 from GitHub-verified commits with a new npm package version and matching image provenance. No application behavior changed.

## [0.36.8] - 2026-11-11

### Changed
- Japanese text is set by the Japanese rules in the web app: texts with kana carry `lang="ja"` in the article reader, the interface uses Japanese system fonts, lines break by the Japanese rules (no punctuation at the start of a line, whole phrases where the browser supports it) and the letter spacing is not narrowed.

### Fixed
- A long Japanese lead or excerpt is cut at the end of a sentence or at a comma instead of in the middle of a word. Stored leads are derived again once.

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
- Automated regression testing verifying that all registered MCP tools expose title, description, and safety hints.

### Changed
- Enhanced descriptions for web-fetching and subscription tools with explicit references to the target API documentation.

## [0.36.4] - 2026-11-09

### Added
- New MCP tool `get_feed` for single-feed inspection, returning subscription settings, polling health, and unread counts by feed ID.

### Changed
- Comprehensive refinement of all MCP tool definitions and parameter schemas: added clear usage guidelines, explicit `.describe()` documentation to every parameter, return structures, and disambiguation between reading paths (`get_digest`, `get_new_items`, `list_items`, `search_items`, `get_edition_candidates`).
- Clarified distinction between `get_item` (cached content retrieval) and `fetch_full_text` (on-demand web extraction via Readability).
- Streamlined MCP toolset by removing redundant compatibility alias `generate_edition` and app-only client preference tools (`get_native_preferences`, `update_native_preferences`).

## [0.36.3] - 2026-11-09

### Added
- Local stdio MCP transport mode via `feedkeeper mcp` command and direct entrypoint `server/dist/mcp-stdio.js`, enabling local MCP client execution (such as Claude Desktop) and automated containerized MCP proxies without HTTP configuration.
- Support for `pnpm` workspaces and flat dependency hoisting via `pnpm-workspace.yaml` and `.npmrc`.
- Ownership verification manifest `glama.json` for MCP registry maintainer verification.

### Changed
- Automatically redirect server log outputs to stderr when running in stdio MCP mode or inside Glama container environments, guaranteeing clean JSON-RPC protocol communication on stdout.
- Updated npm dependencies to latest releases (`i18next`, `i18next-browser-languagedetector`, `vite`, `@vitejs/plugin-react`, `eslint`).

## [0.36.2] - 2026-11-08

### Added
- Ready-to-use Coolify service template and deployment documentation in `deploy/coolify/` with full support for Coolify's reverse proxy, automated SSL/TLS certificates, dynamic session secret generation and persistent SQLite storage.

### Changed
- Added Coolify alongside Unraid, CasaOS and Portainer in self-hosting documentation.

## [0.36.1] - 2026-11-08

### Changed
- Renamed the MCP tool `remove_muted_keyword` to `unmute_keyword` to align with the reversible action pattern across all FeedKeeper tools (`mark_read`/`mark_unread`, `bookmark_item`/`unbookmark_item`).
- Clarified tool descriptions for `delete_folder` and `unsubscribe_feed` to make explicit that deleting a folder keeps subscribed feeds intact and unsubscribing only affects the current user's subscription.

### Removed
- Removed the administrative `cleanup_database` tool from the MCP surface. Low-level database retention and VACUUM are fully automated by scheduled background tasks, eliminating unnecessary administrative blast radius from conversational AI contexts while adhering to the principle of least privilege.

## [0.36.0] - 2026-11-04

### Added
- `POST /api/v1/subscriptions/batch` subscribes to many feeds in one request (up to `limits.maxSubscriptionBatch`, 200; a longer list is rejected as a whole, so a client splits it into several requests), announced as `subscriptions.batch` in `/meta.features`. Addresses are checked like a single subscription, but a feed is not read first: it is stored and its first fetch joins the durable poll queue, so the answer comes in seconds, whatever the sources do, and the work goes on if the client goes away or is closed. Each address gets a result (`added`, `exists` or `invalid` with a reason); a feed that cannot be read shows its error on the subscription and is retried on the usual schedule. Folders are given by name, and sending a list again changes nothing. It is meant for any client that adds a whole OPML file or list of feeds, such as a native app or a script. `GET /api/v1/subscriptions/status?ids=…` tells how far the first fetch of those subscriptions has come (`loaded`, `failed`, `waiting`, as counts), cheap enough to ask every few seconds while a big import runs.

### Changed
- A feed's icon check (the publisher's home page and the icon downloads) runs after the poll has returned instead of inside it. Subscribing to a feed is answered as soon as the feed is stored, and the poll slot is free for the next feed sooner, which makes adding many feeds at once, including an OPML import in the web interface, noticeably quicker.
- Feeds that someone is waiting for, such as a new subscription or a manual refresh, are polled before scheduled work, and their downloads go ahead of scheduled polls and icon downloads in the shared request limit. A full waiting list admits such a download by turning away the newest background one. On a busy server, subscribing to many feeds at once no longer queues behind the regular update round.

### Fixed
- The time limit for a download (`POLL_REQUEST_TIMEOUT_MS`) now starts when the download gets its place in the shared request limit. Before, time spent waiting behind other requests counted against it, so a feed could fail with a timeout on a busy server although its source was quick. Waiting for a place is still limited, by the attempt timeout (`POLL_ATTEMPT_TIMEOUT_MS`).

### Upgrade notes
- No migration is needed. Clients that do not know `subscriptions.batch` keep subscribing one feed at a time; the apps use the new endpoints when `/meta.features` lists the feature.
- `POLL_REQUEST_TIMEOUT_MS` now counts from the download's first place in the shared request limit, and `POLL_ATTEMPT_TIMEOUT_MS` also limits how long a download waits for that place. Keep the request timeout within the attempt timeout, as before.

## [0.35.8] - 2026-11-04

### Fixed
- A site's own page header and navigation no longer stand in front of an article in the reader. Some publishers put their whole header into the article text: a menu of magazines with empty entries, service links, the logo and lists of the publisher's other pages. The new rule `page-chrome` removes a `<header>` that contains navigation (`<nav>`, `role="navigation"`, `<menu>` or a `<main>` area) and any navigation element of its own. An article's own header with a headline and a byline stays, and so does any element that holds a paragraph of 200 characters or more, so a broken page that wraps the story in a header is left alone. Like the other rules it runs when a page is fetched and when an article is served, so articles already stored are cleaned too.

## [0.35.7] - 2026-11-03

### Fixed
- Picture sources with a `>` inside a quoted attribute, such as `media="(resolution >= 3x)"`, no longer leave a piece of the tag (`= 3x)" type="image/avif">`) as visible text in the article. Image tags are now found with a pattern that respects quoted values.
- A block at the end of a story that holds only a one-symbol permanent link (for example the `★` some blogs add) is removed from the reader text. The new rule `permalink-glyphs` is language independent and leaves symbols inside sentences, links with text and blocks with more content alone.

## [0.35.6] - 2026-11-03

### Fixed
- Item titles lose the inline markup some feeds put into them, such as the `<b>` that Google Alerts wraps around the search term. Only formatting tags are removed; angle brackets in a real title stay.
- Links that run through Google's redirect (`google.com/url?...&url=<article>`), as Google Alerts sends them, point to the article itself, so the full-text fetch and the link in the apps use the real page. Items stored earlier are repaired once at startup.

### Upgrade notes
- Existing items with such title markup or redirect links are repaired once automatically on startup.

## [0.35.5] - 2026-11-02

### Fixed
- OPML imports accept more export variants, preserve source metadata and nested folder membership, and avoid storing URL fallbacks as custom labels. Exports keep custom labels distinct from source titles, and the server accepts common OPML content types.
- Unchanged feed polls no longer rewrite every existing article. Feed title, website and error changes reach native clients through delta sync, including clearing a recovered error.
- Native and MCP imports, feed discovery, subscription creation, URL changes and explicit refresh enforce sync capabilities. Invalid Authorization headers cannot fall back to a browser session, and signup/onboarding sessions include the account security version.
- Repeated folder creation returns accurate counts and applies explicitly supplied icons; conflicting renames return a conflict response in both APIs.
- Annotated articles remain in article lists after unsubscribing, curated editions retain access to their feed icons, and inbox deletion avoids creating an inbox or emitting intermediate note/state changes.
- Responsive and lazy images, including relative addresses and picture fallbacks, survive extraction and use local image URLs in archive and proxy responses.
- The web reader ignores late extraction results for other articles and preserves newer saved/read state. Unread and saved pagination no longer skips articles after local state changes.

### Upgrade notes
- Database migration `0041_sync_feed_metadata.sql` runs automatically on startup.

## [0.35.4] - 2026-11-02

### Added
- Metadata-only video landing pages (a poster image and broadcast metadata without editorial prose) are converted into a clean video card in the reader while keeping attribution lines intact.
- Content rule `lazy-images` replaces missing image sources, `data:` placeholders and inline `onerror` script fragments (`this.src=…`) accidentally parsed as image URLs with the real lazy-loaded image address during extraction and in the reader.
- Feed summaries and derived leads strip leading timestamped bylines, standalone image filenames and copyright notices before choosing the lead text (`LEAD_VERSION` 3), and remove repeated section-plus-`<time>` datelines at the start of an article across German, English and Japanese.
- The built-in MCP server now provides server instructions describing FeedKeeper's capabilities to connected AI clients and refines the `save_to_inbox` tool title.

### Upgrade notes
- No action is needed. No database migration. Stored leads are derived again in the background.

## [0.35.3] - 2026-11-02

### Added
- Content rules support Japanese patterns across boilerplate footers and call-to-actions, consent notices, script loading placeholders, play-button labels and recommendation sidebars.
- Reader cleaning strips consent walls, cookie banners, tracking choices and tail topic lists at the end of an article.
- Script loading placeholders and tracking pixels are cleaned in reader HTML as well as during full text extraction.

### Upgrade notes
- No action is needed. No database migration.

## [0.35.2] - 2026-11-01

### Fixed
- Online backups transfer all remaining database pages in a single step instead of small default batches. When concurrent background writes occur while backing up larger databases, SQLite would otherwise repeatedly restart page copying from the beginning and time out.

### Upgrade notes
- No action is needed. No database migration.

## [0.35.1] - 2026-10-28

### Added
- A feed entry that is only a poster linking to a video page (the title and "[mehr]" beside it) becomes a card for a video in the reader, like an embedded player. Such an entry is reported as `feed_only` with `content.isVideo`, so no client says the article is missing and a preview can say "Video" instead of showing nothing. A block that holds a picture is no longer removed as a repeated headline.

### Upgrade notes
- No action is needed. No database migration.

## [0.35.0] - 2026-10-28

### Fixed
- A feed with one empty `<guid/>` element (NASA) could not be saved at all: the element is read as an object, which the database refused, so the whole feed failed. Such an item is now identified by its link or title.

### Added
- Summaries and leads lose more clutter that feeds put in front of or behind the text: a value a generator printed for nothing ("None", "null"), the date line some content systems print under the headline ("Wed, 10/28/2026 - 15:00"), the credit of the picture ahead of the summary ("Source: Apple."), the reference line of a journal abstract ("Published online: …; doi:…"), Medium's "Continue reading on … »" and a note that the page carries affiliate links. A lead taken from the article text goes through the same clean-up as a summary, and a text that is only the headline, the author and a date stamp has no lead. Stored leads are derived again.
- Content rule `teaser-links` removes a link that only says "more" or "continue reading" at the end of a text, with its brackets ("Titel[mehr]"), in the reader and in the lead. A summary that is only the title and such a link no longer shows up as text.
- Feed discovery knows the feed addresses of platforms that do not announce them on the page: a subreddit or Reddit user, a Medium writer or publication, a YouTube playlist and a show on Apple Podcasts (found through Apple's lookup service).

### Changed
- The feed lists dropped feeds that were stale or carried neither text nor picture (A List Apart, 朝日新聞, シネマカフェ, Game*Spark) and Hacker News, whose feed holds only titles.

### Upgrade notes
- No action is needed. No database migration. Leads of stored articles are derived again in the background.

## [0.34.0] - 2026-10-28

### Added
- Feed lists by interest (news, technology, Apple, development, science, design, gaming, business, sport, culture; [how to suggest a feed](docs/feed-lists.md)) with a short description for every feed, in English, German and Japanese. The server serves them at `GET /api/v1/feed-lists` (feature `feed-lists`), so the native apps can offer them as a last step of setting up an empty account. Hosts that embed the server can replace them with `setFeedListsProvider`.
- In the web app, feeds from several lists can be chosen and added together. Each list's feeds go into a folder with its name; "All languages" shows feeds in other languages too.

### Changed
- The built-in starter packs moved from the web bundle into one file on the server (`feedListsData.ts`). `extensions.starterPacks` keeps working, and its feeds may now carry a `description`.

### Upgrade notes
- No action is needed. No database migration. Native apps find the lists through the feature `feed-lists` in `/meta`.

## [0.33.0] - 2026-10-28

### Added
- Content rules for the clutter that publishers put into their own text, checked against stored articles of real feeds:
  - `boilerplate` removes blocks that hold only a site's own line: a call to follow the site on Google (also "★ … bei Google bevorzugen ★"), the text of an App Store or Google Play button, the file name of a picture shown as text, "This article first appeared on …" and "Discuss this article" footers, the related links under a MacRumors story and The Verge's "Follow topics and authors" box with its list of names. Footers that stand as bare text between line breaks go as well.
  - `loading-placeholders` removes a block that holds only a loading label ("wird geladen …", "Loading…").
  - `tracking-pixels` removes one-pixel counting pictures (VG Wort).
  - `embed-headings` removes a heading that only repeats the title of the video or post card right after it.
  - `media-elements` turns a native `<audio>` or `<video>` element into one marked link to its file (`data-media="audio"` or `"video"`), or removes it when it names no address, so no player that cannot play stays in the text.
- A site's welcome heading ("Willkommen bei …", "Welcome to …") followed by links at the end of the text is treated like a list of other articles.

### Fixed
- Feed icons: When a site hides its page from the server (a consent or bot page without icon tags), the site's own `apple-touch-icon.png` and `favicon.ico` now rank above the logo that an RSS channel declares as `<image>`. That logo is often a wide or transparent banner. An `<icon>` element of the feed keeps its place.

### Upgrade notes
- No action is needed. No database migration. Articles that were stored before the upgrade keep their text; the new rules apply to articles fetched afterwards.

## [0.32.0] - 2026-10-27

### Added
- Blocked sources: `BLOCKED_FEED_HOSTS` lists domains (subdomains included) that the server never subscribes to, polls or fetches articles and images from. Feeds already stored for them stop updating and lose their articles, except saved ones, ones with notes and ones in a published edition; their subscriptions stay with the error `feed_blocked`. Subscribing to a blocked source answers `feed_blocked` with "This source is not available on this server."
- Hosts that embed the server can add their own list at runtime with `setBlockedHostsProvider`, and apply it to stored feeds with `purgeBlockedFeeds`.

### Upgrade notes
- No action is needed. The list is empty by default.

## [0.31.0] - 2026-10-27

### Added
- Native API: apps can read and change the profile of the signed-in account with their token. `PATCH /api/v1/me` changes the display name, `GET`, `PUT` and `DELETE /api/v1/me/avatar` read, set and remove the profile photo, and `GET /api/v1/me` returns `avatarUpdatedAt` as the version of the photo. Name and photo are the same as in the web app. Announced as `account-profile` in `/meta`; changes need a token with write scope.

### Upgrade notes
- No action is needed. Clients that do not know the new feature ignore it.

## [0.30.1] - 2026-10-26

### Changed
- Dependencies: updated React and React DOM to 19.3.1, Vite to 8.3.5, `@vitejs/plugin-react` to 6.1.2, and ESLint to 10.13.0.

## [0.30.0] - 2026-10-23

### Added
- App preferences: `clientSettings` stores one opaque JSON document per client namespace (for example `de.example.reader`), so any client can keep its own settings in step across devices without the server learning about them. Documents are limited to 16 KB, an account holds up to 8 namespaces, and a `null` document removes a namespace. Announced as `native-preferences.client-settings` in `/meta`.

### Upgrade notes
- The new setting is stored with the other app preferences; no action is needed. Clients that do not know it ignore it.

## [0.29.0] - 2026-10-23

### Added
- Mastodon posts embedded as an iframe (`/@user/<id>/embed` on any instance) become a link to the post like the other social platforms.
- Full-text extraction: an article whose publisher flags it as not free (`isAccessibleForFree: false`) but whose page carries enough text (2,500 characters or more) is now delivered instead of being refused as a paywall, and ends with a link marked `data-media="paywall"` to the original page, which the web reader and the apps show as "Read the full article · paywall". Shorter texts remain paywalled.
- Full-text extraction: lists of other articles inside the article's container ("Popular Stories", "Related articles", "Mehr zum Thema", plugin blocks such as `.yarpp-related`) are removed before the article is picked, so they no longer end up as part of the story.
- Reader: videos that a consent plugin holds back (Embed Privacy, Borlabs, Complianz, Real Cookie Banner and similar) no longer leave their notice ("external content … I agree") in the article. The address is looked up wherever the plugin keeps it, in a script, an attribute or encoded content, and the wrapper becomes one marked link to the video; without an address it goes. Plain WordPress embed blocks and `youtu.be` or `watch?v=` addresses are recognised too, and the link takes the embed's own title.
- Reader: posts of Instagram, X/Twitter, TikTok, Bluesky, Threads, Reddit and Facebook, and Spotify and SoundCloud players, no longer leave the empty scaffolding of the platform's script (a huge logo, an empty frame, the bar of a quotation) behind. Each becomes one plain link to the post, marked with `data-media="social"` or `"audio"` and `data-source` with the platform's name; a placeholder without a reachable post is left out. Together with the existing `data-media="video"`, the web reader shows all three as a card with an icon and the platform's name.

### Changed
- Reader and full-text extraction: the handling of embeds now lives in small content rules with pattern lists per language (`server/src/feeds/content/`), each with fixtures and an automatic idempotency check. How to add a rule or a pattern is described in `docs/content-rules.md`.

### Fixed
- Full-text extraction: a fetched page lost its videos before the reader could see them, because scripts, frames and `noscript` blocks were removed first and that is where players and consent plugins keep the address. Embeds are now turned into marked links before anything is removed, so YouTube, Vimeo and social posts survive extraction as cards.

### Upgrade notes
- Articles whose full text was fetched before this version keep their stored text until it is fetched again, so embeds, consent notices and related-article lists in older articles change only when an article is re-extracted.
- Contributors: the cleanup of embeds now lives in `server/src/feeds/content/`; see `docs/content-rules.md` before adding a rule or a pattern.

## [0.28.12] - 2026-10-22

### Changed
- Feed list: a feed whose last check failed now says why in plain words, for example "The source is not reachable right now (error 503). FeedKeeper tries again automatically." or "The feed was not found (error 404). Its address may have changed.", in English, German and Japanese, instead of the stored code. Refresh messages use the same wording. The stored code itself is unchanged in the API.

## [0.28.11] - 2026-10-21

### Fixed
- Feed list: the notification bell next to a feed only shows where the notification setting exists (the installed web app). In a normal browser tab there is no switch for it, so the bell is hidden there to avoid confusion.
- Edition candidates: articles already known to sit behind a paywall (their full text could not be fetched for that reason) are no longer offered for editions, whether automatic or curated.

## [0.28.10] - 2026-10-21

### Fixed
- Feed list: the drag handle for reordering feeds is visible again, also on touch screens where there is no hover, and sits in front of the icon.
- Reordering feeds on a tablet: dropping a feed no longer risks opening a web search for the dragged text. Only a feed-specific data type is dragged, rows accept the drop, and a drop elsewhere on the page is ignored while dragging. The links in a row can no longer be dragged away by accident.
- Feeds without an icon show their first letter on a coloured tile in the feed list, in the same colour the apps use for that source.

## [0.28.9] - 2026-10-21

### Added
- Articles load automatically: when you scroll near the end of a list the next page is fetched, with the loading spinner at the end, instead of a "Load more" button. A failed attempt shows a retry button rather than looping.
- Adding a feed: when a site offers several feeds, titles are shown in full (wrapping onto more lines) and feeds you already subscribe to are listed with a disabled "Already subscribed" button.

### Fixed
- Newspaper view: below the three-column layout (tablets in portrait, phones) a feature card is no longer larger than the others; its image, headline, text and spacing match the regular cards. On wide screens features look as before.
- `npm run setup`: the characters typed at the email and name prompts are shown again (raw mode switched the terminal's echo off).

## [0.28.8] - 2026-10-20

### Fixed
- Sign-in no longer shows "No connection" on the first load: when several requests were in flight while a login reset the offline cache, the service worker rejected the ones that started earlier and the web app took that for a lost connection. Such requests are now asked again with the new session, and answers from the old session are still never cached.
- Vector images (`.svg`) in articles are no longer pointed at the image proxy, which refuses them by design. They keep their original address instead of ending in a `415` error in the browser console.

## [0.28.7] - 2026-10-19

### Fixed
- Reader hero image deduplication and leading dateline cleanup: match aspect-ratio crop path variants (such as `/16x9-big/` vs `/16x7/` or numeric preset directories) across formats (`webp`, `avif`, `jpg`, `png`) when upgrading feed thumbnails, archiving saved articles, and filtering duplicate lead images in reader HTML. Strip `<picture>`/`<source>` wrappers left behind after removing a duplicate hero image, remove orphaned inline captions inside `<p>` that duplicate the removed lead image's `alt` text, and strip standalone prefixed datelines (such as `Stand: 19.10.2026 • 14:34 Uhr`) near the start of an article even when not wrapped in `<time>`.

## [0.28.6] - 2026-10-19

### Fixed
- Feed icon discovery and validation: fall back to the site's origin root when `<channel><link>` points to the feed path itself, include feed-declared `<icon>` and `<image><url>` elements, probe `/apple-touch-icon.png` before `/favicon.ico`, and reject completely transparent icons so blank 1-bit favicons never overwrite or masquerade as real feed artwork.

## [0.28.5] - 2026-10-19

### Fixed
- Limit feed count during OPML import: capped at 2,000 feed entries to guard against memory exhaustion and excessive queue pressure when parsing oversized outline files (thanks @yesheng-oss).
- Clean up React hook dependencies and stale render closures: resolved `react-hooks/exhaustive-deps` linter warnings across web client components, ensuring effects and callbacks track stable references properly (thanks @lb1192176991-lab).

### Fixed
- Resolve lazy-loaded images in article extraction: convert `data-lazy-src`, `data-src`, `data-original`, and responsive `data-lazy-srcset` / `data-srcset` attributes into standard `src` and `srcset` attributes before readability extraction. Inline images on WordPress blogs and publishers using client-side lazy loaders are no longer omitted or replaced with empty placeholders.
- Add diagnostic logging for article image proxy failures: log upstream fetch errors (such as publisher WAF challenges or network timeouts) to aid troubleshooting without exposing internal network details to clients.

## [0.28.3] - 2026-10-18

### Fixed
- Feed auto-discovery resilience: parsing network or HTTP errors (such as Cloudflare challenges on website landing pages) no longer abort the entire discovery pipeline, allowing alternate common feed paths to be probed.
- Feed candidate paths: added trailing-slash paths `/feed/` and `/rss/` to common feed discovery probes and probe trailing slash URL variants when direct feed inspection returns no result.
- Subscription error reporting: distinguish feed poll failures during initial subscription so clients receive specific errors (such as HTTP 403 or network errors) instead of generic no-feeds-found errors.

## [0.28.2] - 2026-10-18

### Fixed
- Exclude textless media and read-more-only entries from edition candidates and publication, regardless of publisher. Keep short reports and transcripts eligible, and leave library entries and existing editions unchanged.
- Remove repeated author and date lines wrapped in standalone inline elements from reader content. Keep author attribution when no author is available separately, and preserve inline mentions within the story.

## [0.28.1] - 2026-10-17

### Fixed
- Remove orphan product-card headers and empty ad-slot labels, including wrappers left by full-text extraction, with German, English and Japanese label recognition. Preserve actual advertising, affiliate disclosures and sponsored-article labels.
- Collapse identical adjacent desktop/mobile image copies in reader HTML while preserving distinct sources, links, responsive sources, captions and repetitions separated by text. Stored publisher HTML remains unchanged.

## [0.28.0] - 2026-10-17

### Added
- Empty gallery filtering: a gallery term in the URL path together with empty or read-more-only feed/body text marks an item as an empty gallery. Normal lists, search, notifications and edition curation omit these entries; short articles and photo captions remain visible. Bookmarked or annotated items remain in lists/search, and direct reads and sync retain the original data.
- Native clients can inspect `content.isEmptyGallery` (advertised by `item.empty-gallery`). Reclassification advances the content revision and emits an ordinary `item_content` sync update rather than a deletion.

### Fixed
- Isolate web offline article snapshots and queued changes by authenticated account. Clear private service-worker responses on login, expired sessions and account switches, and prevent late responses from refilling a later session's cache. Refresh account bindings across browser tabs.

### Upgrade notes
- Legacy web offline copies without account ownership are discarded; sign in online once to download a fresh account-bound copy.
- Migration `0040_empty_gallery.sql` adds the classification and schedules existing articles for the bounded metadata backfill. Existing entries are classified gradually after startup; new/updated feed entries and downloaded full text are classified immediately. No publisher content, saved state, notes or existing editions are removed. Subscription unread counts keep their existing raw-count semantics, as with keyword filtering.

## [0.27.2] - 2026-10-16

### Changed
- Database performance tuning: SQLite connections configure WAL pragmas (`synchronous = NORMAL`, `busy_timeout = 5000`, `temp_store = MEMORY`, `cache_size = -65536`) for lower disk latency during concurrent writes.
- Change log hydration and sequence tracking: change entity lookups for item content, read/bookmark states and notes are batched into single queries instead of separate lookups per change row. Monotonic sequence numbers survive change log pruning through dedicated triggers and `sync_state.last_seq`.
- Query planning and memory footprint: item search separates article ID ranking and pagination into a common table expression before joining full HTML columns, avoiding large text copies in temporary sort tables. Unused feed and retention cleanup queries avoid correlated subqueries over JSON arrays.
- Reader noise cleanup and worker scheduling: leading character counting short-circuits once the beginning of the article is passed, eliminating quadratic range traversals. Full-text worker queues back off adaptively, and image cache lookups reject known missing images immediately before queueing.

### Fixed
- FTS5 update trigger: the update trigger for full-text search columns matches the virtual table's schema, avoiding index inconsistencies during article updates.
- Token and OAuth touch throttling: access token and OAuth grant `last_used_at` timestamps are throttled in-memory to update at most once every 5 minutes, eliminating redundant database writes on frequent API requests.
- Full-text host cooldowns: internal queue deferrals no longer place the entire publisher host on cooldown, preserving throughput for other queued items from the same host.

### Upgrade notes
- Migration `0039_performance_indexes.sql` adds composite indexes for cascade deletes, housekeeping, item pagination and full-text candidates, and configures monotonic sync state sequence floor triggers.

## [0.27.1] - 2026-10-16

### Fixed
- An author that a feed's next poll adds or changes now moves the item's content revision, so clients that already hold the item (and sync by revision) learn of it. Before, only items that a client fetched after the poll showed their author. Migration `0038_author_revision.sql` adds the trigger; the extraction status is untouched, so no full text is fetched again.
- The English forms of the byline, comment-rules and ad-label rules: `Posted by`, `Words by` and similar bylines, headings such as "Community guidelines" and "House rules", and labels such as "Ad", "Sponsored content" and "Paid content" are handled like their German counterparts.

### Upgrade notes
- Migration `0038_author_revision.sql` adds a trigger. After the update, the next poll of each feed moves the revision of the items that gain an author, so synced clients fetch those items once more; no full text is fetched again.

## [0.27.0] - 2026-10-16

### Added
- Authors: items carry the `author` their feed names (`dc:creator`, RSS `author`, Atom `author`), advertised as `item.author`. When there are several, all of them are listed, joined by commas. An address without a name (`staff@site.test`), a generic name (`admin`, `editorial staff`) and the publication's own name are left out; `staff@site.test (Anna Muster)` becomes `Anna Muster`. The API, the legacy item API and MCP return it, and the web reader shows it beside the date. Items get their author on the next poll of their feed; a poll that names none keeps a known one.

### Changed
- A byline in the article text that only repeats the feed's author (`by Anna Muster | 15.10.2026`) is left out of the reader's HTML, since clients now show the name beside the date.

### Fixed
- Product cards of shop links: a card whose picture is only a CSS background (which no reader draws) and that holds a link and a price (a label such as "Produkthinweis", the product name and its price) is left out of the reader as a whole, so no label stands over an empty space and no price of the day outlasts the article. The article's own links and its affiliate disclosure stay.
- Video players in the reader: the play-button picture of a player (alt text such as "Video starten" or "Abspielen", or a file named `play_icon.svg`) is a picture no reader can draw without the publisher's script, and showed up as a broken image. It is removed; a player that is only a script-driven button without an address is left out with its label. What has an address stays as one plain link to the video, marked `data-media="video"`: a player's two links to the same video become one, and embeds of YouTube, Vimeo and Dailymotion as well as `<video>` elements with a source turn into a link as well. Embeds of other sites are left as they were.
- Page chrome at the edges of an article: a byline that ends in the date (`by Anna Muster | 15.10.2026 - 11:41`) keeps the author and loses the date, which the reader shows in its head. A comment section's house rules at the end of the text ("Comment rules", "Comment policy") go with everything below them. An ad label such as "Advertisement" or "Sponsored" with no ad behind it, because a script fills the slot, is dropped; sponsored content itself and its label stay. German labels are handled the same way.

### Upgrade notes
- Migration `0037_item_author.sql` adds one nullable column to `items`; nothing needs to be done. Existing items show an author once their feed is polled again.

## [0.26.6] - 2026-10-16

### Changed
- `ipaddr.js` 2.5.0 in the address check for feed hosts. It reports more special-purpose ranges as non-public and parses short forms such as `127.1` as loopback; nothing that was blocked before is allowed now (#20).

### Fixed
- Structured data as article text: JSON-LD that a page framework renders as an element of any name (`<component type="application/ld+json">`), or that stands alone as a block, no longer shows up in the reader.
- A line that is only a date or a reading time (`15. Oktober 2026, 10:51 Uhr`, `2 min`, `4 min read`) near the start of an article is dropped from the reader, which shows both in its own head; the same lines further into the story stay. German and English month names are recognised.
- Badges in two colour schemes: a link that holds several images with the same label and no other text (a light and a dark variant that the publisher's stylesheet switches between) no longer shows all of them at full size in the reader. The link keeps its label as text, or its first image when it has none. The call to action itself stays.
- A feed's thumbnail as the hero picture: when the feed names a small size of a picture (for example `…__wide__148` or `…-720x405.jpg`) and the article shows the same picture in a clearly larger size, that size becomes the item's picture, up to 2000 px wide. It applies to new items and as soon as an article's full text is stored.

## [0.26.5] - 2026-10-15

### Added
- A reverse-proxy guide ([docs/reverse-proxy.md](docs/reverse-proxy.md)) for exposing FeedKeeper over HTTPS with Caddy, nginx or Traefik: hostname and `PUBLIC_URL`, HSTS, `TRUST_PROXY` for single and chained proxies, when `CLIENT_IP_HEADER` is needed (Cloudflare and hosts that overwrite `X-Forwarded-For`), nginx's request-body limit for OPML imports, and optional buffering settings for the stateless MCP endpoint. It is linked from the README and the Raspberry Pi guide. Thanks to @Aaqibhafeezkhan for writing it (#32).

## [0.26.4] - 2026-10-14

### Fixed
- Pictures that a publisher wraps in its own element (`<a-img src="…">` around an `<img>` that only holds a grey placeholder) are shown in the reader HTML: the wrapper's address replaces the placeholder and the wrapper is removed.

## [0.26.3] - 2026-10-14

### Changed
- The reader HTML also drops a standalone date and a short section link (up to three words) that stand before the first paragraph, as publishers repeat them from the page head.

## [0.26.2] - 2026-10-14

### Changed
- Curated editions remain readable between publications, including after their publication window expires. Edition reads and legacy ensure requests return the last curated issue; candidates remain available for producers to publish a new selection.
- The reader HTML no longer carries tracking and scripting attributes (`data-*` hooks, `aria-*`, `role`, `on*` handlers, microdata) or ids that nothing links to. Links keep `href`, `rel` (including `sponsored`) and `target`, images keep their lazy-load sources, and ids that an in-article link points to stay. Pages that put a long JSON blob on every link are a fraction of their size.

### Fixed
- The internal `content_lead` and `lead_version` columns are no longer part of the raw item output of the MCP tools and the web app's item list; the lead is served as `lead` by the native API.

### Upgrade notes
- The edition contract now serves curated publications only. Legacy `POST /edition/generate` and MCP `generate_edition` calls remain compatible reads and never publish a replacement, including with `force`. Producers publish through `publish_edition`; `edition.automatic` is no longer advertised. Migration 0036 retires active legacy automatic slots without changing existing curated issues.

## [0.26.1] - 2026-10-14

### Added
- Items carry a `lead`: the beginning of the article as one line of plain text, up to about 600 characters, without breadcrumbs, credits, calls to action and similar page chrome. It is advertised as the `item.lead` feature, derived when content is stored and refreshed when it changes, and comes from the downloaded text when there is one and from the cleaned feed summary otherwise. Clients can use it for teasers instead of deriving text from the HTML.

### Changed
- Article text is cleaned of page chrome that publisher pages put inside the body. The reader HTML (`contentHtml`, `fullTextHtml`) loses breadcrumbs, in-page jump links, a standalone date line, a headline repeated at the start, media labels, language switchers and consent placeholders of embedded posts; credits, disclosures, sponsored and affiliate content stay. Snippets, the text format of MCP `get_item` and the text used for edition curation also lose credit lines, tag lists, calls to action, advertising notices and recommendation tails, and snippets lose the footers that feed plugins append. Nothing is stored differently, so the rules apply to existing articles too. See `docs/full-text.md`.
- The reader HTML no longer carries typography: fonts, sizes, colours, alignment, classes and presentational tags are removed, so clients set the type themselves. Structure (headings, paragraphs, lists, quotes, tables, links, images) and emphasis (bold, italic, including emphasis that was only an inline style) are kept.

### Fixed
- Feeds that give an item only a `guid` that is a web address (no `link` element) now use it as the article address, so the full text can be fetched for such items. Existing items pick it up on the next poll.
- A feed that alternates between a full and a shortened variant of the same item no longer changes the stored content, and so its content revision, on every poll. The summary is kept together with the longer body it belongs to.

### Upgrade notes
- Migration 0035 adds two nullable columns to the items table. Leads of stored articles are derived in the background after the first start, in small batches, and are served derived on the spot until then.

## [0.26.0] - 2026-10-14

### Added
- Curated editions can carry a presentation plan (`layout`), published through `publish_edition` and advertised as the `edition.layout` feature. It names a character for the day (one topic dominates, a calm day, many short items) and blocks in reading order: lead, dossier (an overview topic with its stories), feature, standard, briefs, photo and quote. It says what matters and what belongs together; clients decide how to set it. The plan is validated against the issue, returned with the edition and in sync, and ignored by older clients. Issues without a plan are unchanged.

### Upgrade notes
- Migration 0034 adds a nullable column to the editions table and changes nothing else.

## [0.25.1] - 2026-10-13

### Changed
- The shortlist of edition candidates (`get_edition_candidates` and agents that curate an edition) gives every source its fair share instead of being filled with whatever is freshest. A source can take at most the shortlist size divided by the number of sources, rotated by what the last editions already showed, and quiet sources keep all their articles. A single source can still fill the whole list. The automatic edition is unchanged.

## [0.25.0] - 2026-10-13

### Changed
- On narrow screens the settings are a list of pages instead of a row of chips: each section shows its icon, name and description under its group heading, opens as its own page and has a back link. The side navigation on wide screens is unchanged. Sections added by a hosting product appear in the list automatically, and `shortLabel` is still accepted but no longer shown.

## [0.24.1] - 2026-10-13

### Fixed
- Opening FeedKeeper over plain `http://` (for example `http://localhost:3000` or an address in the home network) in Safari showed a blank page. The server now sends `upgrade-insecure-requests` and HSTS only when `PUBLIC_URL` is an `https://` address.

### Changed
- The connected clients under Settings → MCP are now called AI assistants instead of apps, so they are not confused with the FeedKeeper apps.
- The welcome card starts with its heading, and the short introduction card uses the same icons as the controls it describes.

## [0.24.0] - 2026-10-13

### Changed
- Full-text preparation continuously fills available workers. Reader requests and background work share article jobs, with configurable concurrency, host limits and bounded waiting.
- Normal proxied article images expire after at most six hours and support conditional requests. Archived images keep their fixed version.

### Fixed
- Broad relevance searches compute article rankings once, keeping the API responsive while feeds are updating.
- Slow sources and retry delays no longer hold up unrelated full-text jobs. HTTP 429/503 responses respect `Retry-After`, and interrupted jobs resume after shutdown.
- The web offline cache refreshes ordinary article images instead of keeping them indefinitely.

### Upgrade notes
- Migration 0033 extends the existing full-text queue. Run one process per database and stop the old process before upgrading. See [full-text fetching](docs/full-text.md) for settings and rollback.

## [0.23.1] - 2026-10-13

### Fixed
- Articles whose feed gave no readable publish date (a localised weekday name, "gestern", an empty value) were stored with that text. It sorted above every dated article, so they stayed at the top of the list, and they never aged. Articles with a placeholder date such as 1970-01-01 were removed by the age cleanup the night after they arrived. Both now use the time FeedKeeper stored the article, and a migration repairs entries that are already stored.
- Articles without a publish date no longer sort below every dated article in lists and search.
- Changing the password signs out every other browser. Access tokens, paired devices and connected apps keep working.
- Signing in with an address that has no account takes as long as a wrong password, so the response time no longer shows which addresses are registered.
- A search that mixes Latin words with Japanese, Cyrillic or Greek words only searched for the Latin ones. Every word has to match now.
- A malformed client id in the credentials of an OAuth token request is answered as an unknown client instead of a server error.

### Changed
- The documentation says that `SESSION_SECRET` also protects the two-factor keys and belongs with the backups.

## [0.23.0] - 2026-10-13

### Added
- A `feedkeeper` command that runs the server from npm: `npx feedkeeper`, or installed globally. It keeps the database, the archive and a generated session secret in one data folder (`~/.feedkeeper` by default) and takes `--port`, `--public-url` and `--data-dir`. `feedkeeper backup <file>` and `feedkeeper restore <file> --force` run the backup tool with the same settings. `npm run pack:npm` assembles the package.
- Without a configured `SESSION_SECRET`, the Docker image and the `feedkeeper` command create one on the first start and keep it in the data folder. A secret from the environment is never replaced.
- Templates for Unraid, CasaOS and Portainer in `deploy/`, described in [Running FeedKeeper on Unraid, CasaOS and Portainer](docs/deployment-homelab.md).
- Guides for [Raspberry Pi](docs/deployment-raspberry-pi.md) and for [Node.js without Docker](docs/deployment-npm.md), and an overview of all ways to run FeedKeeper in the README.

### Changed
- The Docker image starts through the `feedkeeper` command. The environment variables, the port and the data volume are unchanged.
- The README's Docker backup and restore commands use `feedkeeper backup` and `feedkeeper restore`, which also work when the secret was generated rather than configured.

### Fixed
- Restoring a backup from a location nothing can be written to, such as a single file mounted into a container, failed with "attempt to write a readonly database".

### Upgrade notes
- No database migration or configuration change is needed. Installations with a `SESSION_SECRET` keep using it. Pull the new image and restart.
- A container that overrides the image's command with `node server/dist/server.js` keeps working as before; only the default command changed.

## [0.22.1] - 2026-10-13

### Added
- Hosts can set the page title and description of the web app through `window.feedkeeperExtensions.meta`, by language like footer links. See [Extending the web app](docs/extending-the-web-app.md#page-title-and-description).

### Changed
- The README points to the hosted edition in its own short section instead of a banner above the screenshots.

### Upgrade notes
- No database migration or configuration change is needed. Without `meta` in `window.feedkeeperExtensions` the web app keeps its title and description.

## [0.22.0] - 2026-10-12

### Added
- Sign in with a passkey directly from the email field using browser autofill. Supporting browsers no longer show a separate passkey button; other WebAuthn browsers retain a text link.
- On-demand modal reauthentication dialog for protected security actions (passkey registration, passkey removal, authenticator setup/disable, and recovery code generation), allowing confirmation via passkey biometrics without typing a password.
- Feeds with active notifications display a visual bell icon directly in the feed list row.
- Structured onboarding welcome experience for accounts without feeds, featuring theme discovery starter packs, single website subscription, and OPML import.
- Support for custom `loginSubtitle` in public configuration.

### Changed
- Replaced emojis across the onboarding flow, starter pack categories, and view navigation with crisp inline SVG vector icons.
- Updated newspaper view toggle button icon in the articles page top bar to match the new newspaper vector icon.

### Fixed
- Reauth modal dialog is now mounted directly to the document body via a React portal, ensuring it is centered across the entire viewport with a full-screen backdrop.
- Security status and alert feedback messages are now formatted inside structured banners with proper card padding, theme-aware styling, and status icons.
- Relaxed rate limiting and security challenge attempt budgets (up to 15 attempts, 5-minute window) to prevent accidental lockouts.
- Display the welcome onboarding experience on the articles page when an account has 0 feeds regardless of route query filters, and automatically strip zombie `?folder=` / `?feed=` parameters.
- Passkey names and removal controls stay aligned on small screens; responsive forms stack properly on mobile.
- Authenticator setup is displayed as pending until the confirmation code is accepted; multilingual feedback in German, English, and Japanese.

### Upgrade notes
- No database migration or configuration change is needed. Existing passkeys and sessions continue to work seamlessly on the same HTTPS origin.

## [0.21.0] - 2026-10-11

### Changed
- Article lists select a page before loading full article content, reducing database work on larger libraries.
- Article images share a bounded disk cache and concurrent downloads within each feed. Missing images are cached briefly; saved articles reuse cached files while keeping their permanent copies.

### Upgrade notes
- No database migration or additional service is needed. The image cache defaults to 256 MiB next to the database; keep it separate from the archive and use one process per cache directory. See [Article images](README.md#article-images) for settings and rollback guidance.

## [0.20.0] - 2026-10-09

### Changed
- Feeds update in parallel with configurable limits for the server and each source. Scheduled and manual refreshes, subscriptions and OPML imports share the same queue; a slow feed no longer holds up the rest.
- Temporary failures retry with backoff, and sources' `Retry-After` requests are respected. Pending updates survive a restart.
- Push notifications run separately from feed updates and resume after a restart. Concurrent refreshes of the same feed share one fetch and do not send duplicate notifications.
- The web reader shows when a refresh is still pending, in English, German and Japanese.

### Added
- Polling settings and queue metrics. See [Feed polling](docs/feed-polling.md) for configuration and upgrade guidance.

### Upgrade notes
- Back up the database before updating; the two new migrations run automatically. Use one application process per database and allow 45 seconds for shutdown. The supplied Docker Compose file includes the new settings and shutdown grace period.

## [0.19.0] - 2026-10-09

### Added
- Passkeys for every installation: register and name multiple credentials in Settings → Account, sign in without a password, and remove credentials individually. WebAuthn checks the configured origin and requires device PIN or biometric verification.
- Optional two-factor authentication with an authenticator app (TOTP), QR/manual setup, ten single-use recovery codes and protected security settings. Password and OAuth sign-ins honor the second factor; a user-verified passkey can sign in on its own.
- Local operator recovery command `npm run security:recover -- --email reader@example.org --confirm` for a lost authenticator and recovery codes. It removes the factor and revokes access without changing the password or passkeys.
- [Account security guide](docs/account-security.md) covering HTTPS, stable domains, backups, recovery and the shared authentication API.

### Security
- Enabling or disabling TOTP revokes other browser sessions, device/API tokens, OAuth grants, pairing codes and pending sign-ins. The current browser stays open to save recovery codes. Security changes require fresh identity confirmation; API and read-only tokens cannot change factors.
- Authenticator secrets are encrypted; recovery codes and short-lived, purpose-bound challenge handles are hashed. Accepted authenticator codes and recovery codes cannot be reused.

### Upgrade notes
- Back up the database **and `SESSION_SECRET`** before updating. The secret also protects encrypted authenticator keys; rotating it requires authenticator recovery and re-enrollment. Migration `0029` runs automatically; existing accounts keep their current login until they opt in.
- Set `PUBLIC_URL` to the stable external HTTPS origin before enrolling passkeys. Localhost is supported for development; ordinary HTTP LAN addresses cannot use passkeys.

## [0.18.0] - 2026-10-08

### Added
- Extension point `articlesNotice`: a host can show one card above the list of articles, for example what a plan includes. It appears for accounts that already have feeds and only after the person has closed the short tour, so one card is shown at a time. `applies(user)` decides whether it is still to be shown; closing it is up to the host's content.
- An account whose plan does not include the `sync` feature (a hosted service after the trial) can no longer add, import or update feeds: the API answers `403 capability_not_available` (with `manageUrl`) for adding a feed, discovering feeds, importing OPML, refreshing one or all feeds and creating a folder. Reading, exporting and deleting stay available. The web app switches off the buttons for these actions (add, import, refresh, pull to refresh, new folder), explains why in a notice on the articles and feeds pages (and instead of the welcome card for an account without feeds) and links to the plan when the server says where it can be changed. Self-hosted instances send no limits and are not affected.

### Changed
- The poller does not fetch a feed that only accounts without the `sync` feature subscribe to; a feed that anyone with it subscribes to is fetched as before.

## [0.17.0] - 2026-10-08

### Added
- A welcome card for a person without feeds, on the articles page and on the feeds page: add a website by its address, pick a starter pack (news, technology, Apple, science, design; the feeds in the language of the app first, Japanese readers get Japanese feeds only) or import an OPML file. A pack subscribes its feeds into a folder with the pack's name.
- A short introduction ("A short tour") on the articles page: the list and newspaper views, the unread filter, the star for saving, and folders. Every account sees it once, existing accounts included, as soon as it has feeds; closing it is stored with the account (`POST /api/auth/me/intro`, `intro_dismissed_at` on the user, migration `0028`), so it stays closed on every device.
- Extension point `passwordCard`: a host that signs people in another way (single sign-on, Sign in with Apple) can replace the password card of the account page, for everyone or, with `applies`, for the users who have no password.
- Extension points `starterPacks` and `onboarding` let a host add packs, replace the list, and show its own content above the first steps.
- Footer links can carry a small `icon` and be limited to some `placements` (`login`, `menu`, `page`), so a host no longer needs style rules to decorate or hide them.

### Changed
- The articles page tells the empty cases apart: no feeds (welcome card), feeds that have not been fetched yet (a waiting message that updates itself), everything read ("All caught up" with a button to show all), no search result, and a load error with a retry button.
- The language is only stored when the person picks one (cookie `fk_lang` and local storage); without a choice the app follows the system's language. Until now the language the browser reported was stored as if it had been chosen. A choice made on another page of the same site, such as the landing page of a hosted service, applies in the app too.
- When the language changes, host scripts are told to read their settings sections and footer links again, and the content they put into the page (settings sections, sign-in form, password card, welcome content) is built again in the new language.
- The "Add feed" button on the feeds page no longer appears twice while there are no feeds.

### Fixed
- Titles of feeds and articles with line breaks or runs of spaces (for example "A List Apart: The Full Feed" with a leading line break) are cleaned up when they are fetched and shown as one line, which also fixes odd spacing in the unsubscribe dialog.
- The "Follow system" label of the Japanese theme switch was so long that it wrapped over three lines; it now reads "システム".

## [0.16.2] - 2026-10-07

### Security
- The service worker stored a copy of every GET request outside `/api/` and answered with it first. FeedKeeper itself serves nothing user-specific there, but a product built on it that adds its own pages or API under another path would have shown one account another account's data in the same browser. The worker now only caches the app's static files (the files next to `index.html`) and `/assets/`; every other path goes to the network.

## [0.16.1] - 2026-10-06

### Changed
- Settings → MCP explains signing in with OAuth as the recommended way to connect ChatGPT, Claude and other apps, step by step. Tokens are now described as the second option for scripts and clients without connector support.
- The README has a quick start and a "Why FeedKeeper?" section near the top, and describes OAuth sign-in for MCP clients. The changelog is shorter.
- ESLint runs as part of `npm run lint` and in CI. Unused code and a few unnecessary regex escapes found by it were removed.

### Security
- Updated `source-map-js` and the MCP SDK (1.32.1) to clear an `npm audit` finding.

## [0.16.0] - 2026-10-06

### Added
- Extension points for the web app, for operators and products built on FeedKeeper: a script on the page can add settings sections, add footer links (such as a legal notice) and replace the sign-in form, for example with a company single sign-on. See [Extending the web app](docs/extending-the-web-app.md).

## [0.15.1] - 2026-10-06

### Fixed
- Connectors could sign in through OAuth but never complete the consent, because the form post was rejected as coming from another site. The origin check now relies on `Sec-Fetch-Site`.

### Changed
- The web app shows the new FeedKeeper wordmark next to the logo.

## [0.15.0] - 2026-10-06

### Added
- OAuth 2.1 sign-in for the remote MCP endpoint, so connectors such as ChatGPT and Claude can connect without a hand-made token: discovery metadata, dynamic client registration, authorization code flow with PKCE, refresh-token rotation and revocation. The consent page asks every time and lets you choose read-only or read and write. OAuth tokens expire (access 1 hour, refresh 30 days) and only work on `/mcp`; existing `fk_` tokens are unchanged. `OAUTH_ALLOWED_REDIRECT_HOSTS` optionally limits which hosts may register.
- Settings → MCP lists the apps that signed in through OAuth and lets you disconnect them.

## [0.14.2] - 2026-10-06

### Fixed
- Behind a CDN, all visitors of one edge shared the rate limits. `TRUST_PROXY` now accepts a list of trusted proxies (addresses, CIDR ranges, `loopback`, `linklocal`, `uniquelocal`) or a hop count, and `CLIENT_IP_HEADER` (e.g. `CF-Connecting-IP`) takes the client address from the CDN's header, as needed on Uberspace. An invalid value stops the server at startup.

## [0.14.1] - 2026-10-05

### Fixed
- A memory leak during full-text extraction in long-running processes, and much faster extraction and background queue queries on small servers.

## [0.14.0] - 2026-10-05

### Added
- Background preparation of articles for every reader: persistent jobs, per-article extraction outcomes with retry times, and content changes in native sync. Selected articles can be prepared through `POST /api/v1/items/prepare`.
- MCP: long articles can be read in parts (HTML or plain text) with revision checks, so nothing is silently cut off.

### Changed
- Full-text preparation prioritizes active editions, saved articles and notes, using at most two concurrent requests and one per host.
- Paywalls and consent walls are remembered per article instead of disabling a whole feed; richer stored content is not replaced by shorter extracts.
- All article images go through the server's image proxy, still with SSRF and ownership checks.

### Fixed
- Full-text search stays consistent when only an article's metadata changes.

## [0.13.0] - 2026-10-05

### Added
- Universal Inbox (read it later): save web pages, URLs and notes to a personal inbox with automatic text and image archiving (`POST /api/v1/inbox`, MCP tool `save_to_inbox`). Inbox items are exempt from cleanup.
- Edition overviews with up to five topics and validated article links, for MCP publishers and native clients.

### Fixed
- Setting section preferences no longer overrides the default article count of an edition.

## [0.12.0] - 2026-10-04

### Added
- Account capabilities: `GET /api/v1/me` and `GET /api/auth/me` list the features of an account, so clients can adapt. Hosted or downstream distributions can plug in their own capability rules; the open source server grants everything.
- A ready-made Claude Desktop and Cowork configuration in the MCP settings, token included.

### Changed
- Disabling a feature never deletes stored content; notes and editions stay readable and notes can still be exported or deleted.

## [0.11.0] - 2026-10-04

### Added
- Automatic editions for native apps: up to 24 unread stories chosen by freshness, preferred sections, source diversity and duplicate detection, in morning, midday and evening issues.
- App-only reading preferences (`/api/v1/native-preferences`) that sync section order, newspaper visibility and edition size without touching the web reader.
- Edition endpoints and MCP tools (`get_edition`, `get_edition_candidates`, `generate_edition`, `dismiss_edition`, `get_native_preferences`, `update_native_preferences`) so agents can inspect, curate and publish an issue with revision checks and safe retries.

### Changed
- Curated editions take priority over automatic ones until they expire (24 hours by default, at most seven days).
- Feed icons prefer SVG and the largest declared icons, including web app manifests; SVG icons are stored as 512-pixel PNGs.

## [0.10.1] - 2026-10-03

### Changed
- Feed icons from SVG and ICO sources are stored as PNG so web and native clients share one image.

### Fixed
- Deleting a note detects edits from another device.
- Feed icons are rechecked about once a week, even when the feed returns 304.

## [0.10.0] - 2026-10-03

### Added
- Full-text search with SQLite FTS5 (`GET /api/v1/search`) over titles, snippets, cached full text and notes, ranked by BM25, diacritic-insensitive, with phrase support.
- Article notes in Markdown, synced across devices, exportable as files, and exempt from cleanup.
- A curated daily edition (`GET /api/v1/edition`) that MCP clients can assemble with `publish_edition`.
- Feed icons served by the server with hashes and ETags, and SF Symbols for folders.
- Retention rules in `GET /api/v1/meta`, so offline clients can mirror the server's housekeeping.

## [0.9.0] - 2026-10-02

### Added
- Groundwork for native apps: `GET /api/v1/meta`, device pairing with a QR code (Settings → Devices) and a revocable token per device. See `docs/design/native-api.md`.
- Incremental sync (`GET /api/v1/sync`) and idempotent offline changes (`POST /api/v1/mutations`), plus subscriptions, folders, muted keywords, articles, full text, images, OPML and an overview under `/api/v1`, described in `docs/openapi.yaml`.
- MCP: `get_digest`, `get_overview`, the `maxChars` option of `get_item`, shorter `get_new_items` results, push settings in `update_feed`, prompts (`daily_briefing`, `catch_up_on_topic`, `saved_reading_list`, `triage_unread`) and resources.

## [0.8.0] - 2026-10-02

### Added
- A service worker: the installed app starts without a connection and shows the articles, feeds and images you loaded last, with an offline notice. Cached account data is removed on logout.
- An offline copy keeps your saved articles (up to 300) and the newest 100 unread ones on the device with their full text and images, so they can be read, searched and filtered without a connection. Images of articles that are not archived are fetched through the server, which only serves images an article itself shows. A setting turns the offline copy off.
- Marking read and saving work offline: the changes are kept and sent when the connection is back.
- Web Push notifications for new articles, switched on per feed (Feeds → Edit) and per device (Settings), with a test button. Articles that match your muted keywords are not announced, and a feed's first fetch stays silent. A tap opens the article directly when there is one new article, otherwise the feed.
- The number of unread articles on the app icon, switched on per feed (off by default), and home screen shortcuts for saved articles and adding a feed.
- Sharing a web address from another app (Android and desktop Chromium) opens the add-feed dialog with it filled in.
- Feed icons are delivered through the server, so they also show offline and no third-party site is contacted when you browse.
- A database migration adds the notification and icon count settings and the registered devices; the server's push keys are created on first start.
- Prebuilt multi-architecture Docker images (`amd64` and `arm64`) published to the GitHub Container Registry, so FeedKeeper runs without cloning or building.
- Contribution guides for translations, a code of conduct, and a check that all languages contain the same text keys.

### Changed
- Built files are served with long-lived cache headers.
- `compose.yaml` pulls the published image. Building from source moved to `compose.build.yaml`.

### Fixed
- The article reader shows the source once, in its header.

### Security
- Push delivery checks every connection it makes, so a registered notification address cannot lead into the server's own network.

## [0.7.0] - 2026-10-01

### Added
- Saved articles are a lasting archive: saving keeps the full text and stores the images next to the database (`ARCHIVE_PATH`).
- Saved articles survive cleanups and unsubscribing, ignore the word filter, and their full text is searchable.
- Backups and restores include the archive folder.

### Changed
- Saving an article is called "Save for later" everywhere, including the MCP tool descriptions.
- The saved view lists articles in the order they were saved and shows read and unread ones.
- The README shows screenshots on iPhone and iPad.

## [0.6.1] - 2026-10-01

### Fixed
- Pull to refresh works again on phones, including when the pull starts on a newspaper card.

### Added
- A refresh button in the article list on tablets and desktops, with feedback about checked feeds and new articles.

## [0.6.0] - 2026-10-01

### Added
- A redesigned feeds page with search, filters by category or errors, and actions in a menu.
- Settings organized into sections with a sidebar on desktop, and a connection guide for MCP clients.
- Per-feed full-text switch, and memory for sites that answer with a cookie or subscription wall.
- MCP: `fetch_full_text`, `update_feed`, `rename_folder`, `delete_folder`, batch changes for up to 200 items, and `since`/`until` filters.
- A splash screen while the app starts.

### Changed
- Feed discovery checks every candidate before subscribing and finds feeds listed on a site's feed overview page.
- Phones always use the newspaper layout; the reader header is translucent.

### Fixed
- HTML entities in titles and feed names, missing site icons, and flickering images while scrolling.

## [0.5.0] - 2026-09-30

### Added
- A newspaper view next to the list view, and a redesigned header with an account menu.
- Display name and profile photo per account.
- Pull to refresh, an install option for the home screen, and new app icons.
- `npm run db:backup` and `npm run db:restore` for verified online backups.
- Read-only personal access tokens, and MCP tools `list_items`, `get_item`, `mark_unread` and `mark_all_read` with cursor paging.

### Changed
- Full-text fetching no longer identifies as Googlebot.

## [0.4.1] - 2026-09-29

### Security
- The IP of every feed and article connection is validated, including redirects, so DNS changes cannot bypass the private-network guard.
- Article HTML is sanitized with DOMPurify and the script policy is tighter.

### Changed
- Docker Compose requires an instance-specific `SESSION_SECRET`; more settings are configurable for Docker installs.
- `ALLOW_PRIVATE_FEEDS=true` allows feeds on private networks for trusted instances.

### Fixed
- Articles beyond the first 50 load, and literal search, muted keywords and feed ordering behave correctly.

## [0.4.0] - 2026-09-29

### Added
- Feed folders with custom ordering and unread counts, kept in OPML import and export.
- An in-app article reader with full-text fetching on demand and keyboard navigation.
- Mobile tab navigation and a home-screen manifest.
- MCP tools `list_folders`, `create_folder` and `move_feed_to_folder`.

### Changed
- Node.js 22.22.2+, 24.15+ or 26+ is required.

## [0.3.0] - 2026-09-28

### Added
- Feed auto-discovery from website addresses, with a picker when a site offers several feeds.
- Retention settings and automated daily housekeeping with SQLite `VACUUM`.
- Bookmarks, protected from cleanup, with a saved filter.
- Muted keywords per user.
- MCP tools `discover_feeds`, `bookmark_item`, `unbookmark_item`, the muted keyword tools and `cleanup_database`.

## [0.2.0] - 2026-09-27

### Added
- OPML 2.0 import and export.
- Feed health badges, error details and manual refresh.
- Docker and Docker Compose support with a health endpoint.
- MCP tools `export_opml`, `import_opml` and `refresh_feed`.

## [0.1.0] - 2026-09-17

First public release: an RSS and Atom reader with a remote MCP server, multi-user accounts, a trilingual interface (English, German, Japanese), SSRF-guarded feed fetching and a single-file SQLite database.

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
