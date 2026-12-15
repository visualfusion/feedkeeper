import { config } from "../config.js";
import { db } from "../db/index.js";
import {
  createFeed,
  findFeedByUrl,
  isUserSubscribed,
  subscribe,
  unsubscribe as unsubscribeRepo,
  findSubscriptionForUser,
  updateSubscriptionLabel,
  updateSubscriptionFolder,
  updateSubscriptionPollInterval,
  updateSubscriptionFullTextMode,
  updateSubscriptionKindOverride,
  updateSubscriptionNotify,
  updateSubscriptionBadge,
  findFolderById,
  findFeedById,
  countFeedSubscribers,
  replaceFeedUrl,
  moveSubscription,
  type FullTextMode,
  type SubscribedFeed,
} from "./repository.js";
import type { FeedKind } from "./feedParser.js";
import { pollFeed, probeFeed } from "./poller.js";
import { assertPublicFeedUrl } from "./blockedHosts.js";

import { discoverFeeds } from "./discovery.js";
import { unsupportedPlatformReason } from "./platformFeeds.js";

export class FeedError extends Error {}
export class NoFeedsFoundError extends FeedError {
  constructor() {
    super("no_feeds_found");
    this.name = "NoFeedsFoundError";
  }
}
export class MultipleFeedsFoundError extends FeedError {
  constructor(public feeds: Array<{ url: string; title: string | null; type: string }>) {
    super("multiple_feeds_found");
    this.name = "MultipleFeedsFoundError";
  }
}

/** Turn a feed or website URL into a feed URL, using auto-discovery for website addresses. */
async function resolveFeedUrl(inputUrl: string): Promise<{ url: string }> {
  const validated = await assertPublicFeedUrl(inputUrl.trim());
  const unsupported = unsupportedPlatformReason(validated);
  if (unsupported === "x") throw new FeedError("x_feeds_unsupported");
  if (unsupported === "reddit") throw new FeedError("reddit_feeds_unsupported");
  const targetUrl = validated.toString();
  // A known shared feed needs no second discovery download beside its queued poll.
  if (findFeedByUrl(targetUrl)) return { url: targetUrl };

  try {
    const discovered = await discoverFeeds(targetUrl);
    if (discovered.length === 1) return { url: discovered[0].url };
    if (discovered.length > 1) {
      const exact = discovered.find((d) => d.url === targetUrl);
      if (exact) return { url: exact.url };
      throw new MultipleFeedsFoundError(discovered);
    }
  } catch (err) {
    if (err instanceof FeedError) throw err;
    // Otherwise fall back to trying the given URL directly
  }
  return { url: targetUrl };
}

function subscribePollWaitMs(): number {
  const raw = Number(process.env.POLL_SUBSCRIBE_WAIT_MS);
  return Number.isSafeInteger(raw) && raw >= 50 && raw <= 60_000 ? raw : 8_000;
}

export async function subscribeToFeed(
  userId: number,
  inputUrl: string,
  label: string | null = null,
  folderId: number | null = null,
): Promise<SubscribedFeed> {
  if (folderId !== null && !findFolderById(userId, folderId)) {
    throw new FeedError("folder_not_found");
  }
  const { url: targetUrl } = await resolveFeedUrl(inputUrl);

  let feed = findFeedByUrl(targetUrl);
  if (!feed) {
    feed = createFeed(targetUrl, Math.max(config.minPollIntervalMinutes, 15));
  }

  if (isUserSubscribed(userId, feed.id)) {
    throw new FeedError("already_subscribed");
  }

  subscribe(userId, feed.id, label, folderId);

  // Fetch immediately up to a short response budget so slow publishers complete in background
  // instead of tripping client request timeouts.
  const pollResult = await new Promise<Awaited<ReturnType<typeof pollFeed>> | null>((resolve, reject) => {
    const timer = setTimeout(() => resolve(null), subscribePollWaitMs());
    timer.unref?.();
    pollFeed(feed!).then(
      result => { clearTimeout(timer); resolve(result); },
      error => { clearTimeout(timer); reject(error); },
    );
  });

  // A feed that has never been read successfully and fails right away is not a feed
  // (e.g. a homepage that announces itself as RSS); don't keep the subscription.
  if (pollResult && pollResult.error && !pollResult.deferred && !findFeedById(feed.id)?.last_success_at) {
    unsubscribeRepo(userId, feed.id);
    if (pollResult.error === "feed_invalid_or_unavailable") {
      throw new NoFeedsFoundError();
    }
    throw new FeedError(pollResult.error);
  }

  const subscription = findSubscriptionForUser(userId, feed!.id);
  if (!subscription) throw new FeedError("subscription_lookup_failed");
  return subscription;
}

