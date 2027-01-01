import type { Server } from "node:http";
import { FeedHttpError, fetchFeed } from "./fetcher.js";
import { discoverFeeds, extractFeedsFromHtml } from "./discovery.js";
import { assertPublicFeedUrl, isHostBlocked } from "./blockedHosts.js";
import { fediverseFeedCandidate, htmlPlatformFeedCandidates, unsupportedPlatformReason, youtubeChannelFeedFromHtml } from "./platformFeeds.js";
import { discoverIconUrls, iconCheckDue } from "./icon.js";
import { getFeedIconHash, refreshFeedIcon } from "./feedIcon.js";
import { enqueueNewItemNotifications, startPushOutbox, stopPushOutbox } from "../pushOutbox.js";
import { hasUserCapability } from "../auth/capabilities.js";
import {
  findFeedById,
  findFeedByUrl,
  listSubscriberIds,
  replaceFeedUrl,
  setFeedSuggestedUrl,
  updateFeedAfterPoll,
  updateFeedIcon,
  upsertItemsBatched,
  type Feed,
} from "./repository.js";
import { db } from "../db/index.js";
import { configurePollHostCooldowns, PollQueue, UnsupportedFeedPlatformError, type PollResult } from "./pollQueue.js";
import { feedRequests, PollDeferredError, sourceHost } from "./requestGate.js";
import { readPollSettings } from "./pollSettings.js";
import { detectFeedKind, formatFeedAuthor, itemGuid, itemLink, normalizeSameHostHttps, resolveFeedIconUrls, type ParsedFeed } from "./feedParser.js";
import { parseFeedBodyAdaptive } from "./extractorPool.js";
import { fetchBlueskyFeed, isBlueskyFeedUrl, parseBlueskyTarget } from "./bluesky.js";
import { fetchMastodonFeed, isMastodonFeedUrl, parseMastodonTarget } from "./mastodon.js";
import { renewDueWebSubSubscriptions, syncWebSubSubscription } from "./websub.js";
import { decodeEntities } from "./text.js";

export { itemGuid, itemLink };

configurePollHostCooldowns();

function isYouTubeChannelUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host === "youtube.com" || host.endsWith(".youtube.com");
  } catch {
    return false;
  }
}

function extractHtmlMeta(html: string, nameOrProp: string): string | undefined {
  const metaTags = html.match(/<meta\b[^>]{1,600}>/gi) ?? [];
  const target = nameOrProp.toLowerCase();
  for (const tag of metaTags) {
    const propMatch = /\b(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag);
    if (!propMatch || propMatch[1]?.toLowerCase() !== target) continue;
    const contentMatch = /\bcontent\s*=\s*["']([^"']*)["']/i.exec(tag);
    if (contentMatch?.[1]) return decodeEntities(contentMatch[1]) ?? undefined;
  }
  return undefined;
}

async function refreshYouTubeShowMetadata(feedId: number, siteUrl: string, signal: AbortSignal): Promise<void> {
  const fetched = await fetchFeed(siteUrl, { signal, priority: "background" });
  if (fetched.notModified || !fetched.body) return;
  const artworkUrl = extractHtmlMeta(fetched.body, "og:image");
  const description = extractHtmlMeta(fetched.body, "og:description") ?? extractHtmlMeta(fetched.body, "description");
  if (!artworkUrl && !description) return;
  db.prepare(
    "UPDATE feeds SET artwork_url = COALESCE(?, artwork_url), description = COALESCE(?, description) WHERE id = ?",
  ).run(artworkUrl ?? null, description ?? null, feedId);
}

/**
 * Checks the feed's icon when it is due. The check starts right away but is not awaited, has its own deadline, and cannot retry or
 * fail a committed feed; downloads join the shared request limit as background work.
 */
const PROXY_ICON_HOSTS = new Set(["feeds.feedburner.com", "feedproxy.google.com", "news.google.com"]);

function resolveIconSiteUrl(siteUrl: string | null | undefined, parsed: ParsedFeed | null): string | null | undefined {
  const isProxy = (raw: string | null | undefined) => {
    if (!raw) return true;
    try { return PROXY_ICON_HOSTS.has(new URL(raw).hostname.toLowerCase()); }
    catch { return true; }
  };
  if (siteUrl && !isProxy(siteUrl)) return siteUrl;
  for (const item of parsed?.items ?? []) {
    if (!item.link || isProxy(item.link)) continue;
    try {
      const parsedLink = new URL(item.link);
      if (parsedLink.protocol === "https:" || parsedLink.protocol === "http:") return parsedLink.origin;
    } catch {
      // Try next item link.
    }
  }
  return siteUrl;
}

