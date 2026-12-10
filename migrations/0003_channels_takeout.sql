-- Telegram channels: the bot can post new videos into a channel where it is an admin.

-- 'private', 'group', 'supergroup' or 'channel'. Alerts in channels get link buttons only.
ALTER TABLE users ADD COLUMN chat_type TEXT NOT NULL DEFAULT 'private';

-- Setup chatter in a channel (the admin's command and the bot's reply) is deleted after a minute,
-- so channel subscribers only ever see the video posts.
CREATE TABLE cleanup (
  chat_id    INTEGER NOT NULL,
  message_id INTEGER NOT NULL,
  delete_at  INTEGER NOT NULL,
  PRIMARY KEY (chat_id, message_id)
);
CREATE INDEX idx_cleanup_at ON cleanup (delete_at);
