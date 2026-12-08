-- Media enclosures (podcasts/videos) carry their show notes and media directly in the feed;
-- drop previously extracted transcripts and mark them as feed_only so server and clients stay fast.
UPDATE items
SET full_content_html = NULL,
    extraction_status = 'feed_only',
    extraction_retry_at = NULL,
    content_revision = content_revision + 1
WHERE enclosure_url IS NOT NULL
  AND (full_content_html IS NOT NULL OR extraction_status != 'feed_only');
