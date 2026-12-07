-- Keyword filter, reminders, stats and an error log.

ALTER TABLE users ADD COLUMN keywords TEXT NOT NULL DEFAULT '';

-- 'alert' for new uploads, 'reminder' for "remind me later".
ALTER TABLE outbox ADD COLUMN kind TEXT NOT NULL DEFAULT 'alert';

CREATE TABLE daily_stats (
  day   TEXT    NOT NULL, -- YYYY-MM-DD (UTC)
  key   TEXT    NOT NULL,
  value INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, key)
);

CREATE TABLE errors (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  at      INTEGER NOT NULL,
  place   TEXT    NOT NULL,
  message TEXT    NOT NULL
);
CREATE INDEX idx_errors_at ON errors (at);

-- When a channel lost its last follower; it is deleted a day later (keeps "undo mute" working).
ALTER TABLE channels ADD COLUMN empty_since INTEGER NOT NULL DEFAULT 0;