function scheduleIconMaintenance(feed: Feed, parsed: ParsedFeed | null): void {
  const siteUrl = parsed?.link || feed.site_url;
  const iconSiteUrl = resolveIconSiteUrl(siteUrl, parsed);
  const isSocialAvatarFeed = isBlueskyFeedUrl(feed.url) || isMastodonFeedUrl(feed.url);
  const hasStoredIcon = Boolean(getFeedIconHash(feed.id));
  const avatarUpgrade = Boolean(isSocialAvatarFeed && parsed?.icons[0] && (!hasStoredIcon || feed.icon_url !== parsed.icons[0]));
  const needsYouTubeShowMeta = isYouTubeChannelUrl(siteUrl) && (!feed.artwork_url || !feed.description);
  const iconDue = iconCheckDue(feed.icon_checked_at) || avatarUpgrade;
  if (!iconDue && !needsYouTubeShowMeta) return;
  if (iconDue) updateFeedIcon(feed.id, feed.icon_url);
  const signal = AbortSignal.timeout(readPollSettings().attemptTimeoutMs);
  const task = (async () => {
    try {
      if (needsYouTubeShowMeta && siteUrl) {
        await refreshYouTubeShowMetadata(feed.id, siteUrl, signal).catch(() => {});
      }
      if (iconDue) {
        const feedUrls = parsed ? resolveFeedIconUrls(parsed, iconSiteUrl || feed.url) : { icons: [], logos: [] };
        const htmlUrls = isSocialAvatarFeed && feedUrls.icons.length > 0 ? [] : (iconSiteUrl ? await discoverIconUrls(iconSiteUrl, signal) : []);
        signal.throwIfAborted();
        const orderedIcons = isSocialAvatarFeed ? [...feedUrls.icons, ...htmlUrls] : [...htmlUrls, ...feedUrls.icons];
        await refreshFeedIcon(feed.id, iconSiteUrl, orderedIcons, signal, feedUrls.logos);
      }
    } catch { /* Keep the successful poll; icon failures are best effort. */ }
  })();
  iconChecks.add(task);
  void task.finally(() => iconChecks.delete(task));
}

const iconChecks = new Set<Promise<void>>();

/** Resolves once the icon checks started so far are done; used by shutdown and by tests that look at the stored icon. */
export async function settleIconChecks(): Promise<void> {
  while (iconChecks.size) await Promise.allSettled([...iconChecks]);
}

const GONE_SUGGESTION_TTL_MS = 24 * 60 * 60 * 1000;

function isUrlBlocked(url: string): boolean {
  try { return isHostBlocked(new URL(url).hostname); }
  catch { return true; }
}

async function trySuggestReplacementForGoneFeed(feed: Feed, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return;
  const checkedAt = feed.suggested_url_checked_at ? Date.parse(feed.suggested_url_checked_at) : Number.NaN;
  if (Number.isFinite(checkedAt) && Date.now() - checkedAt < GONE_SUGGESTION_TTL_MS) return;
  try {
    const originUrl = new URL(feed.url).origin;
    const candidateSite = feed.site_url || originUrl;
    const discovered = await discoverFeeds(candidateSite, { signal, priority: "background" });
    if (signal?.aborted) return;
    const match = discovered.find((entry) => entry.url !== feed.url && !isUrlBlocked(entry.url));
    setFeedSuggestedUrl(feed.id, match ? match.url : null);
  } catch {
    if (!signal?.aborted) setFeedSuggestedUrl(feed.id, null);
  }
}

const MAX_HTML_HEAL_CANDIDATES = 3;

/** Inoreader returns HTTP 200 with a 17-byte "Stream not found!" text body for deleted/private streams. */
export function isInoreaderStreamNotFound(rawUrl: string, body: string): boolean {
  if (!body || body.length > 64) return false;
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "inoreader.com" || !parsed.pathname.startsWith("/stream/")) return false;
    return /^stream not found!?$/i.test(body.trim());
  } catch {
    return false;
  }
}

