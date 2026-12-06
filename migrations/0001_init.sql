-- All timestamps are Unix seconds.

CREATE TABLE users (
  chat_id        INTEGER PRIMARY KEY,
  lang           TEXT    NOT NULL DEFAULT 'en',
  include_shorts INTEGER NOT NULL DEFAULT 1,
  created_at     INTEGER NOT NULL
);

CREATE TABLE channels (
  channel_id          TEXT    PRIMARY KEY,
  title               TEXT    NOT NULL,
  created_at          INTEGER NOT NULL,
  lease_expires       INTEGER NOT NULL DEFAULT 0, -- when the YouTube push subscription runs out
  subscribe_requested INTEGER NOT NULL DEFAULT 0, -- last time we asked the hub to (re)subscribe
  last_polled         INTEGER NOT NULL DEFAULT 0  -- last backup RSS check
);

CREATE TABLE subscriptions (
  chat_id    INTEGER NOT NULL,
  channel_id TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (chat_id, channel_id)
);
CREATE INDEX idx_subscriptions_channel ON subscriptions (channel_id);

-- Every video we have seen, so nothing is ever sent twice.
CREATE TABLE videos (
  video_id   TEXT    PRIMARY KEY,
  channel_id TEXT    NOT NULL,
  title      TEXT    NOT NULL,
  published  INTEGER NOT NULL,
  is_short   INTEGER,
  seen_at    INTEGER NOT NULL,
  notified   INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_videos_channel ON videos (channel_id);
CREATE INDEX idx_videos_seen ON videos (seen_at);

-- Alerts waiting to be sent; drained right away and by the cron job.
CREATE TABLE outbox (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id    INTEGER NOT NULL,
  video_id   TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  attempts   INTEGER NOT NULL DEFAULT 0,
  next_try   INTEGER NOT NULL DEFAULT 0,
  UNIQUE (chat_id, video_id)
);
CREATE INDEX idx_outbox_next ON outbox (next_try);

CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
