-- Notify subscribers when a feed's cached icon hash is stored or updated
DROP TRIGGER IF EXISTS trg_changes_feed_icon_insert;
CREATE TRIGGER trg_changes_feed_icon_insert
AFTER INSERT ON feed_icons
BEGIN
  INSERT INTO changes (user_id, entity, entity_id, op, seq, changed_at)
  SELECT s.user_id, 'subscription', NEW.feed_id, 'upsert', (SELECT COALESCE(MAX(seq), 0) + 1 FROM changes WHERE user_id = s.user_id), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  FROM subscriptions s
  WHERE s.feed_id = NEW.feed_id
  ON CONFLICT (user_id, entity, entity_id) DO UPDATE SET op = excluded.op, seq = excluded.seq, changed_at = excluded.changed_at;
END;

DROP TRIGGER IF EXISTS trg_changes_feed_icon_update;
CREATE TRIGGER trg_changes_feed_icon_update
AFTER UPDATE OF hash ON feed_icons
WHEN OLD.hash IS NOT NEW.hash
BEGIN
  INSERT INTO changes (user_id, entity, entity_id, op, seq, changed_at)
  SELECT s.user_id, 'subscription', NEW.feed_id, 'upsert', (SELECT COALESCE(MAX(seq), 0) + 1 FROM changes WHERE user_id = s.user_id), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  FROM subscriptions s
  WHERE s.feed_id = NEW.feed_id
  ON CONFLICT (user_id, entity, entity_id) DO UPDATE SET op = excluded.op, seq = excluded.seq, changed_at = excluded.changed_at;
END;