export function isTransientDiscoveryError(error: unknown): boolean {
  if (error instanceof FeedHttpError) return [408, 425, 429, 500, 502, 503, 504].includes(error.status);
  if (error instanceof PollDeferredError || error instanceof TypeError) return true;
  if (error instanceof Error && (error.name === "RequestQueueFullError" || error.name === "TimeoutError" || error.name === "AbortError")) return true;
  return false;
}

/** Saves a verified replacement URL discovered from HTML, or records it as suggested if another feed already owns it. */
export function applyDeferredReplacement(feedId: number, replacementUrl: string): "replaced" | "suggested" {
  const collision = findFeedByUrl(replacementUrl);
  if (collision && collision.id !== feedId) {
    setFeedSuggestedUrl(feedId, replacementUrl);
    return "suggested";
  }
  if (!collision) {
    replaceFeedUrl(feedId, replacementUrl);
  }
  return "replaced";
}

type HtmlDiscoveryResult =
  | { kind: "healed"; url: string; fetched: Awaited<ReturnType<typeof fetchFeed>>; parsed: ParsedFeed }
  | { kind: "deferred"; url: string; error: unknown };

async function tryDiscoverReplacementFromHtml(
  feed: Feed,
  html: string,
  baseUrl: string,
  signal: AbortSignal,
  priority: "interactive" | "background",
): Promise<HtmlDiscoveryResult | null> {
  if (signal.aborted) return null;
  let parsedBase: URL;
  try {
    parsedBase = new URL(baseUrl);
  } catch {
    return null;
  }
  const youtubeCandidate = youtubeChannelFeedFromHtml(html, parsedBase);
  const htmlPlatformCandidates = htmlPlatformFeedCandidates(html.slice(0, 512 * 1024), parsedBase);
  const rawCandidates = [
    youtubeCandidate,
    ...htmlPlatformCandidates,
    ...extractFeedsFromHtml(html, baseUrl).map((entry) => entry.url),
    fediverseFeedCandidate(parsedBase),
  ].filter((candidate): candidate is string => Boolean(candidate));

  const seen = new Set<string>([feed.url]);
  const candidates: string[] = [];
  for (const candidate of rawCandidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    if (isUrlBlocked(candidate)) continue;
    try {
      if (unsupportedPlatformReason(new URL(candidate))) continue;
    } catch {
      continue;
    }
    candidates.push(candidate);
    if (candidates.length >= MAX_HTML_HEAL_CANDIDATES) break;
  }

  let deferredYoutube: { kind: "deferred"; url: string; error: unknown } | null = null;
  for (const candidate of candidates) {
    if (signal.aborted) return null;
    try {
      const validated = (await assertPublicFeedUrl(candidate)).toString();
      const candFetched = await fetchFeed(validated, { signal, priority });
      if (candFetched.notModified || !candFetched.body) continue;
      const candParsed = await parseFeedBodyAdaptive(candFetched.body, signal);
      if (candParsed.title || candParsed.description || candParsed.items.length > 0) {
        return { kind: "healed", url: candFetched.finalUrl || validated, fetched: candFetched, parsed: candParsed };
      }
    } catch (error) {
      if (candidate === youtubeCandidate && !signal.aborted && isTransientDiscoveryError(error)) {
        deferredYoutube = { kind: "deferred", url: candidate, error };
      }
      // Try next candidate.
    }
  }
  return deferredYoutube;
}

/** Orders feed items oldest-first for batch insertion so newest articles receive the highest id and latest created_at. */
export function orderItemsForInsertion<T extends { publishedAt?: string | null }>(items: readonly T[]): T[] {
  return items
    .map((item, index) => ({
      item,
      index,
      time: item.publishedAt ? Date.parse(item.publishedAt) : Number.NaN,
    }))
    .sort((a, b) => {
      const aValid = Number.isFinite(a.time);
      const bValid = Number.isFinite(b.time);
      if (aValid && bValid && a.time !== b.time) return a.time - b.time;
      return b.index - a.index;
    })
    .map((entry) => entry.item);
}

