import { contentMetadata, readerHtml } from "../../feeds/articleContent.js";
import { cleanSnippet } from "../../feeds/contentNoise.js";
import { discussionProviderForItem } from "../../feeds/discussions.js";
import { leadOf } from "../../feeds/lead.js";
import { db } from "../../db/index.js";
import type { MediaPositionEntry } from "../../feeds/mediaPosition.js";
import type { listItemsForUser, SubscribedFeed } from "../../feeds/repository.js";
import { serializeSubscription } from "../../sync/changeLog.js";

type ItemRow = ReturnType<typeof listItemsForUser>[number] & { bookmarked_at?: string | null; archived_at?: string | null };

/** A subscription as the list shows it: the synced fields plus counts and polling health. */
export function serializeSubscriptionDetail(subscription: SubscribedFeed) {
  return {
    ...serializeSubscription(subscription),
    folderName: subscription.folder_name,
    unreadCount: subscription.unread_count,
    lastPolledAt: subscription.last_polled_at,
    lastSuccessAt: subscription.last_success_at,
    lastError: subscription.last_error,
    consecutiveErrors: subscription.consecutive_errors,
    suggestedUrl: subscription.suggested_url ?? null,
  };
}

export function readingPositions(userId: number, itemIds: number[]): Map<number, number> {
  if (itemIds.length === 0) return new Map();
  const rows = db
    .prepare(`SELECT item_id, position FROM item_progress WHERE user_id = ? AND item_id IN (${itemIds.map(() => "?").join(",")})`)
    .all(userId, ...itemIds) as { item_id: number; position: number }[];
  return new Map(rows.map((row) => [row.item_id, row.position]));
}

export function serializeItem(
  row: ItemRow,
  progress: Map<number, number>,
  withContent: boolean,
  hasNote = false,
  mediaProgress?: Map<number, MediaPositionEntry>,
) {
  return {
    id: row.id,
    subscriptionId: row.feed_id,
    subscriptionTitle: row.feed_title,
    title: row.title,
    author: row.author ?? null,
    url: row.link,
    commentsUrl: row.comments_url ?? null,
    discussionProvider: discussionProviderForItem(row),
    publishedAt: row.published_at,
    addedAt: row.created_at,
    snippet: cleanSnippet(row.content_snippet, row.title),
    lead: leadOf(row),
    imageUrl: row.image_url,
    media: row.enclosure_url ? {
      url: row.enclosure_url,
      type: row.enclosure_type,
      durationSeconds: row.enclosure_duration_seconds,
      chaptersUrl: row.chapters_url,
    } : null,
    hasFullText: Boolean(row.full_content_html),
    content: contentMetadata(row),
    ...(withContent ? { contentHtml: readerHtml(row.content_html, row.title, row.author, row.link), fullTextHtml: readerHtml(row.full_content_html, row.title, row.author, row.link) } : {}),
    state: {
      read: Boolean(row.read),
      saved: Boolean(row.bookmarked),
      savedAt: row.bookmarked_at ?? null,
      archivedAt: row.archived_at ?? null,
      progress: progress.get(row.id) ?? null,
      mediaPosition: mediaProgress?.get(row.id) ?? null,
      hasNote,
    },
  };
}
