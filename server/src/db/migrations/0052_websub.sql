CREATE TABLE IF NOT EXISTS websub_subscriptions (
  feed_id INTEGER PRIMARY KEY REFERENCES feeds(id) ON DELETE CASCADE,
  hub_url TEXT NOT NULL,
  topic_url TEXT NOT NULL,
  callback_token TEXT NOT NULL UNIQUE,
  secret TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  lease_seconds INTEGER,
  expires_at TEXT,
  last_subscribe_at TEXT,
  last_push_at TEXT,
  last_error TEXT
);

CREATE INDEX IF NOT EXISTS idx_websub_expires ON websub_subscriptions(status, expires_at);