/** One attempt; the queue owns retries, admission, single-flight and the total deadline. */
async function pollAttempt(feed: Feed, signal: AbortSignal, interactive: boolean): Promise<PollResult> {
  try {
    const unsupported = unsupportedPlatformReason(new URL(feed.url));
    if (unsupported) throw new UnsupportedFeedPlatformError(unsupported);
  } catch (error) {
    if (error instanceof UnsupportedFeedPlatformError) throw error;
  }
  // Backfill show artwork and description once for feeds created before 0.47.0 even if the server returns 304 for cached validators.
  const needsShowBackfill = !feed.artwork_url && !feed.description;
  const priority = interactive ? "interactive" : "background";
  const bskyTarget = parseBlueskyTarget(feed.url);
  const mastodonTarget = bskyTarget ? null : parseMastodonTarget(feed.url);
  let fetched: Awaited<ReturnType<typeof fetchFeed>> | null = null;
  let parsed: ParsedFeed | null = null;
  let discoveredReplacementUrl: string | undefined;

  if (bskyTarget) {
    try {
      parsed = await fetchBlueskyFeed(feed.url, { signal, priority });
    } catch (error) {
      // For /profile/<actor>/rss, fall back to the XML RSS feed on transient API errors; custom feeds/lists require the API.
      if (bskyTarget.kind !== "profile" || !bskyTarget.isRssAlias || (error instanceof FeedHttpError && error.status < 500)) {
        throw error;
      }
    }
  } else if (mastodonTarget) {
    try {
      parsed = await fetchMastodonFeed(feed.url, { signal, priority });
    } catch {
      // Fall back to standard RSS/Atom polling if a Fediverse host has temporary API issues.
    }
  }

  if (!parsed) {
    try {
      fetched = await fetchFeed(feed.url, {
        etag: needsShowBackfill ? undefined : feed.etag ?? undefined,
        lastModified: needsShowBackfill ? undefined : feed.last_modified ?? undefined,
        signal,
        priority,
      });
    } catch (error) {
      if (error instanceof FeedHttpError && (error.status === 410 || (error.status === 404 && (!feed.last_success_at || (feed.consecutive_errors ?? 0) >= 3)))) {
        await trySuggestReplacementForGoneFeed(feed, signal);
      }
      throw error;
    }
    if (fetched.notModified) {
      parsed = null;
    } else {
      try {
        parsed = await parseFeedBodyAdaptive(fetched.body, signal);
      } catch (parseError) {
        if (fetched.body && isInoreaderStreamNotFound(fetched.finalUrl || feed.url, fetched.body)) {
          throw new FeedHttpError(404, undefined, sourceHost(fetched.finalUrl || feed.url));
        }
        if (!feed.last_success_at && fetched.body) {
          const healed = await tryDiscoverReplacementFromHtml(feed, fetched.body, fetched.finalUrl || feed.url, signal, priority);
          if (healed?.kind === "healed") {
            const collision = findFeedByUrl(healed.url);
            if (collision && collision.id !== feed.id) {
              setFeedSuggestedUrl(feed.id, healed.url);
              throw parseError;
            }
            discoveredReplacementUrl = healed.url;
            fetched = healed.fetched;
            parsed = healed.parsed;
          } else if (healed?.kind === "deferred") {
            applyDeferredReplacement(feed.id, healed.url);
            throw healed.error;
          } else {
            throw parseError;
          }
        } else {
          throw parseError;
        }
      }
    }
  }
  signal.throwIfAborted();
  const current = findFeedById(feed.id);
  if (!current || current.url !== feed.url) throw new PollDeferredError(Date.now(), current ? sourceHost(current.url) : sourceHost(feed.url));
  // Recheck hosted capabilities after network I/O, before committing or sending notifications.
  if (!feedHasActiveSubscriber(feed.id)) return { newItems: 0, error: "feed_poll_not_allowed" };
  const maxItems = readPollSettings().maxItemsPerPoll;
  const normalizedParsed = parsed ? normalizeSameHostHttps(parsed, feed.url, current.site_url) : null;
  const items = normalizedParsed?.items.slice(0, maxItems).map(item => ({
    guid: item.guid,
    title: item.title,
    link: item.link,
    contentSnippet: item.contentSnippet,
    contentHtml: item.contentHtml,
    publishedAt: item.publishedAt,
    imageUrl: item.imageUrl,
    author: formatFeedAuthor(item.authors, current.title, current.site_url ?? current.url),
    enclosureUrl: item.enclosureUrl,
    enclosureType: item.enclosureType,
    enclosureDurationSeconds: item.enclosureDurationSeconds,
    chaptersUrl: item.chaptersUrl,
    commentsUrl: item.commentsUrl,
  }));
  const replacementUrl = discoveredReplacementUrl ?? (fetched?.permanentRedirectUrl && !isUrlBlocked(fetched.permanentRedirectUrl)
    ? fetched.permanentRedirectUrl
    : undefined);
  const count = items ? await upsertItemsBatched(feed.id, orderItemsForInsertion(items), { signal }) : 0;
  signal.throwIfAborted();
  if (!feedHasActiveSubscriber(feed.id)) return { newItems: 0, error: "feed_poll_not_allowed" };
  // No await in this transaction. Feed health/validators and job completion become visible together.
  const newItems = db.transaction(() => {
    let effectiveFeed = current;
    if (replacementUrl) {
      const collision = findFeedByUrl(replacementUrl);
      if (!collision) {
        replaceFeedUrl(feed.id, replacementUrl);
        effectiveFeed = { ...current, url: replacementUrl };
      } else if (collision.id !== feed.id) {
        setFeedSuggestedUrl(feed.id, replacementUrl);
      }
    }
    const detectedKind = parsed ? detectFeedKind(effectiveFeed.url, parsed.items) : undefined;
    updateFeedAfterPoll(feed.id, {
      ...(normalizedParsed ? {
        title: normalizedParsed.title,
        siteUrl: normalizedParsed.link,
        description: normalizedParsed.description,
        artworkUrl: normalizedParsed.artworkUrl,
        detectedKind,
        etag: fetched?.etag ?? undefined,
        lastModified: fetched?.lastModified ?? undefined,
      } : {}),
      error: null,
    });
    if ((isBlueskyFeedUrl(effectiveFeed.url) || isMastodonFeedUrl(effectiveFeed.url)) && effectiveFeed.artwork_url) {
      db.prepare("UPDATE feeds SET artwork_url = NULL WHERE id = ?").run(feed.id);
    }
    if (count > 0 && feed.last_success_at) enqueueNewItemNotifications(feed.id, count);
    db.prepare("DELETE FROM feed_poll_jobs WHERE feed_id = ?").run(feed.id);
    return { count, effectiveFeed };
  })();
  // Push is committed above and dispatched independently of the feed deadline.
  startPushOutbox();
  const hasStoredIcon = Boolean(getFeedIconHash(feed.id));
  if ((bskyTarget || (mastodonTarget && parsed)) && parsed?.icons[0] && (!hasStoredIcon || newItems.effectiveFeed.icon_url !== parsed.icons[0])) {
    try {
      updateFeedIcon(feed.id, newItems.effectiveFeed.icon_url);
      await refreshFeedIcon(feed.id, parsed.link || newItems.effectiveFeed.site_url, parsed.icons, AbortSignal.timeout(6000), parsed.logos);
    } catch { /* Fall back to background icon maintenance if the avatar host is slow. */ }
  }
  // Icon upkeep is best effort. It runs after this result is returned: the poll slot is free again, and a new subscription that is
  // waiting for the first fetch is answered as soon as the feed is stored, not after the publisher's home page and icons.
  scheduleIconMaintenance(newItems.effectiveFeed, parsed);
  const hubUrl = fetched?.hubUrl ?? parsed?.hubUrl;
  if (hubUrl) {
    const topicUrl = fetched?.selfUrl ?? parsed?.selfUrl ?? newItems.effectiveFeed.url;
    trackWebSub(syncWebSubSubscription(newItems.effectiveFeed, hubUrl, topicUrl));
  }
  return { newItems: newItems.count, error: null };
}

