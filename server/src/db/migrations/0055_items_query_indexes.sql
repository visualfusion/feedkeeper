-- Covering index for effective-publish ordering (used by web/MCP item listing)
CREATE INDEX IF NOT EXISTS idx_items_feed_eff_pub_v2 ON items(
  feed_id,
  COALESCE(julianday(published_at), julianday(created_at)) DESC,
  created_at DESC,
  id DESC
);

-- Exact partial covering index matching scheduleFullTexts() pending candidate query
CREATE INDEX IF NOT EXISTS idx_items_fulltext_pending ON items(
  feed_id,
  created_at DESC,
  id DESC,
  extraction_retry_at
) WHERE link IS NOT NULL AND full_content_html IS NULL AND extraction_status = 'pending';
