-- Repair duplicate (user_id, seq) entries in `changes` (e.g. from multi-row backfills)
-- by assigning unique monotonically increasing sequence numbers above each user's high-water mark,
-- enforce uniqueness via a UNIQUE index, and add missing indexes for cascade deletes and edition archive queries.

WITH ranked AS MATERIALIZED (
  SELECT
    user_id,
    entity,
    entity_id,
    seq,
    ROW_NUMBER() OVER (PARTITION BY user_id, seq ORDER BY entity, entity_id) AS dup_rn
  FROM changes
),
dups AS MATERIALIZED (
  SELECT
    r.user_id,
    r.entity,
    r.entity_id,
    MAX(
      COALESCE((SELECT MAX(c.seq) FROM changes c WHERE c.user_id = r.user_id), 0),
      COALESCE((SELECT MAX(s.last_seq, s.pruned_through) FROM sync_state s WHERE s.user_id = r.user_id), 0)
    ) + ROW_NUMBER() OVER (PARTITION BY r.user_id ORDER BY r.seq, r.entity, r.entity_id) AS new_seq
  FROM ranked r
  WHERE r.dup_rn > 1
)
UPDATE changes
SET seq = (
  SELECT d.new_seq
  FROM dups d
  WHERE d.user_id = changes.user_id AND d.entity = changes.entity AND d.entity_id = changes.entity_id
)
WHERE EXISTS (
  SELECT 1
  FROM dups d
  WHERE d.user_id = changes.user_id AND d.entity = changes.entity AND d.entity_id = changes.entity_id
);

UPDATE sync_state
SET last_seq = MAX(
  last_seq,
  COALESCE((SELECT MAX(seq) FROM changes WHERE changes.user_id = sync_state.user_id), 0)
);

DROP INDEX IF EXISTS idx_changes_seq;
CREATE UNIQUE INDEX idx_changes_seq ON changes(user_id, seq);

CREATE INDEX IF NOT EXISTS idx_item_media_positions_item ON item_media_positions(item_id);
CREATE INDEX IF NOT EXISTS idx_edition_history_user_created ON edition_history(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_edition_history_created ON edition_history(created_at);
DROP INDEX IF EXISTS idx_items_feed_eff_pub;