const inFlightWebSub = new Set<Promise<void>>();
function trackWebSub(work: Promise<void>): void {
  const tracked = work.catch(() => {}).finally(() => { inFlightWebSub.delete(tracked); });
  inFlightWebSub.add(tracked);
}

let queue: PollQueue | undefined;
function pollingQueue(): PollQueue {
  queue ??= new PollQueue(pollAttempt, feedHasActiveSubscriber);
  queue.start();
  startPushOutbox();
  return queue;
}

/** Concurrent triggers share the same attempt result. Deferred work survives the HTTP caller. */
export function pollFeed(feed: Feed): Promise<PollResult> { return pollingQueue().submit(feed); }

/** Bounded consumers for explicit refresh-all. Each feed still uses the shared durable queue. */
export async function pollFeeds(feeds: Feed[]): Promise<{ newItems: number; errors: number; deferred: number }> {
  let cursor = 0;
  let newItems = 0;
  let errors = 0;
  let deferred = 0;
  await Promise.all(Array.from({ length: Math.min(pollingQueue().settings.concurrency, feeds.length) }, async () => {
    while (cursor < feeds.length) {
      const result = await pollFeed(feeds[cursor++]);
      newItems += result.newItems;
      if (result.error) errors++;
      if (result.deferred) deferred++;
    }
  }));
  return { newItems, errors, deferred };
}

