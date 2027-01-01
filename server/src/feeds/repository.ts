import { setImmediate as yieldTurn } from "node:timers/promises";
import { config } from "../config.js";
import { db } from "../db/index.js";
import { articleText } from "./articleContent.js";
import { LEAD_VERSION } from "./contentNoise.js";
import { prepareLeadsInWorker, type PreparedLead } from "./extractorPool.js";
import { isAvatarImageUrl } from "./feedParser.js";
import { largerHeroImage, preferLargerImage } from "./heroImage.js";
import { refreshGalleryClassification, refreshLead } from "./lead.js";
import { decodeEntities, plainTitle } from "./text.js";
import { unwrapRedirectLink } from "./redirectLinks.js";
import { appendSearchOperatorConditions, parseSearchQuery } from "./searchQuery.js";
import { isFeedOnlyItem } from "./articleContent.js";
import type { FeedKind } from "./feedParser.js";

export interface Feed {
  id: number;
  url: string;
  title: string | null;
  site_url: string | null;
  description: string | null;
  artwork_url: string | null;
  detected_kind: FeedKind;
  poll_interval_minutes: number;
  last_polled_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
  consecutive_errors: number;
  etag: string | null;
  last_modified: string | null;
  full_text_blocks: number;
  full_text_blocked_at: string | null;
  icon_url: string | null;
  icon_checked_at: string | null;
  suggested_url: string | null;
  suggested_url_checked_at: string | null;
  is_system_inbox: number;
  created_at: string;
}

export type FullTextMode = "auto" | "never";

export interface Item {
  id: number;
  feed_id: number;
  guid: string;
  title: string | null;
  link: string | null;
  content_snippet: string | null;
  content_html: string | null;
  full_content_html: string | null;
  content_revision: number;
  content_lead: string | null;
  lead_version: number | null;
  is_empty_gallery: number;
  extraction_status: string;
  extraction_attempted_at: string | null;
  extraction_retry_at: string | null;
  image_url: string | null;
  author: string | null;
  enclosure_url: string | null;
  enclosure_type: string | null;
  enclosure_duration_seconds: number | null;
  chapters_url: string | null;
  comments_url: string | null;
  published_at: string | null;
  created_at: string;
}

export interface Folder {
  id: number;
  user_id: number;
  name: string;
  icon_symbol: string | null;
  created_at: string;
}

export interface SubscribedFeed extends Feed {
  subscription_id: number;
  label: string | null;
  folder_id: number | null;
  folder_name: string | null;
  unread_count: number;
  position: number;
  full_text_mode: FullTextMode;
  notify: number;
  badge: number;
  kind_override: FeedKind | null;
  icon_hash?: string | null;
}

export interface ItemNote {
  user_id: number;
  item_id: number;
  content: string;
  revision: number;
  created_at: string;
  updated_at: string;
}

export interface NoteConflictState {
  itemId: number;
  content: string | null;
  revision: number;
  createdAt: string | null;
  updatedAt: string | null;
  deleted: boolean;
}

export type { ServerEdition as CuratedEdition } from "../native/editions.js";

export interface MutedKeyword {
  id: number;
  user_id: number;
  keyword: string;
  created_at: string;
}

export function findFeedByUrl(url: string): Feed | undefined {
  return db.prepare<[string], Feed>("SELECT * FROM feeds WHERE url = ?").get(url);
}

export function findFeedById(id: number): Feed | undefined {
  return db.prepare<[number], Feed>("SELECT * FROM feeds WHERE id = ?").get(id);
}

export function createFeed(url: string, pollIntervalMinutes: number): Feed {
  const result = db
    .prepare("INSERT INTO feeds (url, poll_interval_minutes) VALUES (?, ?)")
    .run(url, pollIntervalMinutes);
  return findFeedById(Number(result.lastInsertRowid))!;
}

export function seedFeedMetadata(
  feedId: number,
  data: { title?: string | null; siteUrl?: string | null },
): void {
  if (!data.title && !data.siteUrl) return;
  db.prepare(
    `UPDATE feeds SET
       title = COALESCE(NULLIF(TRIM(title), ''), ?),
       site_url = COALESCE(NULLIF(TRIM(site_url), ''), ?)
     WHERE id = ?`,
  ).run(data.title?.trim() || null, data.siteUrl?.trim() || null, feedId);
}

export function subscribe(
  userId: number,
  feedId: number,
  label?: string | null,
  folderId?: number | null,
): number {
  const maxPosRow = db
    .prepare<[number], { max_pos: number | null }>(
      "SELECT MAX(position) AS max_pos FROM subscriptions WHERE user_id = ?",
    )
    .get(userId);
  const nextPosition = (maxPosRow?.max_pos ?? -1) + 1;

  const result = db
    .prepare(
      `INSERT INTO subscriptions (user_id, feed_id, label, folder_id, position) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (user_id, feed_id) DO UPDATE SET
         label = COALESCE(excluded.label, subscriptions.label),
         folder_id = COALESCE(excluded.folder_id, subscriptions.folder_id)`,
    )
    .run(userId, feedId, label?.trim() || null, folderId ?? null, nextPosition);
  refreshFeedPollInterval(feedId);
  return Number(result.lastInsertRowid);
}

export function unsubscribe(userId: number, feedId: number): void {
  db.transaction(() => {
    db.prepare("DELETE FROM subscriptions WHERE user_id = ? AND feed_id = ?").run(userId, feedId);
    refreshFeedPollInterval(feedId);
    removeFeedIfUnused(feedId);
  })();
}

/** SQL window during which archived curated editions keep their articles and source feeds protected. */
export const EDITION_ARCHIVE_WINDOW_SQL = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-8 days')";

/** Excludes a dismissed current edition from edition_history protection and access. */
export const EDITION_HISTORY_NOT_DISMISSED_SQL =
  "NOT EXISTS (SELECT 1 FROM editions ed WHERE ed.user_id = eh.user_id AND ed.edition_id = eh.edition_id AND ed.status = 'dismissed')";

/** Item IDs protected by an active curated edition or a recent archived edition (any user). */
export const PROTECTED_CURATED_ITEM_IDS_SQL = `SELECT CAST(selected.value AS INTEGER) FROM editions e, json_each(e.item_ids) selected
  WHERE e.source = 'curated' AND e.status <> 'dismissed'
  UNION
  SELECT CAST(selected.value AS INTEGER) FROM edition_history eh, json_each(eh.item_ids) selected
  WHERE eh.created_at >= ${EDITION_ARCHIVE_WINDOW_SQL} AND ${EDITION_HISTORY_NOT_DISMISSED_SQL}`;

/** Matches items referenced by a user's active curated edition or recent archived edition (binds userId twice). */
export function userCuratedItemExistsSql(itemIdExpr: string): string {
  return `(EXISTS (SELECT 1 FROM editions e, json_each(e.item_ids) selected
      WHERE e.user_id = ? AND selected.value = ${itemIdExpr} AND e.source = 'curated' AND e.status <> 'dismissed')
    OR EXISTS (SELECT 1 FROM edition_history eh, json_each(eh.item_ids) selected
      WHERE eh.user_id = ? AND selected.value = ${itemIdExpr} AND eh.created_at >= ${EDITION_ARCHIVE_WINDOW_SQL} AND ${EDITION_HISTORY_NOT_DISMISSED_SQL}))`;
}

/**
 * Once nobody subscribes to a feed, drop it with its items — except saved, annotated, or curated archive articles:
 * their feed stays (unpolled) so the archive keeps its source and title.
 */
export function removeFeedIfUnused(feedId: number): void {
  if (countFeedSubscribers(feedId) > 0) return;
  db.prepare(
    `DELETE FROM items WHERE feed_id = ?
      AND id NOT IN (SELECT item_id FROM item_bookmarks)
      AND id NOT IN (SELECT item_id FROM item_notes)
      AND id NOT IN (${PROTECTED_CURATED_ITEM_IDS_SQL})`,
  ).run(feedId);
  // A later subscriber starts with everything the feed lists, as with a feed nobody had before.
  db.prepare("DELETE FROM item_tombstones WHERE feed_id = ?").run(feedId);
  db.prepare("DELETE FROM feeds WHERE id = ? AND is_system_inbox = 0 AND NOT EXISTS (SELECT 1 FROM items WHERE feed_id = ?)").run(feedId, feedId);
}

/** Feeds kept only for saved, annotated, or curated archive articles whose last protection is gone. */
export function removeUnusedFeeds(): number {
  return db.prepare(
    `DELETE FROM feeds
     WHERE is_system_inbox = 0
       AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.feed_id = feeds.id)
       AND NOT EXISTS (SELECT 1 FROM items i JOIN item_bookmarks b ON b.item_id = i.id WHERE i.feed_id = feeds.id)
       AND NOT EXISTS (SELECT 1 FROM items i JOIN item_notes n ON n.item_id = i.id WHERE i.feed_id = feeds.id)
       AND NOT EXISTS (SELECT 1 FROM items i WHERE i.feed_id = feeds.id AND i.id IN (${PROTECTED_CURATED_ITEM_IDS_SQL}))`,
  ).run().changes;
}

