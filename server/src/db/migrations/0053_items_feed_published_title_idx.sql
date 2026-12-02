CREATE INDEX IF NOT EXISTS idx_items_feed_published_title
  ON items(feed_id, published_at, title)
  WHERE published_at IS NOT NULL AND title IS NOT NULL;