/** Bulk imports need no suspended JavaScript task per subscription. */
export function requestFeedPoll(feed: Feed): void {
  const queue = pollingQueue();
  queue.enqueue(feed);
  queue.kick();
}

export function pollingMetrics() { return pollingQueue().metrics(); }

/** Fetch and parse a feed without storing anything, to validate a URL before switching to it. */
export async function probeFeed(url: string): Promise<{ title: string | null; itemCount: number }> {
  if (isBlueskyFeedUrl(url)) {
    const parsed = await fetchBlueskyFeed(url, { priority: "interactive" });
    return { title: parsed.title ?? null, itemCount: parsed.items.length };
  }
  if (isMastodonFeedUrl(url)) {
    const parsed = await fetchMastodonFeed(url, { priority: "interactive" });
    if (parsed) return { title: parsed.title ?? null, itemCount: parsed.items.length };
  }
  const fetched = await fetchFeed(url, { priority: "interactive" });
  const parsed = await parseFeedBodyAdaptive(fetched.body);
  return { title: parsed.title ?? null, itemCount: parsed.items.length };
}

/**
 * Whether anyone who subscribes to the feed may have it updated. An account whose plan does not include syncing (a hosted
 * service after the trial) gets no updates, and a feed that only such accounts subscribe to is not fetched at all.
 */
export function feedHasActiveSubscriber(feedId: number): boolean {
  return listSubscriberIds(feedId).some((userId) => hasUserCapability(userId, "sync"));
}

/** Schedules due work, returning after bounded-page admission rather than a network round. */
export function pollDueFeeds(): Promise<void> { return pollingQueue().seedDue(); }

let scheduler: NodeJS.Timeout | undefined;
export function startPollingScheduler(): void {
  if (scheduler) return;
  const tick = () => {
    void pollDueFeeds().catch(() => console.error(JSON.stringify({ event: "feed_poll_seed_error" })));
    trackWebSub(renewDueWebSubSubscriptions());
  };
  tick();
  scheduler = setInterval(tick, 60_000);
  scheduler.unref();
}

export async function stopPollingScheduler(options: { permanent?: boolean } = {}): Promise<void> {
  if (scheduler) clearInterval(scheduler);
  scheduler = undefined;
  const { stopCleanupScheduler } = await import("./cleanup.js");
  const { stopNativeRequestCleanup } = await import("../native/requests.js");
  const { stopLeadBackfill } = await import("./lead.js");
  const { stopEncodedTextRepair } = await import("./repository.js");
  const { archiveIdle, stopImageCache } = await import("./archive.js");
  const { stopFullTextScheduler } = await import("./fullTextQueue.js");
  const { stopExtractorPool } = await import("./extractorPool.js");
  stopCleanupScheduler();
  stopNativeRequestCleanup();
  stopLeadBackfill();
  stopEncodedTextRepair();
  // Drain queues, active poll/full-text/push work, icon checks, archiving, and WebSub before tearing down the worker pool.
  feedRequests.stop();
  await Promise.all([
    queue?.stop(),
    stopFullTextScheduler(),
    stopPushOutbox(),
    settleIconChecks(),
    archiveIdle(),
    Promise.allSettled([...inFlightWebSub]),
  ]);
  await stopImageCache();
  await stopExtractorPool({ permanent: options.permanent });
}

/** Graceful shutdown for server integrations; process-manager grace should be >= 45 seconds. */
export function installPollingShutdown(server: Server): void {
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    console.log(JSON.stringify({ event: "feed_poll_shutdown" }));
    const deadline = setTimeout(() => process.exit(1), 40_000);
    deadline.unref();
    const drained = new Promise<void>(resolve => server.close(() => resolve()));
    void drained.then(() => stopPollingScheduler({ permanent: true })).then(() => {
      server.closeAllConnections();
      try { if (db.open) db.close(); } catch { /* Best-effort DB close on exit. */ }
      process.exit(0);
    }, () => process.exit(1));
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}