export function unsubscribeFromFeed(userId: number, feedId: number): void {
  if (!isUserSubscribed(userId, feedId)) {
    throw new FeedError("not_subscribed");
  }
  const feed = findFeedById(feedId);
  if (feed?.is_system_inbox) {
    throw new FeedError("cannot_unsubscribe_inbox");
  }
  unsubscribeRepo(userId, feedId);
}

export function updateFeedSettings(
  userId: number,
  feedId: number,
  settings: {
    label?: string | null;
    folderId?: number | null;
    pollIntervalMinutes?: number;
    fullTextMode?: FullTextMode;
    kindOverride?: FeedKind | null;
    notify?: boolean;
    badge?: boolean;
  },
): SubscribedFeed {
  if (!isUserSubscribed(userId, feedId)) {
    throw new FeedError("not_subscribed");
  }
  if (findFeedById(feedId)?.is_system_inbox) {
    throw new FeedError("cannot_modify_inbox");
  }

  if (settings.folderId != null && !findFolderById(userId, settings.folderId)) {
    throw new FeedError("folder_not_found");
  }

  if (settings.label !== undefined) {
    updateSubscriptionLabel(userId, feedId, settings.label);
  }

  if (settings.folderId !== undefined) {
    updateSubscriptionFolder(userId, feedId, settings.folderId);
  }

  if (settings.fullTextMode !== undefined) {
    updateSubscriptionFullTextMode(userId, feedId, settings.fullTextMode);
  }

  if (settings.kindOverride !== undefined) {
    updateSubscriptionKindOverride(userId, feedId, settings.kindOverride);
  }

  if (settings.notify !== undefined) {
    updateSubscriptionNotify(userId, feedId, settings.notify);
  }

  if (settings.badge !== undefined) {
    updateSubscriptionBadge(userId, feedId, settings.badge);
  }

  if (settings.pollIntervalMinutes !== undefined) {
    // Stored per subscription; the feed polls at the shortest interval among its subscribers, never below the server minimum.
    const minutes = Math.max(settings.pollIntervalMinutes, config.minPollIntervalMinutes);
    updateSubscriptionPollInterval(userId, feedId, minutes);
  }

  const subscription = findSubscriptionForUser(userId, feedId);
  if (!subscription) throw new FeedError("subscription_lookup_failed");
  return subscription;
}

/**
 * Switch a subscription to a new feed URL, e.g. after a site moved its feed. The new URL is
 * fetched and parsed first, so a broken address never replaces a working one. When the user
 * is the only subscriber, the feed is updated in place and keeps its items, read state and
 * bookmarks; otherwise the subscription moves to a separate feed for the new URL.
 */
export async function changeFeedUrl(
  userId: number,
  feedId: number,
  inputUrl: string,
): Promise<{ subscription: SubscribedFeed; previousItemsKept: boolean }> {
  const current = findFeedById(feedId);
  if (!current || !isUserSubscribed(userId, feedId)) throw new FeedError("not_subscribed");
  if (current.is_system_inbox) throw new FeedError("cannot_modify_inbox");

  const { url } = await resolveFeedUrl(inputUrl);
  let target = feedId;
  const lookup = () => {
    const subscription = findSubscriptionForUser(userId, target);
    if (!subscription) throw new FeedError("subscription_lookup_failed");
    return subscription;
  };
  if (url === current.url) return { subscription: lookup(), previousItemsKept: true };

  const existing = findFeedByUrl(url);
  if (existing && isUserSubscribed(userId, existing.id)) throw new FeedError("already_subscribed");

  try {
    await probeFeed(url);
  } catch (error) {
    throw new FeedError(`feed_unreachable: ${error instanceof Error ? error.message : String(error)}`);
  }

  // The probe takes a while: another account may have added this feed, or this person left the old one, in the meantime.
  const previousItemsKept = db.transaction((): boolean => {
    if (!isUserSubscribed(userId, feedId)) throw new FeedError("not_subscribed");
    const added = findFeedByUrl(url);
    if (added && isUserSubscribed(userId, added.id)) throw new FeedError("already_subscribed");
    if (!added && countFeedSubscribers(feedId) === 1) {
      replaceFeedUrl(feedId, url);
      return true;
    }
    const next = added ?? createFeed(url, current.poll_interval_minutes);
    moveSubscription(userId, feedId, next.id);
    target = next.id;
    return false;
  })();

  const feed = findFeedById(target);
  if (feed) await pollFeed(feed);
  return { subscription: lookup(), previousItemsKept };
}