/** Subscribers can open every item of their feeds; anyone can open what they saved, annotated, or received in a curated edition. */
export function canAccessItem(userId: number, itemId: number): boolean {
  return Boolean(
    db.prepare(
      `SELECT 1 FROM items i
       WHERE i.id = ?
         AND (EXISTS (SELECT 1 FROM subscriptions s WHERE s.feed_id = i.feed_id AND s.user_id = ?)
           OR EXISTS (SELECT 1 FROM item_bookmarks b WHERE b.item_id = i.id AND b.user_id = ?)
           OR EXISTS (SELECT 1 FROM item_notes n WHERE n.item_id = i.id AND n.user_id = ?)
           OR ${userCuratedItemExistsSql("i.id")})`,
    ).get(itemId, userId, userId, userId, userId, userId),
  );
}

export function listSubscriptionsForUser(
  userId: number,
  options?: { includeInbox?: boolean },
): SubscribedFeed[] {
  return db
    .prepare<[number, number], SubscribedFeed>(
      `SELECT
         f.*,
         fi.hash AS icon_hash,
         s.id AS subscription_id,
         NULLIF(TRIM(s.label), '') AS label,
         s.folder_id AS folder_id,
         fo.name AS folder_name,
         s.position AS position,
         s.full_text_mode AS full_text_mode,
         s.notify AS notify,
         s.badge AS badge,
         s.kind_override AS kind_override,
         COALESCE(s.poll_interval_minutes, f.poll_interval_minutes) AS poll_interval_minutes,
         (
           SELECT COUNT(*) FROM items i
           WHERE i.feed_id = f.id
             AND NOT EXISTS (
               SELECT 1 FROM item_reads r WHERE r.item_id = i.id AND r.user_id = ?
             )
         ) AS unread_count
       FROM subscriptions s
       JOIN feeds f ON f.id = s.feed_id
       LEFT JOIN feed_icons fi ON fi.feed_id = f.id
       LEFT JOIN folders fo ON fo.id = s.folder_id
       WHERE s.user_id = ?${options?.includeInbox ? "" : " AND f.is_system_inbox = 0"}
       ORDER BY s.position ASC, s.created_at ASC`,
    )
    .all(userId, userId);
}

export function isUserSubscribed(userId: number, feedId: number): boolean {
  const row = db
    .prepare<[number, number], { count: number }>(
      "SELECT COUNT(*) AS count FROM subscriptions WHERE user_id = ? AND feed_id = ?",
    )
    .get(userId, feedId)!;
  return row.count > 0;
}

/** The accounts that subscribe to a feed. */
export function listSubscriberIds(feedId: number): number[] {
  return db.prepare<[number], { user_id: number }>("SELECT user_id FROM subscriptions WHERE feed_id = ?").all(feedId).map((row) => row.user_id);
}

export function listFeedsDueForPoll(): Feed[] {
  return db
    .prepare<[], Feed>(
      `SELECT * FROM feeds
       WHERE is_system_inbox = 0
         AND EXISTS (SELECT 1 FROM subscriptions s WHERE s.feed_id = feeds.id)
         AND (last_polled_at IS NULL
          OR last_polled_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-' || poll_interval_minutes || ' minutes'))`,
    )
    .all();
}

export function updateFeedAfterPoll(
  feedId: number,
  data: {
    title?: string;
    siteUrl?: string;
    description?: string;
    artworkUrl?: string;
    detectedKind?: FeedKind;
    etag?: string;
    lastModified?: string;
    error?: string | null;
  },
): void {
  if (data.error) {
    db.prepare(
      `UPDATE feeds SET
         last_error = ?,
         consecutive_errors = consecutive_errors + 1,
         last_polled_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`,
    ).run(data.error, feedId);
  } else {
    db.prepare(
      `UPDATE feeds SET
         title = COALESCE(?, title),
         site_url = COALESCE(?, site_url),
         description = COALESCE(?, description),
         artwork_url = COALESCE(?, artwork_url),
         detected_kind = COALESCE(?, detected_kind),
         etag = COALESCE(?, etag),
         last_modified = COALESCE(?, last_modified),
         last_error = NULL,
         consecutive_errors = 0,
         last_success_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
         last_polled_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`,
    ).run(
      data.title ?? null,
      data.siteUrl ?? null,
      data.description ?? null,
      data.artworkUrl ?? null,
      data.detectedKind ?? null,
      data.etag ?? null,
      data.lastModified ?? null,
      feedId,
    );
  }
}

/** A tombstone records that its feed still lists the article; once a day is enough for its 90-day expiry. */
const TOMBSTONE_TOUCH_INTERVAL_MS = 24 * 60 * 60 * 1000;

const UPSERT_BATCH_SIZE = 15;

export interface UpsertItemInput {
  guid: string;
  title?: string;
  link?: string;
  contentSnippet?: string;
  contentHtml?: string | null;
  publishedAt?: string;
  imageUrl?: string | null;
  author?: string | null;
  enclosureUrl?: string | null;
  enclosureType?: string | null;
  enclosureDurationSeconds?: number | null;
  chaptersUrl?: string | null;
  commentsUrl?: string | null;
  precomputedLead?: PreparedLead;
}

const EPHEMERAL_IMAGE_TOKEN = /(\?|&amp;|&)itok=[A-Za-z0-9_-]+(&amp;|&)?/g;

/** Removes rotating image-style tokens (e.g. Drupal `itok`) so comparing otherwise identical URLs or HTML avoids revision churn. */
export function stripEphemeralImageTokens(value: string | null): string | null {
  if (!value || !value.includes("itok=")) return value;
  return value.replace(EPHEMERAL_IMAGE_TOKEN, (_match, prefix: string, suffix: string | undefined) => {
    if (prefix === "?" && suffix) return "?";
    if ((prefix === "&" || prefix === "&amp;") && suffix) return prefix;
    return "";
  });
}

function createItemBatchUpserter(feedId: number): (rows: UpsertItemInput[]) => number {
  const insert = db.prepare(
    `INSERT INTO items (feed_id, guid, title, link, content_snippet, content_html, published_at, image_url, author, enclosure_url, enclosure_type, enclosure_duration_seconds, chapters_url, comments_url, extraction_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (feed_id, guid) DO NOTHING`,
  );
  const insertWithLead = db.prepare(
    `INSERT INTO items (feed_id, guid, title, link, content_snippet, content_html, published_at, image_url, author, enclosure_url, enclosure_type, enclosure_duration_seconds, chapters_url, comments_url, extraction_status, content_lead, lead_version, is_empty_gallery)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (feed_id, guid) DO NOTHING`,
  );
  const update = db.prepare(
    `UPDATE items SET
       title = COALESCE(?, title),
       link = COALESCE(?, link),
       content_snippet = COALESCE(?, content_snippet),
       content_html = COALESCE(?, content_html),
       published_at = COALESCE(?, published_at),
       image_url = COALESCE(?, image_url),
       author = COALESCE(?, author),
       enclosure_url = COALESCE(?, enclosure_url),
       enclosure_type = COALESCE(?, enclosure_type),
       enclosure_duration_seconds = COALESCE(?, enclosure_duration_seconds),
       chapters_url = COALESCE(?, chapters_url),
       comments_url = COALESCE(?, comments_url)
     WHERE id = ?`,
  );
  type PreviousItemRow = {
    id: number;
    title: string | null;
    link: string | null;
    image_url: string | null;
    content_snippet: string | null;
    content_html: string | null;
    full_content_html: string | null;
    published_at: string | null;
    author: string | null;
    enclosure_url: string | null;
    enclosure_type: string | null;
    enclosure_duration_seconds: number | null;
    chapters_url: string | null;
    comments_url: string | null;
    lead_version: number | null;
  };
  const previousColumns = "id, title, link, image_url, content_snippet, content_html, full_content_html, published_at, author, enclosure_url, enclosure_type, enclosure_duration_seconds, chapters_url, comments_url, lead_version";
  const findByGuid = db.prepare<[number, string], PreviousItemRow>(`SELECT ${previousColumns} FROM items WHERE feed_id = ? AND guid = ?`);
  // Some publishers rename a URL slug (and therefore the guid) after publishing while keeping title and timestamp intact.
  const findByTitleAndPublishedAt = db.prepare<[number, string, string], PreviousItemRow>(
    `SELECT ${previousColumns} FROM items WHERE feed_id = ? AND published_at = ? AND title = ? LIMIT 1`,
  );
  const tombstone = db.prepare<[number, string], { last_seen_at: string }>("SELECT last_seen_at FROM item_tombstones WHERE feed_id = ? AND guid = ?");
  const touchTombstone = db.prepare("UPDATE item_tombstones SET last_seen_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE feed_id = ? AND guid = ?");
  const touchBefore = new Date(Date.now() - TOMBSTONE_TOUCH_INTERVAL_MS).toISOString();
  const insertMany = db.transaction((rows: UpsertItemInput[]) => {
    let inserted = 0;
    for (const row of rows) {
      // Retention removed this article; the feed still lists it. Keep it gone instead of adding it again as new.
      const removed = tombstone.get(feedId, row.guid);
      if (removed) {
        if (removed.last_seen_at < touchBefore) touchTombstone.run(feedId, row.guid);
        continue;
      }
      const existing = findByGuid.get(feedId, row.guid)
        ?? (row.publishedAt && row.title?.trim() ? findByTitleAndPublishedAt.get(feedId, row.publishedAt, row.title) : undefined);
      if (!existing) {
        const baseValues = [
          feedId,
          row.guid,
          row.title ?? null,
          row.link ?? null,
          row.contentSnippet ?? null,
          row.contentHtml ?? null,
          row.publishedAt ?? null,
          largerHeroImage(row.imageUrl, row.contentHtml, row.link ?? null) ?? row.imageUrl ?? null,
          row.author ?? null,
          row.enclosureUrl ?? null,
          row.enclosureType ?? null,
          row.enclosureDurationSeconds ?? null,
          row.chaptersUrl ?? null,
          row.commentsUrl ?? null,
          isFeedOnlyItem({ link: row.link, enclosure_url: row.enclosureUrl }) ? "feed_only" : "pending",
        ] as const;
        const result = row.precomputedLead
          ? insertWithLead.run(
              ...baseValues,
              row.precomputedLead.contentLead,
              row.precomputedLead.leadVersion,
              Number(row.precomputedLead.isEmptyGallery),
            )
          : insert.run(...baseValues);
        if (result.changes > 0) {
          inserted++;
          if (!row.precomputedLead) refreshLead(Number(result.lastInsertRowid));
        }
      } else {
        const previous = existing;
        const next = row.contentHtml;
        // Some publishers replace complete feed bodies with short teasers on a later poll.
        const retained = previous.content_html && next && next.length < previous.content_html.length * 0.9 &&
          articleText(next).length < articleText(previous.content_html).length * 0.9 ? previous.content_html : next ?? null;
        // The summary belongs to the body it was sent with: keeping the longer body keeps its summary too, or
        // a feed that alternates between two variants would change the content on every poll.
        const keptPrevious = retained !== null && next !== retained;
        const nextSnippet = keptPrevious ? null : row.contentSnippet ?? null;
        const previousImageIsLegacyYouTubeSwf = Boolean(previous.image_url && /^https?:\/\/(?:www\.)?youtube\.com\/v\//i.test(previous.image_url));
        const previousIsLegacyBskyCdn = Boolean(previous.image_url && /^https:\/\/cdn\.bsky\.app\/img\//i.test(previous.image_url));
        const reusablePreviousImage = previous.image_url && !isAvatarImageUrl(previous.image_url) && !previousImageIsLegacyYouTubeSwf && !previousIsLegacyBskyCdn ? previous.image_url : null;
        const preferredImage = preferLargerImage(reusablePreviousImage, row.imageUrl);
        const candidateImage = largerHeroImage(preferredImage, retained, row.link ?? previous.link ?? null) ?? preferredImage;
        const onlyImageTokenChanged = Boolean(
          candidateImage && previous.image_url && candidateImage !== previous.image_url &&
          stripEphemeralImageTokens(candidateImage) === stripEphemeralImageTokens(previous.image_url),
        );
        const nextImage = onlyImageTokenChanged ? previous.image_url : candidateImage;
        const onlyHtmlTokenChanged = Boolean(
          retained && previous.content_html && retained !== previous.content_html &&
          stripEphemeralImageTokens(retained) === stripEphemeralImageTokens(previous.content_html),
        );
        const stableContent = onlyHtmlTokenChanged ? previous.content_html : retained;

        const changed = (row.title !== undefined && row.title !== previous.title) ||
          (row.link !== undefined && row.link !== previous.link) ||
          (!keptPrevious && row.contentSnippet !== undefined && row.contentSnippet !== previous.content_snippet) ||
          (stableContent !== null && stableContent !== previous.content_html) ||
          (row.publishedAt !== undefined && row.publishedAt !== null && row.publishedAt !== previous.published_at) ||
          (nextImage !== null && nextImage !== previous.image_url) ||
          (row.author !== undefined && row.author !== null && row.author !== previous.author) ||
          (row.enclosureUrl !== undefined && row.enclosureUrl !== null && row.enclosureUrl !== previous.enclosure_url) ||
          (row.enclosureType !== undefined && row.enclosureType !== null && row.enclosureType !== previous.enclosure_type) ||
          (row.enclosureDurationSeconds !== undefined && row.enclosureDurationSeconds !== null && row.enclosureDurationSeconds !== previous.enclosure_duration_seconds) ||
          (row.chaptersUrl !== undefined && row.chaptersUrl !== null && row.chaptersUrl !== previous.chapters_url) ||
          (row.commentsUrl !== undefined && row.commentsUrl !== null && row.commentsUrl !== previous.comments_url);
        if (changed) {
          update.run(
            row.title ?? null, row.link ?? null, nextSnippet, stableContent, row.publishedAt ?? null, nextImage, row.author ?? null,
            row.enclosureUrl ?? null, row.enclosureType ?? null, row.enclosureDurationSeconds ?? null, row.chaptersUrl ?? null,
            row.commentsUrl ?? null,
            previous.id,
          );
          const leadChanged = (stableContent !== null && stableContent !== previous.content_html) ||
            (row.link !== undefined && row.link !== previous.link) ||
            (row.title !== undefined && row.title !== previous.title) ||
            (!keptPrevious && row.contentSnippet !== undefined && row.contentSnippet !== previous.content_snippet);
          if (previous.lead_version !== LEAD_VERSION || (leadChanged && !previous.full_content_html)) refreshLead(previous.id);
          else if (leadChanged) refreshGalleryClassification(previous.id);
        } else if (previous.lead_version !== LEAD_VERSION && !previous.full_content_html) {
          refreshLead(previous.id);
        }
      }
    }
    return inserted;
  });
  return insertMany;
}

export function upsertItems(feedId: number, items: UpsertItemInput[]): number {
  return createItemBatchUpserter(feedId)(items);
}

/** Upsert feed items in small transactions, yielding to the event loop between batches so HTTP requests stay responsive. */
export async function upsertItemsBatched(
  feedId: number,
  items: UpsertItemInput[],
  options: { batchSize?: number; signal?: AbortSignal } = {},
): Promise<number> {
  if (items.length === 0) return 0;
  const batchSize = Math.max(1, options.batchSize ?? UPSERT_BATCH_SIZE);
  const insertBatch = createItemBatchUpserter(feedId);
  const hasGuid = db.prepare<[number, string], { id: number }>("SELECT id FROM items WHERE feed_id = ? AND guid = ?");
  const hasTombstone = db.prepare<[number, string], { last_seen_at: string }>("SELECT last_seen_at FROM item_tombstones WHERE feed_id = ? AND guid = ?");
  let inserted = 0;
  for (let i = 0; i < items.length; i += batchSize) {
    options.signal?.throwIfAborted();
    const batch = items.slice(i, i + batchSize);
    const pendingLeads = batch.filter((row) => !row.precomputedLead && !hasGuid.get(feedId, row.guid) && !hasTombstone.get(feedId, row.guid));
    if (pendingLeads.length >= 5) {
      const leads = await prepareLeadsInWorker(
        pendingLeads.map((row) => ({
          title: row.title,
          link: row.link,
          contentSnippet: row.contentSnippet,
          contentHtml: row.contentHtml,
        })),
        options.signal,
      );
      options.signal?.throwIfAborted();
      pendingLeads.forEach((row, idx) => {
        row.precomputedLead = leads[idx];
      });
    }
    inserted += insertBatch(batch);
    if (i + batchSize < items.length) {
      await yieldTurn();
    }
  }
  return inserted;
}

export function listItemsForUser(
  userId: number,
  opts: {
    feedId?: number;
    folderId?: number;
    unreadOnly?: boolean;
    bookmarkedOnly?: boolean;
    includeMuted?: boolean;
    search?: string;
    limit?: number;
    offset?: number;
    since?: string;
    publishedSince?: string;
    publishedUntil?: string;
    before?: { createdAt: string; id: number };
    after?: { createdAt: string; id: number };
    sortByAdded?: boolean;
  } = {},
): (Item & {
  read: boolean;
  bookmarked: boolean;
  feed_title: string | null;
  feed_site_url: string | null;
  feed_url: string;
  feed_full_text_mode: FullTextMode;
  feed_icon_url: string | null;
  bookmarked_at: string | null;
})[] {
  const needsEffPub = !opts.sortByAdded && !opts.bookmarkedOnly;
  const effPubExpr = "COALESCE(julianday(i.published_at), julianday(i.created_at)) AS eff_pub";

  const scopeConditions: string[] = [];
  const scopeParams: unknown[] = [];
  if (opts.feedId) {
    scopeConditions.push("i.feed_id = ?");
    scopeParams.push(opts.feedId);
  }
  if (opts.since) {
    scopeConditions.push("i.created_at > ?");
    scopeParams.push(opts.since);
  }
  if (opts.before) {
    scopeConditions.push("(i.created_at < ? OR (i.created_at = ? AND i.id < ?))");
    scopeParams.push(opts.before.createdAt, opts.before.createdAt, opts.before.id);
  }
  if (opts.after) {
    scopeConditions.push("(i.created_at > ? OR (i.created_at = ? AND i.id > ?))");
    scopeParams.push(opts.after.createdAt, opts.after.createdAt, opts.after.id);
  }
  if (needsEffPub && opts.publishedSince) {
    scopeConditions.push("COALESCE(julianday(i.published_at), julianday(i.created_at)) >= julianday(?)");
    scopeParams.push(opts.publishedSince);
  }
  if (needsEffPub && opts.publishedUntil) {
    scopeConditions.push("COALESCE(julianday(i.published_at), julianday(i.created_at)) <= julianday(?)");
    scopeParams.push(opts.publishedUntil);
  }
  const scopeSql = scopeConditions.length ? ` AND ${scopeConditions.join(" AND ")}` : "";

  let accessibleSql: string;
  let accessibleParams: unknown[];
  if (opts.bookmarkedOnly) {
    accessibleSql = `
      SELECT i.id, i.created_at, b.created_at AS bookmarked_at
      FROM item_bookmarks b
      JOIN items i ON i.id = b.item_id
      ${opts.folderId ? "JOIN subscriptions s ON s.feed_id = i.feed_id AND s.user_id = ? AND s.folder_id = ?" : ""}
      WHERE b.user_id = ?${scopeSql}`;
    accessibleParams = [...(opts.folderId ? [userId, opts.folderId] : []), userId, ...scopeParams];
  } else if (opts.folderId) {
    accessibleSql = `
      SELECT i.id, i.created_at${needsEffPub ? `, ${effPubExpr}` : ""}
      FROM subscriptions s
      JOIN items i ON i.feed_id = s.feed_id
      WHERE s.user_id = ? AND s.folder_id = ?${scopeSql}`;
    accessibleParams = [userId, opts.folderId, ...scopeParams];
  } else {
    const selectCols = `i.id, i.created_at${needsEffPub ? `, ${effPubExpr}` : ""}`;
    accessibleSql = `
      SELECT ${selectCols}
      FROM subscriptions s
      JOIN items i ON i.feed_id = s.feed_id
      WHERE s.user_id = ?${scopeSql}
      UNION
      SELECT ${selectCols}
      FROM item_bookmarks b
      JOIN items i ON i.id = b.item_id
      WHERE b.user_id = ?${scopeSql}
      UNION
      SELECT ${selectCols}
      FROM item_notes n
      JOIN items i ON i.id = n.item_id
      WHERE n.user_id = ?${scopeSql}`;
    accessibleParams = [userId, ...scopeParams, userId, ...scopeParams, userId, ...scopeParams];
  }

  const orderedOrderBy = opts.sortByAdded
    ? "a.created_at DESC, a.id DESC"
    : opts.bookmarkedOnly
      ? "a.bookmarked_at DESC, a.id DESC"
      : "a.eff_pub DESC, a.created_at DESC, a.id DESC";
  const orderedSql = opts.unreadOnly
    ? `SELECT a.id FROM accessible a LEFT JOIN item_reads r ON r.item_id = a.id AND r.user_id = ? WHERE r.item_id IS NULL ORDER BY ${orderedOrderBy}`
    : `SELECT a.id FROM accessible a ORDER BY ${orderedOrderBy}`;
  const orderedParams = opts.unreadOnly ? [userId] : [];

  // Keep the stored item available to direct reads and sync; deliberate saves/notes override stream filtering.
  const pageConditions: string[] = [
    `(i.is_empty_gallery = 0 OR b.item_id IS NOT NULL OR
      EXISTS (SELECT 1 FROM item_notes gallery_note WHERE gallery_note.item_id = i.id AND gallery_note.user_id = ?))`,
  ];
  const pageParams: unknown[] = [userId];

  if (!needsEffPub && opts.publishedSince) {
    pageConditions.push("COALESCE(julianday(i.published_at), julianday(i.created_at)) >= julianday(?)");
    pageParams.push(opts.publishedSince);
  }
  if (!needsEffPub && opts.publishedUntil) {
    pageConditions.push("COALESCE(julianday(i.published_at), julianday(i.created_at)) <= julianday(?)");
    pageParams.push(opts.publishedUntil);
  }
  // The word filter tidies the stream; it never hides what the user deliberately saved.
  if (!opts.includeMuted && !opts.bookmarkedOnly) {
    const hasMutedKeywords = Boolean(
      db.prepare<[number], { 1: number }>("SELECT 1 FROM user_muted_keywords WHERE user_id = ? LIMIT 1").get(userId),
    );
    if (hasMutedKeywords) {
      pageConditions.push(
        `NOT EXISTS (
          SELECT 1 FROM user_muted_keywords m
          WHERE m.user_id = ?
            AND (
              INSTR(LOWER(COALESCE(i.title, '')), LOWER(m.keyword)) > 0
              OR INSTR(LOWER(COALESCE(i.content_snippet, '')), LOWER(m.keyword)) > 0
            )
        )`,
      );
      pageParams.push(userId);
    }
  }
  if (opts.search) {
    const parsedSearch = parseSearchQuery(opts.search);
    appendSearchOperatorConditions(parsedSearch, userId, pageConditions, pageParams);
    if (parsedSearch.textQuery) {
      // Saved articles are searched in their archived full text too.
      const fields = ["i.title", "i.content_snippet", ...(opts.bookmarkedOnly ? ["i.full_content_html", "i.content_html"] : [])];
      pageConditions.push(
        `(${fields.map((field) => `INSTR(LOWER(COALESCE(${field}, '')), LOWER(?)) > 0`).join(" OR ")} OR i.id IN (SELECT item_id FROM item_notes WHERE user_id = ? AND INSTR(LOWER(content), LOWER(?)) > 0))`,
      );
      pageParams.push(...fields.map(() => parsedSearch.textQuery), userId, parsedSearch.textQuery);
    }
  }

  const limit = Math.min(opts.limit ?? 50, 200);
  const offset = Math.max(opts.offset ?? 0, 0);
  const orderBy = opts.sortByAdded ? "i.created_at DESC, i.id DESC" : opts.bookmarkedOnly ? "b.created_at DESC, i.id DESC" : "COALESCE(julianday(i.published_at), julianday(i.created_at)) DESC, i.created_at DESC, i.id DESC";

  // Narrow to the user's feeds/bookmarks/notes via indexes, sort, and apply slow filters only until LIMIT + OFFSET.
  return db
    .prepare(
      `WITH accessible AS (${accessibleSql}),
       ordered AS MATERIALIZED (${orderedSql}),
       page AS (
         SELECT o.id
         FROM ordered o
         JOIN items i ON i.id = o.id
         LEFT JOIN subscriptions s ON s.feed_id = i.feed_id AND s.user_id = ?
         LEFT JOIN item_reads r ON r.item_id = i.id AND r.user_id = ?
         LEFT JOIN item_bookmarks b ON b.item_id = i.id AND b.user_id = ?
         WHERE ${pageConditions.join(" AND ")}
         LIMIT ? OFFSET ?
       )
       SELECT i.*,
              COALESCE(NULLIF(TRIM(s.label), ''), NULLIF(TRIM(f.title), ''), f.url) AS feed_title,
              f.site_url AS feed_site_url,
              f.url AS feed_url,
              s.full_text_mode AS feed_full_text_mode,
              f.icon_url AS feed_icon_url,
              (r.item_id IS NOT NULL) AS read,
              (b.item_id IS NOT NULL) AS bookmarked,
              b.created_at AS bookmarked_at
       FROM page
       JOIN items i ON i.id = page.id
       JOIN feeds f ON f.id = i.feed_id
       LEFT JOIN subscriptions s ON s.feed_id = i.feed_id AND s.user_id = ?
       LEFT JOIN item_reads r ON r.item_id = i.id AND r.user_id = ?
       LEFT JOIN item_bookmarks b ON b.item_id = i.id AND b.user_id = ?
       ORDER BY ${orderBy}`,
    )
    .all(
      ...accessibleParams,
      ...orderedParams,
      userId,
      userId,
      userId,
      ...pageParams,
      limit,
      offset,
      userId,
      userId,
      userId,
    ) as (Item & {
      read: boolean;
      bookmarked: boolean;
      feed_title: string | null;
      feed_site_url: string | null;
      feed_url: string;
      feed_full_text_mode: FullTextMode;
      feed_icon_url: string | null;
      bookmarked_at: string | null;
    })[];
}

export function findItemForUser(userId: number, itemId: number): ReturnType<typeof listItemsForUser>[number] | undefined {
  return db.prepare<[number, number, number, number, number, number, number], ReturnType<typeof listItemsForUser>[number]>(
    `SELECT i.*, COALESCE(NULLIF(TRIM(s.label), ''), NULLIF(TRIM(f.title), ''), f.url) AS feed_title,
            f.site_url AS feed_site_url, f.url AS feed_url, s.full_text_mode AS feed_full_text_mode, f.icon_url AS feed_icon_url,
            (r.item_id IS NOT NULL) AS read, (b.item_id IS NOT NULL) AS bookmarked, b.created_at AS bookmarked_at
     FROM items i
     JOIN feeds f ON f.id = i.feed_id
     LEFT JOIN subscriptions s ON s.feed_id = i.feed_id AND s.user_id = ?
     LEFT JOIN item_reads r ON r.item_id = i.id AND r.user_id = ?
     LEFT JOIN item_bookmarks b ON b.item_id = i.id AND b.user_id = ?
     LEFT JOIN item_notes n ON n.item_id = i.id AND n.user_id = ?
     WHERE i.id = ? AND (s.id IS NOT NULL OR b.item_id IS NOT NULL OR n.item_id IS NOT NULL OR
       ${userCuratedItemExistsSql("i.id")})`,
  ).get(userId, userId, userId, userId, itemId, userId, userId);
}

export function findItemsForUser(userId: number, itemIds: number[]): ReturnType<typeof listItemsForUser>[number][] {
  if (!itemIds.length) return [];
  const unique = [...new Set(itemIds)];
  return db.prepare<[number, number, number, number, string, number, number], ReturnType<typeof listItemsForUser>[number]>(
    `SELECT i.*, COALESCE(NULLIF(TRIM(s.label), ''), NULLIF(TRIM(f.title), ''), f.url) AS feed_title,
            f.site_url AS feed_site_url, f.url AS feed_url, s.full_text_mode AS feed_full_text_mode, f.icon_url AS feed_icon_url,
            (r.item_id IS NOT NULL) AS read, (b.item_id IS NOT NULL) AS bookmarked, b.created_at AS bookmarked_at
     FROM items i
     JOIN feeds f ON f.id = i.feed_id
     LEFT JOIN subscriptions s ON s.feed_id = i.feed_id AND s.user_id = ?
     LEFT JOIN item_reads r ON r.item_id = i.id AND r.user_id = ?
     LEFT JOIN item_bookmarks b ON b.item_id = i.id AND b.user_id = ?
     LEFT JOIN item_notes n ON n.item_id = i.id AND n.user_id = ?
     WHERE i.id IN (SELECT CAST(value AS INTEGER) FROM json_each(?))
       AND (s.id IS NOT NULL OR b.item_id IS NOT NULL OR n.item_id IS NOT NULL OR
         ${userCuratedItemExistsSql("i.id")})`,
  ).all(userId, userId, userId, userId, JSON.stringify(unique), userId, userId);
}

export function findSubscriptionForUser(userId: number, feedId: number): SubscribedFeed | null {
  return db
    .prepare<[number, number, number], SubscribedFeed>(
      `SELECT
         f.*,
         fi.hash AS icon_hash,
         s.id AS subscription_id,
         NULLIF(TRIM(s.label), '') AS label,
         s.folder_id AS folder_id,
         fo.name AS folder_name,
         s.position AS position,
         s.full_text_mode AS full_text_mode,
         s.notify AS notify,
         s.badge AS badge,
         s.kind_override AS kind_override,
         COALESCE(s.poll_interval_minutes, f.poll_interval_minutes) AS poll_interval_minutes,
         (
           SELECT COUNT(*) FROM items i
           WHERE i.feed_id = f.id
             AND NOT EXISTS (
               SELECT 1 FROM item_reads r WHERE r.item_id = i.id AND r.user_id = ?
             )
         ) AS unread_count
       FROM subscriptions s
       JOIN feeds f ON f.id = s.feed_id
       LEFT JOIN feed_icons fi ON fi.feed_id = f.id
       LEFT JOIN folders fo ON fo.id = s.folder_id
       WHERE s.user_id = ? AND s.feed_id = ?`,
    )
    .get(userId, userId, feedId) ?? null;
}

export function updateSubscriptionLabel(userId: number, feedId: number, label: string | null): void {
  db.prepare("UPDATE subscriptions SET label = ? WHERE user_id = ? AND feed_id = ?").run(label?.trim() || null, userId, feedId);
}

export function updateSubscriptionFolder(userId: number, feedId: number, folderId: number | null): void {
  db.prepare("UPDATE subscriptions SET folder_id = ? WHERE user_id = ? AND feed_id = ?").run(
    folderId,
    userId,
    feedId,
  );
}

export function updateSubscriptionKindOverride(userId: number, feedId: number, kindOverride: FeedKind | null): void {
  db.prepare("UPDATE subscriptions SET kind_override = ? WHERE user_id = ? AND feed_id = ?").run(
    kindOverride,
    userId,
    feedId,
  );
}

export function listFoldersForUser(userId: number): (Folder & { feed_count: number; unread_count: number })[] {
  return db
    .prepare<[number, number, number], Folder & { feed_count: number; unread_count: number }>(
      `SELECT
         fo.*,
         COUNT(DISTINCT s.feed_id) AS feed_count,
         COALESCE(
           (
             SELECT COUNT(*)
             FROM items i
             JOIN subscriptions s2 ON s2.feed_id = i.feed_id AND s2.folder_id = fo.id AND s2.user_id = ?
             WHERE NOT EXISTS (
               SELECT 1 FROM item_reads r WHERE r.item_id = i.id AND r.user_id = ?
             )
           ), 0
         ) AS unread_count
       FROM folders fo
       LEFT JOIN subscriptions s ON s.folder_id = fo.id AND s.user_id = fo.user_id
       WHERE fo.user_id = ?
       GROUP BY fo.id
       ORDER BY fo.name COLLATE NOCASE ASC`,
    )
    .all(userId, userId, userId);
}

export function findFolderByName(userId: number, name: string): Folder | undefined {
  return db
    .prepare<[number, string], Folder>("SELECT * FROM folders WHERE user_id = ? AND name = ?")
    .get(userId, name.trim());
}

export function findFolderById(userId: number, id: number): Folder | undefined {
  return db
    .prepare<[number, number], Folder>("SELECT * FROM folders WHERE user_id = ? AND id = ?")
    .get(userId, id);
}

export function createFolder(userId: number, name: string, iconSymbol?: string | null): Folder {
  const trimmed = name.trim();
  db.prepare(`INSERT INTO folders (user_id, name, icon_symbol) VALUES (?, ?, ?)
    ON CONFLICT (user_id, name) DO UPDATE SET icon_symbol = excluded.icon_symbol
    WHERE ? AND folders.icon_symbol IS NOT excluded.icon_symbol`).run(
    userId,
    trimmed,
    iconSymbol ?? null,
    Number(iconSymbol !== undefined),
  );
  return findFolderByName(userId, trimmed)!;
}

export function updateFolder(userId: number, id: number, updates: { name?: string; iconSymbol?: string | null } | string): Folder {
  const data = typeof updates === "string" ? { name: updates } : updates;
  const current = findFolderById(userId, id);
  if (!current) throw new Error("Folder not found");
  const name = data.name !== undefined ? data.name.trim() : current.name;
  const iconSymbol = data.iconSymbol !== undefined ? data.iconSymbol : current.icon_symbol;
  db.prepare("UPDATE folders SET name = ?, icon_symbol = ? WHERE id = ? AND user_id = ?").run(name, iconSymbol, id, userId);
  return findFolderById(userId, id)!;
}

export function deleteFolder(userId: number, id: number): void {
  db.prepare("DELETE FROM folders WHERE id = ? AND user_id = ?").run(id, userId);
}

/** The interval a subscription gets until its subscriber picks one. */
export function defaultPollIntervalMinutes(): number {
  return Math.max(config.minPollIntervalMinutes, 15);
}

/** A subscriber's own choice; it never slows down the feed for anyone else. */
export function updateSubscriptionPollInterval(userId: number, feedId: number, minutes: number): void {
  db.transaction(() => {
    db.prepare("UPDATE subscriptions SET poll_interval_minutes = ? WHERE user_id = ? AND feed_id = ?").run(minutes, userId, feedId);
    refreshFeedPollInterval(feedId);
  })();
}

/** One poll serves every subscriber, so a feed runs at the shortest interval any of them chose. */
export function refreshFeedPollInterval(feedId: number): void {
  db.prepare(
    `UPDATE feeds SET poll_interval_minutes = (
       SELECT MIN(COALESCE(s.poll_interval_minutes, ?)) FROM subscriptions s WHERE s.feed_id = feeds.id
     )
     WHERE id = ? AND is_system_inbox = 0 AND EXISTS (SELECT 1 FROM subscriptions s WHERE s.feed_id = feeds.id)`,
  ).run(defaultPollIntervalMinutes(), feedId);
}

export function markAllRead(userId: number, filter?: number | { feedId?: number; folderId?: number }): number {
  const feedId = typeof filter === "number" ? filter : filter?.feedId;
  const folderId = typeof filter === "object" ? filter?.folderId : undefined;
  if (feedId !== undefined && (!Number.isInteger(feedId) || feedId <= 0)) return 0;
  if (folderId !== undefined && (!Number.isInteger(folderId) || folderId <= 0)) return 0;
  const conditions = ["s.user_id = ?"];
  const params: unknown[] = [userId, userId];

  if (feedId !== undefined) {
    conditions.push("i.feed_id = ?");
    params.push(feedId);
  }
  if (folderId !== undefined) {
    conditions.push("s.folder_id = ?");
    params.push(folderId);
  }

  const result = db
    .prepare(
      `INSERT INTO item_reads (user_id, item_id)
       SELECT ?, i.id
       FROM items i
       JOIN subscriptions s ON s.feed_id = i.feed_id
       WHERE ${conditions.join(" AND ")}
         AND NOT EXISTS (SELECT 1 FROM item_reads r WHERE r.user_id = s.user_id AND r.item_id = i.id)`,
    )
    .run(...params);

  return result.changes;
}

export function markItemRead(userId: number, itemId: number): number {
  if (!canAccessItem(userId, itemId)) return 0;
  return db.prepare("INSERT INTO item_reads (user_id, item_id) VALUES (?, ?) ON CONFLICT (user_id, item_id) DO NOTHING").run(userId, itemId).changes;
}

export function markItemsRead(userId: number, itemIds: number[]): number {
  const uniqueIds = [...new Set(itemIds)];
  if (uniqueIds.length === 0) return 0;
  const insert = db.prepare("INSERT INTO item_reads (user_id, item_id) VALUES (?, ?) ON CONFLICT (user_id, item_id) DO NOTHING");
  return db.transaction((ids: number[]) => {
    let marked = 0;
    for (const id of ids) {
      if (!canAccessItem(userId, id)) continue;
      marked += insert.run(userId, id).changes;
    }
    return marked;
  })(uniqueIds);
}

export function markItemUnread(userId: number, itemId: number): number {
  return db.prepare("DELETE FROM item_reads WHERE user_id = ? AND item_id = ?").run(userId, itemId).changes;
}

/** Whatever a person may open they may also save, including articles of their edition from a feed they have left. */
export function bookmarkItem(userId: number, itemId: number): number {
  if (!canAccessItem(userId, itemId)) return 0;
  return db.prepare("INSERT INTO item_bookmarks (user_id, item_id) VALUES (?, ?) ON CONFLICT (user_id, item_id) DO NOTHING").run(userId, itemId).changes;
}

export function unbookmarkItem(userId: number, itemId: number): number {
  return db.prepare("DELETE FROM item_bookmarks WHERE user_id = ? AND item_id = ?").run(userId, itemId).changes;
}

export function listMutedKeywords(userId: number): MutedKeyword[] {
  return db
    .prepare<[number], MutedKeyword>("SELECT * FROM user_muted_keywords WHERE user_id = ? ORDER BY keyword ASC")
    .all(userId);
}

export function addMutedKeyword(userId: number, keyword: string): MutedKeyword {
  const trimmed = keyword.trim().toLowerCase();
  const insert = db.prepare(
    "INSERT INTO user_muted_keywords (user_id, keyword) VALUES (?, ?) ON CONFLICT(user_id, keyword) DO NOTHING",
  );
  insert.run(userId, trimmed);
  return db
    .prepare<[number, string], MutedKeyword>(
      "SELECT * FROM user_muted_keywords WHERE user_id = ? AND keyword = ?",
    )
    .get(userId, trimmed)!;
}

export function removeMutedKeyword(userId: number, keywordId: number): void {
  db.prepare("DELETE FROM user_muted_keywords WHERE id = ? AND user_id = ?").run(keywordId, userId);
}

export function reorderSubscriptions(userId: number, feedIds: number[]): void {
  const update = db.prepare("UPDATE subscriptions SET position = ? WHERE user_id = ? AND feed_id = ?");
  const runTransaction = db.transaction(() => {
    feedIds.forEach((feedId, index) => {
      update.run(index, userId, feedId);
    });
  });
  runTransaction();
}

export function findItemById(id: number): Item | undefined {
  return db.prepare<[number], Item>("SELECT * FROM items WHERE id = ?").get(id);
}

export function updateItemFullContent(id: number, fullContentHtml: string, precomputedLead?: PreparedLead, extractedImageUrl?: string | null): void {
  if (precomputedLead) {
    db.prepare("UPDATE items SET full_content_html = ?, content_lead = ?, lead_version = ?, is_empty_gallery = ? WHERE id = ?")
      .run(fullContentHtml, precomputedLead.contentLead, precomputedLead.leadVersion, Number(precomputedLead.isEmptyGallery), id);
  } else {
    db.prepare("UPDATE items SET full_content_html = ? WHERE id = ?").run(fullContentHtml, id);
    refreshLead(id);
  }
  upgradeHeroImage(id, fullContentHtml, extractedImageUrl);
}

/** The feed's picture is often a thumbnail of the one the article shows: use the larger size once the text is known. */
function upgradeHeroImage(id: number, html: string, extractedImageUrl?: string | null): void {
  const item = db.prepare<[number], { image_url: string | null; link: string | null }>("SELECT image_url, link FROM items WHERE id = ?").get(id);
  if (!item) return;
  if (!item.image_url) {
    if (extractedImageUrl && !isAvatarImageUrl(extractedImageUrl)) {
      try {
        const parsed = new URL(extractedImageUrl.trim());
        if (parsed.protocol === "https:" || parsed.protocol === "http:") {
          db.prepare("UPDATE items SET image_url = ? WHERE id = ?").run(parsed.toString(), id);
        }
      } catch { /* ignore invalid extracted image URL */ }
    }
    return;
  }
  const larger = largerHeroImage(item.image_url, html, item.link, extractedImageUrl ? [extractedImageUrl] : undefined);
  if (larger) db.prepare("UPDATE items SET image_url = ? WHERE id = ?").run(larger, id);
}

/** Apply a per-item change to many items atomically; returns how many rows changed. */
export function applyToItems(itemIds: readonly number[], change: (itemId: number) => number): number {
  return db.transaction(() => [...new Set(itemIds)].reduce((total, itemId) => total + change(itemId), 0))();
}

export function updateSubscriptionFullTextMode(userId: number, feedId: number, mode: FullTextMode): void {
  db.prepare("UPDATE subscriptions SET full_text_mode = ? WHERE user_id = ? AND feed_id = ?").run(mode, userId, feedId);
}

export function updateSubscriptionNotify(userId: number, feedId: number, notify: boolean): void {
  db.prepare("UPDATE subscriptions SET notify = ? WHERE user_id = ? AND feed_id = ?").run(notify ? 1 : 0, userId, feedId);
}

export function updateSubscriptionBadge(userId: number, feedId: number, badge: boolean): void {
  db.prepare("UPDATE subscriptions SET badge = ? WHERE user_id = ? AND feed_id = ?").run(badge ? 1 : 0, userId, feedId);
}

/** The user's full-text mode for a feed, or undefined when they are not subscribed. */
export function findSubscriptionFullTextMode(userId: number, feedId: number): FullTextMode | undefined {
  return db
    .prepare<[number, number], { full_text_mode: FullTextMode }>("SELECT full_text_mode FROM subscriptions WHERE user_id = ? AND feed_id = ?")
    .get(userId, feedId)?.full_text_mode;
}

/** Count a consent wall for a feed; after `threshold` in a row the feed is marked as blocked. */
export function recordFullTextBlock(feedId: number, threshold: number): void {
  db.prepare(
    `UPDATE feeds SET
       full_text_blocks = full_text_blocks + 1,
       full_text_blocked_at = CASE WHEN full_text_blocks + 1 >= ? THEN strftime('%Y-%m-%dT%H:%M:%fZ', 'now') ELSE full_text_blocked_at END
     WHERE id = ?`,
  ).run(threshold, feedId);
}

export function clearFullTextBlock(feedId: number): void {
  db.prepare("UPDATE feeds SET full_text_blocks = 0, full_text_blocked_at = NULL WHERE id = ? AND full_text_blocks > 0").run(feedId);
}

export function countFeedSubscribers(feedId: number): number {
  return db.prepare<[number], { count: number }>("SELECT COUNT(*) AS count FROM subscriptions WHERE feed_id = ?").get(feedId)!.count;
}

/** Point a feed at a new URL in place, keeping its items; resets fetch state so the next poll starts fresh. */
export function replaceFeedUrl(feedId: number, url: string): void {
  db.prepare(
    `UPDATE feeds SET url = ?, etag = NULL, last_modified = NULL, last_error = NULL, consecutive_errors = 0,
       full_text_blocks = 0, full_text_blocked_at = NULL, suggested_url = NULL, suggested_url_checked_at = NULL
     WHERE id = ?`,
  ).run(url, feedId);
}

/** Records a replacement feed suggestion (e.g. from 410 Gone auto-discovery or a colliding permanent redirect). */
export function setFeedSuggestedUrl(feedId: number, suggestedUrl: string | null): void {
  db.prepare(
    `UPDATE feeds SET suggested_url = ?, suggested_url_checked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
  ).run(suggestedUrl, feedId);
}

/** Move a user's subscription to another feed, keeping label, folder, order and full-text mode. */
export function moveSubscription(userId: number, fromFeedId: number, toFeedId: number): void {
  db.transaction(() => {
    db.prepare("UPDATE subscriptions SET feed_id = ? WHERE user_id = ? AND feed_id = ?").run(toFeedId, userId, fromFeedId);
    refreshFeedPollInterval(toFeedId);
    refreshFeedPollInterval(fromFeedId);
    removeFeedIfUnused(fromFeedId);
  })();
}

export function updateFeedIcon(feedId: number, iconUrl: string | null): void {
  db.prepare("UPDATE feeds SET icon_url = ?, icon_checked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?").run(iconUrl, feedId);
}

/**
 * Fix item titles, snippets, links, feed titles and labels stored before entity decoding, title markup removal and redirect unwrapping
 * existed; cheap once nothing matches.
 */
export function repairEncodedText(): number {
  const rows = db
    .prepare<[], { id: number; title: string | null; content_snippet: string | null; link: string | null }>(
      `SELECT id, title, content_snippet, link FROM items
       WHERE title LIKE '%&%;%' OR title LIKE '%<%>%' OR content_snippet LIKE '%&%;%' OR link LIKE 'https://www.google.%/url?%'`,
    )
    .all();
  const update = db.prepare("UPDATE items SET title = ?, content_snippet = ?, link = ? WHERE id = ?");
  let fixed = 0;
  db.transaction(() => {
    for (const row of rows) {
      const title = row.title === null ? null : (plainTitle(row.title) ?? row.title);
      const snippet = decodeEntities(row.content_snippet);
      const link = unwrapRedirectLink(row.link);
      if (title !== row.title || snippet !== row.content_snippet || link !== row.link) {
        update.run(title, snippet ?? null, link ?? null, row.id);
        refreshLead(row.id);
        fixed++;
      }
    }
    for (const feed of db.prepare<[], { id: number; title: string }>("SELECT id, title FROM feeds WHERE title LIKE '%&%;%'").all()) {
      const title = decodeEntities(feed.title);
      if (title !== feed.title) {
        db.prepare("UPDATE feeds SET title = ? WHERE id = ?").run(title, feed.id);
        fixed++;
      }
    }
    for (const sub of db.prepare<[], { id: number; label: string }>("SELECT id, label FROM subscriptions WHERE label LIKE '%&%;%'").all()) {
      const label = decodeEntities(sub.label);
      if (label !== sub.label) {
        db.prepare("UPDATE subscriptions SET label = ? WHERE id = ?").run(label, sub.id);
        fixed++;
      }
    }
  })();
  return fixed;
}

const ENCODED_REPAIR_WINDOW = 2_000;
const ENCODED_REPAIR_PAUSE_MS = 50;
let encodedRepairTimer: NodeJS.Timeout | undefined;
let encodedRepairStopped = false;

/** Sweeps feeds/subscriptions once and items in primary-key windows so startup never blocks HTTP listening. */
export function startEncodedTextRepair(): void {
  if (encodedRepairTimer) return;
  encodedRepairStopped = false;
  let fixed = 0;
  let cursor = 0;
  let maxId = 0;
  let initialized = false;
  const step = () => {
    encodedRepairTimer = undefined;
    if (encodedRepairStopped) return;
    if (!initialized) {
      initialized = true;
      db.transaction(() => {
        for (const feed of db.prepare<[], { id: number; title: string }>("SELECT id, title FROM feeds WHERE title LIKE '%&%;%'").all()) {
          const title = decodeEntities(feed.title);
          if (title !== feed.title) {
            db.prepare("UPDATE feeds SET title = ? WHERE id = ?").run(title, feed.id);
            fixed++;
          }
        }
        for (const sub of db.prepare<[], { id: number; label: string }>("SELECT id, label FROM subscriptions WHERE label LIKE '%&%;%'").all()) {
          const label = decodeEntities(sub.label);
          if (label !== sub.label) {
            db.prepare("UPDATE subscriptions SET label = ? WHERE id = ?").run(label, sub.id);
            fixed++;
          }
        }
      })();
      maxId = (db.prepare<[], { maxId: number }>("SELECT COALESCE(MAX(id), 0) AS maxId FROM items").get()?.maxId) ?? 0;
      if (maxId <= 0) {
        if (fixed > 0) console.log(`[db] decoded HTML entities in ${fixed} stored items`);
        return;
      }
    }
    const upper = Math.min(cursor + ENCODED_REPAIR_WINDOW, maxId);
    const rows = db
      .prepare<[number, number], { id: number; title: string | null; content_snippet: string | null; link: string | null }>(
        `SELECT id, title, content_snippet, link FROM items
         WHERE id > ? AND id <= ?
           AND (title LIKE '%&%;%' OR title LIKE '%<%>%' OR content_snippet LIKE '%&%;%' OR link LIKE 'https://www.google.%/url?%')`,
      )
      .all(cursor, upper);
    if (rows.length > 0) {
      const update = db.prepare("UPDATE items SET title = ?, content_snippet = ?, link = ? WHERE id = ?");
      db.transaction(() => {
        for (const row of rows) {
          const title = row.title === null ? null : (plainTitle(row.title) ?? row.title);
          const snippet = decodeEntities(row.content_snippet);
          const link = unwrapRedirectLink(row.link);
          if (title !== row.title || snippet !== row.content_snippet || link !== row.link) {
            update.run(title, snippet ?? null, link ?? null, row.id);
            refreshLead(row.id);
            fixed++;
          }
        }
      })();
    }
    cursor = upper;
    if (cursor < maxId && !encodedRepairStopped) {
      encodedRepairTimer = setTimeout(step, ENCODED_REPAIR_PAUSE_MS);
      encodedRepairTimer.unref();
    } else if (fixed > 0) {
      console.log(`[db] decoded HTML entities in ${fixed} stored items`);
    }
  };
  encodedRepairTimer = setTimeout(step, 3_000);
  encodedRepairTimer.unref();
}

export function stopEncodedTextRepair(): void {
  encodedRepairStopped = true;
  if (encodedRepairTimer) {
    clearTimeout(encodedRepairTimer);
    encodedRepairTimer = undefined;
  }
}

// ---------------------------------------------------------------------------
// Article notes
// ---------------------------------------------------------------------------

export function findItemNote(userId: number, itemId: number): ItemNote | undefined {
  return db
    .prepare<[number, number], ItemNote>("SELECT * FROM item_notes WHERE user_id = ? AND item_id = ?")
    .get(userId, itemId);
}

export function noteConflictState(userId: number, itemId: number): NoteConflictState {
  const note = findItemNote(userId, itemId);
  if (note) return {
    itemId, content: note.content, revision: note.revision,
    createdAt: note.created_at, updatedAt: note.updated_at, deleted: false,
  };
  const previous = db.prepare<[number, number], { revision: number; updated_at: string }>(
    "SELECT revision, updated_at FROM item_note_revisions WHERE user_id = ? AND item_id = ?",
  ).get(userId, itemId);
  return {
    itemId, content: null, revision: previous?.revision ?? 0,
    createdAt: null, updatedAt: previous?.updated_at ?? null, deleted: true,
  };
}

export function setItemNote(
  userId: number,
  itemId: number,
  content: string,
  expectedRevision?: number,
): { note: ItemNote } | { conflict: NoteConflictState } {
  return db.transaction(() => {
    const existing = findItemNote(userId, itemId);
    const current = noteConflictState(userId, itemId);
    if (expectedRevision !== undefined && current.revision !== expectedRevision) {
      return { conflict: current };
    }
    if (existing) {
      const nextRev = existing.revision + 1;
      const now = new Date().toISOString();
      db.prepare(
        "UPDATE item_notes SET content = ?, revision = ?, updated_at = ? WHERE user_id = ? AND item_id = ?",
      ).run(content, nextRev, now, userId, itemId);
      return { note: findItemNote(userId, itemId)! };
    } else {
      const now = new Date().toISOString();
      db.prepare(
        "INSERT INTO item_notes (user_id, item_id, content, revision, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      ).run(userId, itemId, content, current.revision + 1, now, now);
      return { note: findItemNote(userId, itemId)! };
    }
  })();
}

export function deleteItemNote(
  userId: number, itemId: number, expectedRevision?: number,
): { deleted: boolean } | { conflict: NoteConflictState } {
  return db.transaction(() => {
    const current = noteConflictState(userId, itemId);
    if (expectedRevision !== undefined && expectedRevision !== current.revision) return { conflict: current };
    const deleted = db.prepare("DELETE FROM item_notes WHERE user_id = ? AND item_id = ?").run(userId, itemId).changes > 0;
    return { deleted };
  })();
}

export function listNotesForUser(
  userId: number,
): (ItemNote & { item_title: string | null; item_link: string | null; feed_title: string | null })[] {
  return db
    .prepare<[number], ItemNote & { item_title: string | null; item_link: string | null; feed_title: string | null }>(
      `SELECT n.*, i.title AS item_title, i.link AS item_link, f.title AS feed_title
       FROM item_notes n
       JOIN items i ON i.id = n.item_id
       LEFT JOIN feeds f ON f.id = i.feed_id
       WHERE n.user_id = ?
       ORDER BY n.updated_at DESC`,
    )
    .all(userId);
}

export function itemsWithNotes(userId: number, itemIds: number[]): Set<number> {
  if (itemIds.length === 0) return new Set();
  const placeholders = itemIds.map(() => "?").join(",");
  const rows = db
    .prepare<unknown[], { item_id: number }>(
      `SELECT item_id FROM item_notes WHERE user_id = ? AND item_id IN (${placeholders})`,
    )
    .all(userId, ...itemIds);
  return new Set(rows.map((row) => row.item_id));
}

// ---------------------------------------------------------------------------
// Server editions use the native service; keep existing imports compatible.
// ---------------------------------------------------------------------------
export { getEdition, publishEdition, deleteEdition } from "../native/editions.js";

export function formatFtsQuery(raw: string): string {
  const tokens = raw.match(/"[^"]*"|[^\s"]+/g) || [];
  const sanitized = tokens
    .map((token) => {
      if (token.startsWith('"') && token.endsWith('"') && token.length > 2) {
        const inner = token.slice(1, -1).replace(/"/g, '""').trim();
        return inner ? `"${inner}"` : null;
      }
      const clean = token.replace(/[^a-zA-Z0-9_\u00C0-\u024F\u1E00-\u1EFF]/g, "");
      if (!clean) return null;
      return `"${clean}"*`;
    })
    .filter(Boolean);

  if (sanitized.length === 0) return "";
  return sanitized.join(" ");
}

/**
 * True when the query has letters or digits that the full-text index cannot be asked for as typed (Japanese,
 * Cyrillic, Greek, ...). `formatFtsQuery` drops them, so a query such as "RSS 新聞" would silently search for "RSS"
 * alone; such queries are matched word by word as substrings instead. Quoted phrases are passed through as typed.
 */
export function needsSubstringSearch(raw: string): boolean {
  const outsideQuotes = raw.replace(/"[^"]*"/g, " ");
  return /(?![a-zA-Z0-9_\u00C0-\u024F\u1E00-\u1EFF])[\p{L}\p{N}]/u.test(outsideQuotes);
}

export interface SearchOptions {
  query: string;
  feedId?: number;
  folderId?: number;
  unreadOnly?: boolean;
  bookmarkedOnly?: boolean;
  sort?: "relevance" | "date";
  limit?: number;
  offset?: number;
}

export function searchItemsForUser(
  userId: number,
  opts: SearchOptions,
): {
  items: (Item & {
    read: boolean;
    bookmarked: boolean;
    feed_title: string | null;
    feed_site_url: string | null;
    feed_url: string;
    feed_full_text_mode: FullTextMode;
    feed_icon_url: string | null;
    bookmarked_at: string | null;
  })[];
  total: number;
} {
  const parsedQuery = parseSearchQuery(opts.query);
  const fts = parsedQuery.textQuery && !needsSubstringSearch(parsedQuery.textQuery) ? formatFtsQuery(parsedQuery.textQuery) : "";
  const conditions: string[] = ["(s.id IS NOT NULL OR b.item_id IS NOT NULL OR n.user_id IS NOT NULL)",
    "(i.is_empty_gallery = 0 OR b.item_id IS NOT NULL OR n.user_id IS NOT NULL)"];
  const params: unknown[] = [];

  if (opts.feedId) {
    conditions.push("i.feed_id = ?");
    params.push(opts.feedId);
  }
  if (opts.folderId) {
    conditions.push("s.folder_id = ?");
    params.push(opts.folderId);
  }
  if (opts.unreadOnly) {
    conditions.push("r.item_id IS NULL");
  }
  if (opts.bookmarkedOnly) {
    conditions.push("b.item_id IS NOT NULL");
  }
  appendSearchOperatorConditions(parsedQuery, userId, conditions, params);

  // Search filter (FTS on items + user notes)
  if (fts) {
    conditions.push(`(
      i.id IN (SELECT rowid FROM items_fts WHERE items_fts MATCH ?)
      OR i.id IN (SELECT item_id FROM item_notes WHERE user_id = ? AND INSTR(LOWER(content), LOWER(?)) > 0)
    )`);
    params.push(fts, userId, parsedQuery.textQuery);
  } else if (parsedQuery.textQuery) {
    // Every word has to occur somewhere in the article or in the person's note.
    const words = parsedQuery.textQuery.trim().split(/\s+/).filter(Boolean).slice(0, 8);
    for (const word of words) {
      conditions.push(`(
        INSTR(LOWER(COALESCE(i.title, '')), LOWER(?)) > 0
        OR INSTR(LOWER(COALESCE(i.content_snippet, '')), LOWER(?)) > 0
        OR INSTR(LOWER(COALESCE(i.content_html, '')), LOWER(?)) > 0
        OR INSTR(LOWER(COALESCE(i.full_content_html, '')), LOWER(?)) > 0
        OR i.id IN (SELECT item_id FROM item_notes WHERE user_id = ? AND INSTR(LOWER(content), LOWER(?)) > 0)
      )`);
      params.push(word, word, word, word, userId, word);
    }
  }

  const accessibleScopeCte = !fts
    ? `accessible_ids AS (
        ${opts.folderId
          ? `SELECT i.id FROM subscriptions s JOIN items i ON i.feed_id = s.feed_id WHERE s.user_id = ? AND s.folder_id = ?${opts.feedId ? " AND i.feed_id = ?" : ""}`
          : `SELECT i.id FROM subscriptions s JOIN items i ON i.feed_id = s.feed_id WHERE s.user_id = ?${opts.feedId ? " AND i.feed_id = ?" : ""}
             UNION
             SELECT i.id FROM item_bookmarks b JOIN items i ON i.id = b.item_id WHERE b.user_id = ?${opts.feedId ? " AND i.feed_id = ?" : ""}
             UNION
             SELECT i.id FROM item_notes n JOIN items i ON i.id = n.item_id WHERE n.user_id = ?${opts.feedId ? " AND i.feed_id = ?" : ""}`
        }
      )`
    : "";
  const accessibleScopeParams: unknown[] = !fts
    ? opts.folderId
      ? [userId, opts.folderId, ...(opts.feedId ? [opts.feedId] : [])]
      : [
          userId, ...(opts.feedId ? [opts.feedId] : []),
          userId, ...(opts.feedId ? [opts.feedId] : []),
          userId, ...(opts.feedId ? [opts.feedId] : []),
        ]
    : [];

  // Count total matches
  const totalRow = db.prepare<unknown[], { count: number }>(`
    ${accessibleScopeCte ? `WITH ${accessibleScopeCte}` : ""}
    SELECT COUNT(DISTINCT i.id) AS count
    FROM ${accessibleScopeCte ? "accessible_ids a JOIN items i ON i.id = a.id" : "items i"}
    JOIN feeds f ON f.id = i.feed_id
    LEFT JOIN subscriptions s ON s.feed_id = i.feed_id AND s.user_id = ?
    LEFT JOIN item_reads r ON r.item_id = i.id AND r.user_id = ?
    LEFT JOIN item_bookmarks b ON b.item_id = i.id AND b.user_id = ?
    LEFT JOIN item_notes n ON n.item_id = i.id AND n.user_id = ?
    WHERE ${conditions.join(" AND ")}
  `).get(...accessibleScopeParams, userId, userId, userId, userId, ...params);
  const total = totalRow?.count ?? 0;

  const limit = Math.min(opts.limit ?? 30, 100);
  const offset = Math.max(opts.offset ?? 0, 0);

  let orderBy = "COALESCE(julianday(i.published_at), julianday(i.created_at)) DESC, i.created_at DESC, i.id DESC";
  if (opts.sort !== "date" && fts) {
    orderBy = "COALESCE(fts.rank, 0) ASC, COALESCE(julianday(i.published_at), julianday(i.created_at)) DESC";
  }

  const ranked = opts.sort !== "date" && Boolean(fts);
  // Materialize once: a virtual-table MATCH in the LEFT JOIN repeats the full ranking scan for each article.
  // Page IDs before loading HTML to avoid copying large content blobs into temporary B-trees during sorting.
  const ctes: string[] = [];
  if (ranked) ctes.push("ranked_matches AS MATERIALIZED (SELECT rowid, rank FROM items_fts WHERE items_fts MATCH ?)");
  if (accessibleScopeCte) ctes.push(accessibleScopeCte);
  // Reuse the already-materialized `ranked_matches` CTE in the page WHERE clause instead of running items_fts MATCH a third time.
  const pageConditions = ranked
    ? conditions.map((c) => c.replace("SELECT rowid FROM items_fts WHERE items_fts MATCH ?", "SELECT rowid FROM ranked_matches"))
    : conditions;
  const pageParams = ranked ? params.filter((_, idx) => idx !== params.length - 3) : params;
  const querySql = `
    WITH ${ctes.length ? `${ctes.join(", ")}, ` : ""}
    page AS (
      SELECT i.id
      FROM ${accessibleScopeCte ? "accessible_ids a JOIN items i ON i.id = a.id" : "items i"}
      JOIN feeds f ON f.id = i.feed_id
      LEFT JOIN subscriptions s ON s.feed_id = i.feed_id AND s.user_id = ?
      LEFT JOIN item_reads r ON r.item_id = i.id AND r.user_id = ?
      LEFT JOIN item_bookmarks b ON b.item_id = i.id AND b.user_id = ?
      LEFT JOIN item_notes n ON n.item_id = i.id AND n.user_id = ?
      ${ranked ? "LEFT JOIN ranked_matches fts ON fts.rowid = i.id" : ""}
      WHERE ${pageConditions.join(" AND ")}
      GROUP BY i.id
      ORDER BY ${orderBy}
      LIMIT ? OFFSET ?
    )
    SELECT i.*,
           COALESCE(NULLIF(TRIM(s.label), ''), NULLIF(TRIM(f.title), ''), f.url) AS feed_title,
           f.site_url AS feed_site_url,
           f.url AS feed_url,
           s.full_text_mode AS feed_full_text_mode,
           f.icon_url AS feed_icon_url,
           (r.item_id IS NOT NULL) AS read,
           (b.item_id IS NOT NULL) AS bookmarked,
           b.created_at AS bookmarked_at
    FROM page
    JOIN items i ON i.id = page.id
    JOIN feeds f ON f.id = i.feed_id
    LEFT JOIN subscriptions s ON s.feed_id = i.feed_id AND s.user_id = ?
    LEFT JOIN item_reads r ON r.item_id = i.id AND r.user_id = ?
    LEFT JOIN item_bookmarks b ON b.item_id = i.id AND b.user_id = ?
    LEFT JOIN item_notes n ON n.item_id = i.id AND n.user_id = ?
    ${ranked ? "LEFT JOIN ranked_matches fts ON fts.rowid = i.id" : ""}
    ORDER BY ${orderBy}
  `;

  const queryParams = [
    ...(ranked ? [fts] : []),
    ...accessibleScopeParams,
    userId,
    userId,
    userId,
    userId,
    ...pageParams,
    limit,
    offset,
    userId,
    userId,
    userId,
    userId,
  ];

  const items = db.prepare(querySql).all(...queryParams) as (Item & {
    read: boolean;
    bookmarked: boolean;
    feed_title: string | null;
    feed_site_url: string | null;
    feed_url: string;
    feed_full_text_mode: FullTextMode;
    feed_icon_url: string | null;
    bookmarked_at: string | null;
  })[];

  return { items, total };
}
